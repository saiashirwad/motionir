import { expect, test } from "bun:test";
import { audit, auditConfig, lint, type Rule } from "../src/lint.ts";
import { validate, type Checked } from "../src/validate.ts";
import { card } from "./scene.ts";

const checked = (): Checked => {
  const result = validate(card);
  if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics));
  return result.motion;
};

const perNode: Rule<void, { readonly node: string }> = {
  name: "per-node",
  defaults: {},
  *check({ nodes }) {
    for (const node of nodes) yield { at: { kind: "node", node }, related: [], data: { node }, evidence: { kind: "static" } };
  },
  describe: ({ node }) => `saw ${node}`,
};

const above: Rule<{ readonly maximum: number }, { readonly maximum: number }, { readonly maximum: 0.5 }> = {
  name: "above",
  defaults: { maximum: 0.5 },
  *check({ nodes, curve }, { maximum }) {
    for (const node of nodes) {
      const found = curve(node, "opacity");
      if (found.kind === "track" && found.pieces.some((piece) => piece.end > maximum)) {
        yield { at: { kind: "property", node, property: "opacity" }, related: [], data: { maximum }, evidence: { kind: "static" } };
      }
    }
  },
  describe: ({ maximum }) => `above ${maximum}`,
};

const never: Rule<void> = { name: "never", defaults: {}, check: () => [], describe: () => "" };

test("a void-options rule is used bare", () => {
  const found = lint(checked(), [[perNode]]);
  expect(found.map((diagnostic) => diagnostic.message)).toEqual(["saw stage", "saw card", "saw dot", "saw dial"]);
  expect(found[0]).toMatchObject({ rule: "per-node", label: "per-node", severity: "error", options: undefined, related: [], evidence: { kind: "static" } });
});

test("options merge over defaults and travel with diagnostics", () => {
  const motion = checked();
  expect(lint(motion, [[above]]).map((diagnostic) => [diagnostic.options, diagnostic.message])).toEqual([[{ maximum: 0.5 }, "above 0.5"]]);
  expect(lint(motion, [[above, { maximum: 0.9 }]]).map((diagnostic) => [diagnostic.options, diagnostic.message])).toEqual([[{ maximum: 0.9 }, "above 0.9"]]);
  expect(lint(motion, [[above, { maximum: 1 }]])).toEqual([]);
});

test("settings carry label and severity", () => {
  const [found] = lint(checked(), [[above, {}, { label: "fade", severity: "warning" }]]);
  expect(found).toMatchObject({ rule: "above", label: "fade", severity: "warning" });
});

test("within narrows the nodes in context", () => {
  const motion = checked();
  expect(lint(motion, [[perNode, undefined, { within: "dot" }]]).map((diagnostic) => diagnostic.message)).toEqual(["saw dot"]);
  expect(lint(motion, [[perNode, undefined, { within: ["dial", "card"] }]]).map((diagnostic) => diagnostic.message)).toEqual(["saw dial", "saw card"]);
});

test("audit returns one outcome per use, including passing ones", () => {
  const outcomes = audit(checked(), [[never], [perNode, undefined, { within: "dot", label: "dots" }]]);
  expect(outcomes.map((outcome) => [outcome.rule, outcome.label, outcome.diagnostics.length])).toEqual([
    ["never", "never", 0],
    ["per-node", "dots", 1],
  ]);
});

test("auditConfig runs rules by name and rejects unknown ones", () => {
  const registry = { above, "per-node": perNode };
  const outcomes = auditConfig(checked(), registry, [["above", { maximum: 0.2 }], ["per-node", {}, { within: "dot" }]]);
  expect(outcomes.map((outcome) => [outcome.rule, outcome.options, outcome.diagnostics.length])).toEqual([
    ["above", { maximum: 0.2 }, 1],
    ["per-node", {}, 1],
  ]);
  expect(() => auditConfig(checked(), registry, [["missing"]])).toThrow("unknown rule missing");
});

test("an as-const pack spreads into lint", () => {
  const pack = [[perNode], [above, { maximum: 0.2 }]] as const;
  const found = lint(checked(), [...pack, [never]]);
  expect(found.map((diagnostic) => diagnostic.rule)).toEqual(["per-node", "per-node", "per-node", "per-node", "above"]);
});
