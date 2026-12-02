import { lint } from "../src/lint.ts";
import { prove } from "../src/prove.ts";
import { validate } from "../src/validate.ts";
import { demo } from "./deploy.ts";

const result = validate(demo.motion);
if (result.kind === "invalid") {
  for (const diagnostic of result.diagnostics) console.log(`${diagnostic.rule}: ${diagnostic.message}`, diagnostic.at);
  throw new Error("invalid scene");
}
const scene = result.motion;

for (const [label, claim] of demo.claims) {
  const proof = prove(scene, claim);
  console.log(proof.kind === "holds" ? "✓" : "✗", label, proof.kind === "fails" ? JSON.stringify({ message: proof.message, during: proof.during, trace: proof.trace }) : proof.exact ? "(exact)" : "");
}
for (const finding of lint(scene, demo.rules)) console.log("lint", finding.rule, JSON.stringify(finding.at), finding.message);
for (const [label, value] of demo.facts(scene)) console.log(label, value);
