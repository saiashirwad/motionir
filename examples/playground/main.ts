import { draw, play, type Player } from "../../src/canvas.ts";
import { lint } from "../../src/lint.ts";
import type { Trace } from "../../src/model.ts";
import { overlaps, prove, visible, type Claim } from "../../src/prove.ts";
import { ancestors } from "../../src/space.ts";
import { createTimeline } from "../../src/timeline.ts";
import { validate } from "../../src/validate.ts";
import { legible } from "../rules.ts";
import { built } from "../scene.ts";

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>("stage");

const result = validate(built.motion);
if (result.kind === "invalid") {
  element("proofs").textContent = result.diagnostics
    .map((d) => `${d.rule}: ${d.message} ${JSON.stringify(d.at)}`)
    .join("\n");
  throw new Error("invalid scene");
}
const scene = result.motion;
const { card, cover, title, artist, panel, disc, groove, frame, row0, row1, row2, hover, theme, volume } = built.refs;

const timeline = createTimeline(element<HTMLCanvasElement>("timeline"), scene, [
  { label: "groove overlaps disc", intervals: overlaps(scene, disc, groove) },
], document.body.clientWidth - 48);

let hovering = false;
let dark = false;
let player: Player;
const traceView = element("trace");
const clock = element("clock");
let shown = "";

const start = () => {
  player = play(canvas, scene, (trace) => {
    clock.textContent = `${trace.time.toFixed(2)}s`;
    timeline.draw(trace);
    const json = JSON.stringify(trace.events, null, 1);
    if (json !== shown) traceView.textContent = shown = json;
  });
};
start();

const pointer = (event: PointerEvent) => [event.offsetX, event.offsetY] as const;

canvas.addEventListener("pointermove", (event) => {
  const hit = player.hit(pointer(event));
  const over = hit !== undefined && (hit === card || ancestors(scene, hit).includes(card));
  if (over !== hovering) {
    hovering = over;
    player.choose(hover, over ? "lifted" : "idle");
  }
});

canvas.addEventListener("click", (event) => {
  const hit = player.hit(pointer(event));
  if (hit === undefined || !(hit === card || ancestors(scene, hit).includes(card))) return;
  dark = !dark;
  player.choose(theme, dark ? "dark" : "light");
});

element<HTMLInputElement>("volume").addEventListener("input", (event) => {
  player.set(volume, Number((event.target as HTMLInputElement).value));
});

element("restart").addEventListener("click", () => {
  player.stop();
  timeline.reset();
  hovering = false;
  dark = false;
  start();
});

const replay = (trace: Trace) => {
  player.stop();
  const context = canvas.getContext("2d")!;
  context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  context.clearRect(0, 0, scene.size[0], scene.size[1]);
  draw(context, scene, trace);
  timeline.draw(trace);
  clock.textContent = `counterexample at ${trace.time.toFixed(2)}s, press restart to play`;
};

const claims: ReadonlyArray<readonly [string, Claim]> = [
  ["frame opacity stays within 0 and 1", { kind: "within", node: frame, property: "opacity", min: 0, max: 1 }],
  ["the card stays on stage", { kind: "on-stage", node: card }],
  ["rows never overlap", { kind: "apart", a: row0.row, b: row1.row }],
  ["the cover never covers the title", { kind: "apart", a: cover, b: title }],
  ["the groove never touches the disc (false on purpose)", { kind: "apart", a: disc, b: groove }],
];

const proofs = element("proofs");
for (const [label, claim] of claims) {
  const proof = prove(scene, claim);
  const line = document.createElement("div");
  line.className = `result ${proof.kind}`;
  line.textContent = proof.kind === "holds" ? `✓ ${label}${proof.exact ? "" : " (checked at breakpoints)"}` : `✗ ${label}: ${proof.message} `;
  if (proof.kind === "fails") {
    const button = document.createElement("button");
    button.textContent = "show counterexample";
    button.addEventListener("click", () => replay(proof.trace));
    line.append(button);
  }
  proofs.append(line);
}

element("lint").innerHTML = lint(scene, [legible([title, artist, row0.title, row1.title, row2.title], panel, 4.5)])
  .map((d) => `<div class="result fails">${d.at.kind === "property" ? d.at.node : ""}: ${d.message} ${d.related.map((r) => JSON.stringify(r)).join(" ")}</div>`)
  .join("");

element("facts").textContent = [
  `row2 visible: ${JSON.stringify(visible(scene, row2.row))}`,
  `row0 and row1 overlap: ${JSON.stringify(overlaps(scene, row0.row, row1.row))}`,
  `title source: ${JSON.stringify(built.sources[title])}`,
].join("\n");
