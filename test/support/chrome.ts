import { Schema } from "effect";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SceneIR, Trace } from "motionir";
import { inter, notoSansJP } from "../../packages/motionir/src/fonts.ts";

export const chrome = [
  process.env.MOTIONIR_CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((path) => path !== undefined && existsSync(path));
if (chrome === undefined)
  console.warn(
    "no Chrome found: set MOTIONIR_CHROME to run browser-backed text and fidelity tests",
  );

const faces = [...inter, ...notoSansJP].map(({ family, weight }) => [
  family,
  import.meta.resolve(
    `../../packages/motionir/fonts/${family.replaceAll(" ", "")}-${weight}.ttf`,
  ),
  weight,
]);

const CdpTarget = Schema.Struct({
  type: Schema.String,
  webSocketDebuggerUrl: Schema.optionalKey(Schema.String),
});

const CdpMessage = Schema.Struct({
  id: Schema.optionalKey(Schema.Number),
  result: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
});

const EvalResult = Schema.Struct({
  result: Schema.Struct({ value: Schema.optionalKey(Schema.Unknown) }),
  exceptionDetails: Schema.optionalKey(Schema.Struct({ text: Schema.String })),
});

const ScreenshotResult = Schema.Struct({ data: Schema.String });

const TargetMetricSchema = Schema.Struct({
  mae: Schema.Number,
  max: Schema.Number,
  diffFraction: Schema.Number,
  diffPng: Schema.optionalKey(Schema.String),
});

const CompareResultSchema = Schema.Struct({
  svg: TargetMetricSchema,
  lottie: TargetMetricSchema,
});

const PlayerMetricSchema = Schema.Struct({
  mae: Schema.Number,
  max: Schema.Number,
  diffFraction: Schema.Number,
  canvasWidth: Schema.Int,
  canvasHeight: Schema.Int,
  trace: Schema.Struct({
    time: Schema.Number,
    params: Schema.Record(
      Schema.String,
      Schema.Union([Schema.String, Schema.Number]),
    ),
    events: Schema.Array(
      Schema.Union([
        Schema.Struct({
          kind: Schema.Literal("choose"),
          at: Schema.Number,
          param: Schema.String,
          value: Schema.String,
        }),
        Schema.Struct({
          kind: Schema.Literal("set"),
          at: Schema.Number,
          param: Schema.String,
          value: Schema.Number,
        }),
      ]),
    ),
  }),
});

export type TargetMetric = typeof TargetMetricSchema.Type;
export type CompareResult = typeof CompareResultSchema.Type;
export type PlayerMetric = typeof PlayerMetricSchema.Type;

export type PlayerScriptStep =
  | { readonly op: "play" }
  | { readonly op: "pause" }
  | { readonly op: "seek"; readonly time: number }
  | { readonly op: "restart" }
  | { readonly op: "advance"; readonly seconds: number }
  | {
      readonly op: "set";
      readonly param: string;
      readonly value: string | number;
    };

export interface PlayerCompareInput {
  readonly scene: {
    readonly ir: SceneIR;
    readonly fonts?: ReadonlyArray<{
      readonly family: string;
      readonly weight: number;
      readonly src: string;
    }>;
  };
  readonly autoplay?: boolean;
  readonly loop?: boolean;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly dpr?: number;
  readonly steps: ReadonlyArray<PlayerScriptStep>;
}

export interface FidelityFrame {
  readonly ir: SceneIR;
  readonly trace: Trace;
  readonly svg: string;
  readonly lottie: unknown;
  readonly fps: number;
  readonly threshold: number;
  readonly maxMae: number;
  readonly maxDiffFraction: number;
}

interface Session {
  readonly dir: string;
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
  evalJs(expression: string): Promise<unknown>;
  navigate(url: string): Promise<void>;
}

let shared: Promise<Session> | undefined;
let activePage: "none" | "measure" | "fidelity" | "player" = "none";

async function startSession(): Promise<Session> {
  const dir = mkdtempSync(join(tmpdir(), "motionir-chrome-"));
  const profile = join(dir, "profile");
  const proc = Bun.spawn(
    [
      chrome!,
      "--headless=new",
      "--disable-gpu",
      "--allow-file-access-from-files",
      "--force-device-scale-factor=1",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stderr: "pipe", stdout: "pipe" },
  );
  const cleanup = () => {
    try {
      proc.kill();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  };
  process.once("exit", cleanup);

  const reader = proc.stderr.getReader();
  const decoder = new TextDecoder();
  let output = "";
  let wsUrl = "";
  while (wsUrl === "") {
    const { value, done } = await reader.read();
    if (done) break;
    output += decoder.decode(value);
    const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
    if (match?.[1] !== undefined) wsUrl = match[1];
  }
  reader.releaseLock();
  if (wsUrl === "") {
    cleanup();
    throw new Error(`Chrome did not open DevTools: ${output.trim()}`);
  }

  const listUrl = wsUrl
    .replace("ws://", "http://")
    .replace(/\/devtools\/browser\/.*/, "/json/list");
  const targets = Schema.decodeUnknownSync(Schema.Array(CdpTarget))(
    await (await fetch(listUrl)).json(),
  );
  const pageTarget = targets.find(
    (target) =>
      target.type === "page" && target.webSocketDebuggerUrl !== undefined,
  );
  if (pageTarget?.webSocketDebuggerUrl === undefined) {
    cleanup();
    throw new Error("Chrome reported no debuggable page target");
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", () => reject(new Error("CDP socket failed")), {
      once: true,
    });
  });

  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  ws.addEventListener("message", (event) => {
    const message = Schema.decodeUnknownSync(CdpMessage)(
      JSON.parse(String(event.data)),
    );
    if (message.id === undefined) return;
    const entry = pending.get(message.id);
    if (entry === undefined) return;
    pending.delete(message.id);
    if (message.error !== undefined)
      entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  });

  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<unknown>((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Page.enable");

  const evalJs = async (expression: string): Promise<unknown> => {
    const raw = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    const decoded = Schema.decodeUnknownSync(EvalResult)(raw);
    if (decoded.exceptionDetails !== undefined)
      throw new Error(`Browser eval failed: ${decoded.exceptionDetails.text}`);
    return decoded.result.value;
  };

  const navigate = async (url: string): Promise<void> => {
    await send("Page.navigate", { url });
    for (let i = 0; i < 400; i++) {
      if ((await evalJs("Boolean(window.__ready)")) === true) return;
      await Bun.sleep(15);
    }
    throw new Error(`Timed out waiting for ${url}`);
  };

  return {
    dir,
    send,
    evalJs,
    navigate,
  };
}

const session = (): Promise<Session> => (shared ??= startSession());

async function ensureMeasurePage(): Promise<Session> {
  const s = await session();
  if (activePage === "measure") return s;
  const page = join(s.dir, "measure.html");
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><script type="module">
for (const [family, source, weight] of ${JSON.stringify(faces)})
  document.fonts.add(await new FontFace(family, \`url(\${source})\`, { weight: String(weight) }).load());
await document.fonts.ready;
const context = document.createElement("canvas").getContext("2d");
context.fontKerning = "none";
context.textRendering = "optimizeSpeed";
context.textBaseline = "alphabetic";
window.__context = context;
window.__ready = true;
</script><body></body>`,
  );
  await s.navigate(`file://${page}`);
  activePage = "measure";
  return s;
}

export async function measured<T>(body: string): Promise<T> {
  const s = await ensureMeasurePage();
  const value = await s.evalJs(`(async () => {
    const context = window.__context;
    context.fontKerning = "none";
    context.textRendering = "optimizeSpeed";
    context.textBaseline = "alphabetic";
    document.body.textContent = "";
    ${body}
    return document.body.textContent;
  })()`);
  return JSON.parse(String(value)) as T;
}

async function ensureFidelityPage(): Promise<Session> {
  const s = await session();
  if (activePage === "fidelity") return s;
  const built = await Bun.build({
    entrypoints: [
      new URL("../../packages/motionir/src/canvas.ts", import.meta.url)
        .pathname,
    ],
    target: "browser",
    minify: true,
  });
  const canvasFile = join(s.dir, "canvas.mjs");
  const lottieFile = join(s.dir, "lottie.js");
  const page = join(s.dir, "fidelity.html");
  writeFileSync(canvasFile, await built.outputs[0]!.text());
  writeFileSync(
    lottieFile,
    readFileSync(
      new URL(
        "../../node_modules/lottie-web/build/player/lottie_svg.min.js",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  writeFileSync(
    page,
    `<!doctype html><html><head><meta charset="utf-8">
<style>
html, body { margin: 0; padding: 0; background: transparent; }
#stage { display: flex; position: relative; }
.cell { position: relative; overflow: hidden; flex: none; }
.cell > canvas, .cell > svg, .cell > div { display: block; }
</style>
<script src="file://${lottieFile}"></script>
</head><body><div id="stage"></div>
<script type="module">
import { draw } from "file://${canvasFile}";
for (const [family, source, weight] of ${JSON.stringify(faces)})
  document.fonts.add(await new FontFace(family, \`url(\${source})\`, { weight: String(weight) }).load());
await document.fonts.ready;
let activeAnim = null;
window.__render = async (item) => {
  if (activeAnim) { activeAnim.destroy(); activeAnim = null; }
  const stage = document.getElementById("stage");
  stage.innerHTML = "";
  const [w, h] = item.ir.size;
  stage.style.width = (w * 3) + "px";
  stage.style.height = h + "px";

  const cWrap = document.createElement("div");
  cWrap.className = "cell";
  cWrap.style.width = w + "px";
  cWrap.style.height = h + "px";
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d"), item.ir, item.trace);
  cWrap.appendChild(canvas);
  stage.appendChild(cWrap);

  const sWrap = document.createElement("div");
  sWrap.className = "cell";
  sWrap.style.width = w + "px";
  sWrap.style.height = h + "px";
  sWrap.innerHTML = item.svg;
  const svgEl = sWrap.querySelector("svg");
  stage.appendChild(sWrap);
  svgEl.pauseAnimations();
  svgEl.setCurrentTime(item.trace.time);

  const lWrap = document.createElement("div");
  lWrap.className = "cell";
  lWrap.style.width = w + "px";
  lWrap.style.height = h + "px";
  stage.appendChild(lWrap);
  activeAnim = window.lottie.loadAnimation({
    container: lWrap,
    renderer: "svg",
    loop: false,
    autoplay: false,
    animationData: item.lottie,
  });
  activeAnim.goToAndStop(item.trace.time * item.fps, true);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
};
window.__compare = async (b64, w, h, threshold, maxMae, maxDiffFraction) => {
  const img = new Image();
  img.src = "data:image/png;base64," + b64;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = w * 3;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const ref = ctx.getImageData(0, 0, w, h);
  const svg = ctx.getImageData(w, 0, w, h);
  const lot = ctx.getImageData(w * 2, 0, w, h);
  const metric = (target) => {
    let sum = 0;
    let max = 0;
    let bad = 0;
    const total = w * h;
    const rd = ref.data;
    const td = target.data;
    for (let i = 0; i < rd.length; i += 4) {
      const dr = Math.abs(rd[i] - td[i]);
      const dg = Math.abs(rd[i + 1] - td[i + 1]);
      const db = Math.abs(rd[i + 2] - td[i + 2]);
      const da = Math.abs(rd[i + 3] - td[i + 3]);
      const m = Math.max(dr, dg, db, da);
      sum += (dr + dg + db + da) / 4;
      if (m > max) max = m;
      if (m > threshold) bad++;
    }
    const mae = sum / total;
    const diffFraction = bad / total;
    if (mae <= maxMae && diffFraction <= maxDiffFraction)
      return { mae, max, diffFraction };
    const out = document.createElement("canvas");
    out.width = w * 3;
    out.height = h;
    const octx = out.getContext("2d");
    octx.putImageData(ref, 0, 0);
    octx.putImageData(target, w, 0);
    const diff = octx.createImageData(w, h);
    for (let i = 0; i < rd.length; i += 4) {
      const dr = Math.abs(rd[i] - td[i]);
      const dg = Math.abs(rd[i + 1] - td[i + 1]);
      const db = Math.abs(rd[i + 2] - td[i + 2]);
      const da = Math.abs(rd[i + 3] - td[i + 3]);
      const m = Math.max(dr, dg, db, da);
      diff.data[i] = m > threshold ? 255 : Math.min(255, dr * 4);
      diff.data[i + 1] = m > threshold ? 0 : Math.min(255, dg * 4);
      diff.data[i + 2] = m > threshold ? 255 : Math.min(255, db * 4);
      diff.data[i + 3] = 255;
    }
    octx.putImageData(diff, w * 2, 0);
    return {
      mae,
      max,
      diffFraction,
      diffPng: out.toDataURL("image/png").slice("data:image/png;base64,".length),
    };
  };
  return { svg: metric(svg), lottie: metric(lot) };
};
window.__ready = true;
</script></body></html>`,
  );
  await s.navigate(`file://${page}`);
  activePage = "fidelity";
  return s;
}

export async function compareTargets(
  frame: FidelityFrame,
): Promise<CompareResult> {
  const s = await ensureFidelityPage();
  const [w, h] = frame.ir.size;
  await s.send("Emulation.setDeviceMetricsOverride", {
    width: w * 3,
    height: h,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await s.evalJs(`window.__render(${JSON.stringify(frame)})`);
  const rawShot = await s.send("Page.captureScreenshot", {
    format: "png",
    clip: { x: 0, y: 0, width: w * 3, height: h, scale: 1 },
  });
  const shot = Schema.decodeUnknownSync(ScreenshotResult)(rawShot);
  const rawResult = await s.evalJs(
    `window.__compare(${JSON.stringify(shot.data)}, ${w}, ${h}, ${frame.threshold}, ${frame.maxMae}, ${frame.maxDiffFraction})`,
  );
  return Schema.decodeUnknownSync(CompareResultSchema)(rawResult);
}

async function ensurePlayerPage(): Promise<Session> {
  const s = await session();
  if (activePage === "player") return s;
  const [playerBuilt, canvasBuilt] = await Promise.all([
    Bun.build({
      entrypoints: [
        new URL("../../packages/player/src/index.ts", import.meta.url).pathname,
      ],
      target: "browser",
      minify: true,
    }),
    Bun.build({
      entrypoints: [
        new URL("../../packages/motionir/src/canvas.ts", import.meta.url)
          .pathname,
      ],
      target: "browser",
      minify: true,
    }),
  ]);
  const playerFile = join(s.dir, "player.mjs");
  const canvasFile = join(s.dir, "player-canvas.mjs");
  const page = join(s.dir, "player.html");
  writeFileSync(playerFile, await playerBuilt.outputs[0]!.text());
  writeFileSync(canvasFile, await canvasBuilt.outputs[0]!.text());
  writeFileSync(
    page,
    `<!doctype html><html><head><meta charset="utf-8">
<style>html, body { margin: 0; padding: 0; background: transparent; }</style>
</head><body>
<canvas id="player"></canvas>
<canvas id="ref"></canvas>
<script type="module">
import { createPlayer } from "file://${playerFile}";
import { draw } from "file://${canvasFile}";

window.__createPlayer = createPlayer;

window.__runPlayer = async (spec) => {
  let clock = 0;
  const playerCanvas = document.getElementById("player");
  const refCanvas = document.getElementById("ref");
  const player = createPlayer(playerCanvas, spec.scene, {
    autoplay: spec.autoplay ?? false,
    loop: spec.loop ?? false,
    params: spec.params,
    now: () => clock,
  });
  await player.ready;
  for (const step of spec.steps) {
    if (step.op === "play") player.play();
    else if (step.op === "pause") player.pause();
    else if (step.op === "seek") player.seek(step.time);
    else if (step.op === "restart") player.restart();
    else if (step.op === "advance") {
      clock += step.seconds;
      if (player.playing) {
        player.pause();
        player.play();
      }
    } else if (step.op === "set") {
      player.set(step.param, step.value);
    }
  }
  const trace = player.trace;
  const [w, h] = spec.scene.ir.size;
  const dpr = window.devicePixelRatio || 1;
  refCanvas.width = Math.round(w * dpr);
  refCanvas.height = Math.round(h * dpr);
  const rctx = refCanvas.getContext("2d");
  rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  rctx.clearRect(0, 0, w, h);
  draw(rctx, spec.scene.ir, trace);

  const pctx = playerCanvas.getContext("2d");
  const pd = pctx.getImageData(0, 0, playerCanvas.width, playerCanvas.height).data;
  const rd = rctx.getImageData(0, 0, refCanvas.width, refCanvas.height).data;
  let sum = 0;
  let max = 0;
  let bad = 0;
  const pixels = playerCanvas.width * playerCanvas.height;
  for (let i = 0; i < pd.length; i += 4) {
    const dr = Math.abs(pd[i] - rd[i]);
    const dg = Math.abs(pd[i + 1] - rd[i + 1]);
    const db = Math.abs(pd[i + 2] - rd[i + 2]);
    const da = Math.abs(pd[i + 3] - rd[i + 3]);
    const m = Math.max(dr, dg, db, da);
    sum += (dr + dg + db + da) / 4;
    if (m > max) max = m;
    if (m > 0) bad++;
  }
  const result = {
    mae: sum / pixels,
    max,
    diffFraction: bad / pixels,
    canvasWidth: playerCanvas.width,
    canvasHeight: playerCanvas.height,
    trace,
  };
  player.destroy();
  return result;
};
window.__ready = true;
</script></body></html>`,
  );
  await s.navigate(`file://${page}`);
  activePage = "player";
  return s;
}

export async function comparePlayer(
  input: PlayerCompareInput,
): Promise<PlayerMetric> {
  const s = await ensurePlayerPage();
  const [w, h] = input.scene.ir.size;
  const dpr = input.dpr ?? 1;
  await s.send("Emulation.setDeviceMetricsOverride", {
    width: Math.max(w * 2, 600),
    height: Math.max(h * 2, 400),
    deviceScaleFactor: dpr,
    mobile: false,
  });
  const raw = await s.evalJs(`window.__runPlayer(${JSON.stringify(input)})`);
  return Schema.decodeUnknownSync(PlayerMetricSchema)(raw);
}

export async function evalPlayer<T>(
  schema: Schema.Decoder<T>,
  body: string,
): Promise<T> {
  const s = await ensurePlayerPage();
  const raw = await s.evalJs(`(async () => { ${body} })()`);
  return Schema.decodeUnknownSync(schema)(raw);
}
