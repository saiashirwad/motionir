import type { SceneIR, SceneLike, Trace } from "motionir";
import { draw } from "motionir/canvas";
import { traceIssues } from "motionir/ir";
import {
  fontSpecsOf,
  loadFonts,
  type FontAsset,
  type SerializedScene,
} from "./fonts.ts";
import {
  createTransport,
  step,
  traceOf,
  wrapLoop,
  type TransportState,
} from "./transport.ts";

export type PlayerScene = SceneLike | SerializedScene;

export interface PlayerOptions {
  readonly autoplay?: boolean;
  readonly loop?: boolean;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly fonts?: ReadonlyArray<FontAsset>;
  readonly fontUrl?: (family: string, weight: number) => string;
  readonly now?: () => number;
}

export interface Player {
  readonly trace: Trace;
  readonly playing: boolean;
  readonly ready: Promise<void>;
  set(param: string, value: string | number): void;
  play(): void;
  pause(): void;
  seek(time: number): void;
  restart(): void;
  destroy(): void;
}

const unpackScene = (
  input: PlayerScene,
): {
  readonly ir: SceneIR;
  readonly fonts: ReadonlyArray<FontAsset> | undefined;
} => {
  const candidate = input as {
    readonly ir?: SceneIR;
    readonly fonts?: ReadonlyArray<FontAsset>;
  };
  return {
    ir: candidate.ir ?? (input as SceneIR),
    fonts: candidate.fonts,
  };
};

const imageSourcesOf = (ir: SceneIR): ReadonlyArray<string> => [
  ...new Set(
    Object.values(ir.layers).flatMap((layer) =>
      layer.kind === "image" ? [layer.src] : [],
    ),
  ),
];

const loadImages = async (
  sources: ReadonlyArray<string>,
): Promise<ReadonlyMap<string, HTMLImageElement>> => {
  const map = new Map<string, HTMLImageElement>();
  if (typeof Image === "undefined" || sources.length === 0) return map;
  await Promise.all(
    sources.map(
      (src) =>
        new Promise<void>((resolve) => {
          const image = new Image();
          image.addEventListener(
            "load",
            () => {
              map.set(src, image);
              resolve();
            },
            { once: true },
          );
          image.addEventListener("error", () => resolve(), { once: true });
          image.src = src;
          if (image.complete) {
            map.set(src, image);
            resolve();
          }
        }),
    ),
  );
  return map;
};

const defaultNow = (): number =>
  typeof performance !== "undefined"
    ? performance.now() / 1000
    : Date.now() / 1000;

export function createPlayer(
  canvas: HTMLCanvasElement,
  scene: PlayerScene,
  options: PlayerOptions = {},
): Player {
  const { ir, fonts: sceneFonts } = unpackScene(scene);
  const initialParams: Readonly<Record<string, string | number>> = {
    ...(options.params ?? {}),
  };
  const issues = traceIssues(ir, {
    time: 0,
    params: initialParams,
    events: [],
  });
  if (issues.length > 0) {
    throw new Error(
      issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"),
    );
  }

  const context = canvas.getContext("2d");
  if (context === null) throw new Error("canvas 2d context unavailable");

  const clockNow = options.now ?? defaultNow;
  const autoplay = options.autoplay ?? true;
  const loop = options.loop ?? false;
  const [width, height] = ir.size;

  let state: TransportState = createTransport(clockNow(), {
    playing: autoplay,
    params: initialParams,
  });
  let images: ReadonlyMap<string, HTMLImageElement> = new Map();
  let loaded = false;
  let mutated = false;
  let destroyed = false;
  let rafId: number | undefined;

  const syncSurface = (): number => {
    const ratio =
      typeof window !== "undefined" &&
      Number.isFinite(window.devicePixelRatio) &&
      window.devicePixelRatio > 0
        ? window.devicePixelRatio
        : 1;
    const pixelW = Math.round(width * ratio);
    const pixelH = Math.round(height * ratio);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    return ratio;
  };

  const currentTrace = (now: number): Trace => {
    if (loop) state = wrapLoop(state, ir, now);
    return traceOf(state, now);
  };

  const renderAt = (now: number): void => {
    if (destroyed || !loaded) return;
    const ratio = syncSurface();
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    draw(context, ir, currentTrace(now), images);
  };

  const stopLoop = (): void => {
    if (rafId !== undefined && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
    }
    rafId = undefined;
  };

  const tick = (): void => {
    rafId = undefined;
    if (destroyed || !state.playing) return;
    renderAt(clockNow());
    if (state.playing && typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(tick);
    }
  };

  const startLoop = (): void => {
    if (destroyed || !loaded || !state.playing || rafId !== undefined) return;
    if (typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(tick);
    }
  };

  const fonts: ReadonlyArray<FontAsset> =
    options.fonts ??
    sceneFonts ??
    (options.fontUrl === undefined
      ? []
      : fontSpecsOf(ir).map(({ family, weight }) => ({
          family,
          weight,
          src: options.fontUrl!(family, weight),
        })));

  syncSurface();

  const ready = Promise.all([
    loadFonts(fonts),
    loadImages(imageSourcesOf(ir)),
  ]).then(([, loadedImages]) => {
    if (destroyed) return;
    images = loadedImages;
    loaded = true;
    const now = clockNow();
    if (autoplay && !mutated && state.playing) {
      state = { ...state, at: 0, since: now };
    }
    renderAt(now);
    startLoop();
  });

  return {
    get trace(): Trace {
      return currentTrace(clockNow());
    },
    get playing(): boolean {
      return state.playing;
    },
    ready,
    set(param: string, value: string | number): void {
      if (destroyed) return;
      const spec = ir.params[param];
      if (spec === undefined) throw new Error(`unknown param "${param}"`);
      const now = clockNow();
      if (loop) state = wrapLoop(state, ir, now);
      if (spec.kind === "choice") {
        if (typeof value !== "string" || !spec.values.includes(value)) {
          throw new Error(
            `param "${param}" expects one of ${spec.values.join(", ")}, got ${JSON.stringify(value)}`,
          );
        }
        state = step(
          state,
          { kind: "choose", param, value, transition: spec.transition },
          now,
        );
      } else {
        if (
          typeof value !== "number" ||
          !Number.isFinite(value) ||
          value < spec.min ||
          value > spec.max
        ) {
          throw new Error(
            `param "${param}" expects a number in [${spec.min}, ${spec.max}], got ${JSON.stringify(value)}`,
          );
        }
        state = step(state, { kind: "set", param, value }, now);
      }
      mutated = true;
      renderAt(now);
    },
    play(): void {
      if (destroyed) return;
      const now = clockNow();
      state = step(state, { kind: "resume" }, now);
      mutated = true;
      renderAt(now);
      startLoop();
    },
    pause(): void {
      if (destroyed) return;
      const now = clockNow();
      if (loop) state = wrapLoop(state, ir, now);
      state = step(state, { kind: "pause" }, now);
      mutated = true;
      stopLoop();
      renderAt(now);
    },
    seek(time: number): void {
      if (destroyed) return;
      if (!Number.isFinite(time) || time < 0) {
        throw new Error(`seek expects a non-negative finite time, got ${time}`);
      }
      const now = clockNow();
      state = step(state, { kind: "scrub", time }, now);
      mutated = true;
      stopLoop();
      renderAt(now);
    },
    restart(): void {
      if (destroyed) return;
      const now = clockNow();
      state = step(state, { kind: "restart", params: initialParams }, now);
      mutated = true;
      renderAt(now);
      startLoop();
    },
    destroy(): void {
      destroyed = true;
      stopLoop();
    },
  };
}
