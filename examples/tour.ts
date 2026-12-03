import { validate } from "../src/validate.ts";
import { demos } from "./demos.ts";

const name = Bun.argv[2] ?? "launch";
const demo = demos[name];
if (demo === undefined) throw new Error(`unknown demo ${name}; try ${Object.keys(demos).join(", ")}`);

const result = validate(demo.motion);
if (result.kind === "invalid") {
  for (const diagnostic of result.diagnostics) console.log(`${diagnostic.rule}: ${diagnostic.message}`, diagnostic.at);
  throw new Error("invalid scene");
}
const scene = result.motion;

for (const outcome of demo.audit(scene)) {
  console.log(outcome.diagnostics.length === 0 ? "✓" : "✗", outcome.label);
  for (const diagnostic of outcome.diagnostics) {
    console.log(`  ${diagnostic.severity}: ${diagnostic.message}`, JSON.stringify(diagnostic.evidence));
  }
}
for (const [label, value] of demo.facts(scene)) console.log(label, value);
