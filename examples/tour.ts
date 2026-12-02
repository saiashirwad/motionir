import { curve, valueAt } from "../src/evaluate.ts";
import { lint } from "../src/lint.ts";
import { overlaps, prove, visible } from "../src/prove.ts";
import { boundsAt, hitTest } from "../src/space.ts";
import { validate } from "../src/validate.ts";
import { legible } from "./rules.ts";
import { built } from "./scene.ts";

const result = validate(built.motion);
if (result.kind === "invalid") {
  for (const diagnostic of result.diagnostics) {
    const id = "node" in diagnostic.at ? diagnostic.at.node : "clock" in diagnostic.at ? diagnostic.at.clock : "input" in diagnostic.at ? diagnostic.at.input : "";
    const source = built.sources[id];
    console.log(`${source?.file}:${source?.line} ${diagnostic.rule}: ${diagnostic.message}`);
  }
  throw new Error("invalid scene");
}
const scene = result.motion;
const { card, cover, disc, groove, title, artist, panel, row0, row1, row2, frame } = built.refs;

console.log("kind", scene.kind, "nodes", Object.keys(scene.nodes).length);
console.log("title declared at", built.sources[title]);
console.log("row0 refs", row0);

console.log("frame opacity at 0.6s", valueAt(scene, frame, "opacity", { time: 0.6, events: [] }));
console.log("frame scale curve exact?", (curve(scene, frame, "scale") as { exact: boolean }).exact);
console.log("card bounds at 2s", boundsAt(scene, card, { time: 2, events: [] }));
console.log("what is at (240, 140) at 2s", hitTest(scene, [240, 140], { time: 2, events: [] }));

console.log("row2 visible", visible(scene, row2.row));
console.log("row1 overlaps row2", overlaps(scene, row1.row, row2.row));

for (const claim of [
  { kind: "within", node: frame, property: "opacity", min: 0, max: 1 },
  { kind: "on-stage", node: card },
  { kind: "apart", a: row0.row, b: row1.row },
  { kind: "apart", a: cover, b: title },
  { kind: "apart", a: disc, b: groove },
] as const) {
  console.log("prove", JSON.stringify(claim), "→", JSON.stringify(prove(scene, claim)));
}

console.log("lint", lint(scene, [legible([title, artist, row0.title, row1.title, row2.title], panel, 4.5)]));
