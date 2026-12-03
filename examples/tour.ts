import { decodeScene, encodeScene, capabilities } from "motionir/schema";
import { prove, type Outcome } from "motionir/prove";
import { demos } from "./demos.ts";

const name = Bun.argv[2] ?? "launch";
const demo = demos[name];
if (demo === undefined) throw new Error(`unknown demo ${name}; try ${Object.keys(demos).join(", ")}`);

const round = (n: number) => n.toFixed(3);

const compact = (outcome: Extract<Outcome, { status: "fail" }>): string => {
  const found = outcome.counterexample;
  if (found === undefined) return "";
  const { inputs, events } = found.trace;
  const lines = [
    `    inputs: ${JSON.stringify(inputs)}`,
    `    events: ${JSON.stringify(events)}`,
    `    during: ${found.during.map(({ from, to }) => `${round(from)}–${round(to)}`).join(", ")}`,
  ];
  return lines.join("\n");
};

console.log(demo.title);
console.log(
  "capabilities:",
  Object.entries(capabilities(demo.scene))
    .map(([key, value]) => `${key}=${value}`)
    .join(" "),
);

const started = performance.now();
const report = prove(demo.scene);
const elapsed = performance.now() - started;

for (const outcome of report.outcomes) {
  if (outcome.status === "pass") {
    console.log(`✓ ${outcome.label}`);
    continue;
  }
  console.log(`✗ ${outcome.label}`);
  console.log(`  ${outcome.severity}: ${outcome.message}`);
  console.log(compact(outcome));
}
console.log(`proved ${report.outcomes.length} checks in ${Math.round(elapsed)}ms, ok=${report.ok}`);

for (const [label, value] of demo.facts()) console.log(`${label}: ${value}`);

const again = decodeScene(JSON.parse(JSON.stringify(encodeScene(demo.scene))));
const same = Bun.deepEquals(again.ir, demo.scene.ir);
console.log(`json round trip: ${same ? "identical" : "different"}`);
