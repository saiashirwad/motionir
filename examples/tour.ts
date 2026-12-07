import { capabilities } from "motionir";
import { decodeIR } from "motionir/schema";
import { prove, type Outcome } from "motionir/prove";
import { demos } from "./demos.ts";

const name = Bun.argv[2] ?? "launch";
const demo = demos[name];
if (demo === undefined) throw new Error(`unknown demo ${name}; try ${Object.keys(demos).join(", ")}`);

const round = (n: number) => n.toFixed(3);

const compact = (outcome: Extract<Outcome, { status: "fail" }>): string => {
  const found = outcome.counterexample;
  if (found === undefined) return "";
  const { params, events } = found.trace;
  const lines = [
    `    params: ${JSON.stringify(params)}`,
    `    events: ${JSON.stringify(events)}`,
    `    during: ${found.during.map(({ from, to }) => `${round(from)}–${round(to)}`).join(", ")}`,
    `    witness: ${round(found.trace.time)}s, precision ${found.precision}`,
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
const report = prove(demo.scene, demo.checks);
const elapsed = performance.now() - started;

for (const outcome of report.outcomes) {
  if (outcome.status === "pass") {
    const scope = outcome.scope === "all" ? "all scenarios" : `bounded${outcome.overlap === undefined ? "" : `, overlap ${outcome.overlap}`}`;
    console.log(`✓ ${outcome.label} (${scope})`);
    continue;
  }
  if (outcome.status === "unknown") {
    console.log(`? ${outcome.label}`);
    console.log(`  ${outcome.severity}: ${outcome.message}`);
    continue;
  }
  console.log(`✗ ${outcome.label}`);
  console.log(`  ${outcome.severity}: ${outcome.message}`);
  console.log(compact(outcome));
}
const unknown = report.outcomes.filter((outcome) => outcome.status === "unknown").length;
const bounded = report.outcomes.filter((outcome) => outcome.status === "pass" && outcome.scope === "bounded").length;
console.log(`checked ${report.outcomes.length} checks in ${Math.round(elapsed)}ms, ok=${report.ok}, proved=${report.proved}, unknown=${unknown}, bounded=${bounded}`);

for (const [label, value] of demo.facts()) console.log(`${label}: ${value}`);

const again = decodeIR(JSON.parse(JSON.stringify(demo.scene.ir)));
const same = Bun.deepEquals(again, demo.scene.ir);
console.log(`json round trip: ${same ? "identical" : "different"}`);
