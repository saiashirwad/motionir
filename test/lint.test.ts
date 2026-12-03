import { expect, test } from "bun:test";
import { Effect, Result, Schema } from "effect";
import { audit, config, lint, Report, rule } from "../src/lint.ts";
import { NodeId } from "../src/model.ts";
import { inside } from "../src/prove.ts";
import { structure, validate, type Checked } from "../src/validate.ts";
import { card } from "./scene.ts";

const checked = (): Checked => {
  const result = validate(card);
  if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics));
  return result.motion;
};

const perNode = rule("per-node", {
  options: Schema.Struct({}),
  data: Schema.Struct({ node: Schema.String }),
  *check({ nodes }) {
    for (const node of nodes) yield { at: { kind: "node", node }, related: [], data: { node }, evidence: { kind: "static" } };
  },
  describe: ({ node }) => `saw ${node}`,
});

const above = rule("above", {
  options: Schema.Struct({ maximum: Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0.5))) }),
  data: Schema.Struct({ maximum: Schema.Finite }),
  *check({ nodes, curve }, { maximum }) {
    for (const node of nodes) {
      const found = curve(node, "opacity");
      if (found.kind === "track" && found.pieces.some((piece) => piece.end > maximum)) {
        yield { at: { kind: "property", node, property: "opacity" }, related: [], data: { maximum }, evidence: { kind: "static" } };
      }
    }
  },
  describe: ({ maximum }) => `above ${maximum}`,
});

const never = rule("never", { options: Schema.Struct({}), data: Schema.Unknown, check: () => [], describe: () => "" });

const watch = rule("watch", {
  options: Schema.Struct({ node: NodeId, others: Schema.optionalKey(Schema.Array(NodeId)) }),
  data: Schema.Unknown,
  check: () => {
    throw new Error("check must not run");
  },
  describe: () => "",
});

test("a rule without options is called bare", () => {
  const found = lint(checked(), [perNode()]);
  expect(found.map((diagnostic) => diagnostic.message)).toEqual(["saw stage", "saw card", "saw dot", "saw dial"]);
  expect(found[0]).toMatchObject({ rule: "per-node", label: "per-node", severity: "error", options: {}, related: [], evidence: { kind: "static" } });
});

test("options merge over defaults and travel with diagnostics", () => {
  const motion = checked();
  expect(lint(motion, [above()]).map((diagnostic) => [diagnostic.options, diagnostic.message])).toEqual([[{ maximum: 0.5 }, "above 0.5"]]);
  expect(lint(motion, [above({ maximum: 0.9 })]).map((diagnostic) => [diagnostic.options, diagnostic.message])).toEqual([[{ maximum: 0.9 }, "above 0.9"]]);
  expect(lint(motion, [above({ maximum: 1 })])).toEqual([]);
});

test("settings carry label and severity", () => {
  const [found] = lint(checked(), [above().as("fade").warn()]);
  expect(found).toMatchObject({ rule: "above", label: "fade", severity: "warning" });
});

test("within narrows the nodes in context", () => {
  const motion = checked();
  expect(lint(motion, [perNode().in("dot")]).map((diagnostic) => diagnostic.message)).toEqual(["saw dot"]);
  expect(lint(motion, [perNode().in("dial", "card")]).map((diagnostic) => diagnostic.message)).toEqual(["saw dial", "saw card"]);
});

test("audit returns one outcome per use, including passing ones", () => {
  const outcomes = audit(checked(), [never(), perNode().in("dot").as("dots")]);
  expect(outcomes.map((outcome) => [outcome.rule, outcome.label, outcome.diagnostics.length])).toEqual([
    ["never", "never", 0],
    ["per-node", "dots", 1],
  ]);
});

const rules = [above, perNode, never];

test("config decodes tuples into uses that audit like hand-built ones", () => {
  const motion = checked();
  const uses = Schema.decodeUnknownSync(config(rules))([["above", { maximum: 0.2 }], ["per-node", {}, { within: ["dot"] }], ["never"]]);
  expect(audit(motion, uses)).toEqual(audit(motion, [above({ maximum: 0.2 }), perNode().in("dot"), never()]));
  expect(uses.map((found) => found.rule.name)).toEqual(["above", "per-node", "never"]);
});

test("config refuses bad options with a path and unknown rule names", () => {
  const wrongType = Schema.decodeUnknownResult(config(rules))([["above", { maximum: "high" }]]);
  expect(Result.isFailure(wrongType) && String(wrongType.failure.message)).toContain("maximum");
  expect(Result.isFailure(Schema.decodeUnknownResult(config(rules))([["missing"]]))).toBe(true);
});

test("a use survives a config round trip", () => {
  const encoded = [["above", { maximum: 0.2 }, { label: "fade", within: ["dot"], severity: "warning" }]] as const;
  const codec = config(rules);
  const uses = Schema.decodeUnknownSync(codec)(encoded);
  expect(Schema.encodeSync(codec)(uses)).toEqual(encoded);
  expect(() => Schema.toJsonSchemaDocument(codec)).not.toThrow();
});

test("an unknown node in options is reported and the check does not run", () => {
  const motion = checked();
  const [outcome] = audit(motion, [watch({ node: "dot", others: ["dial", "ghost"] })]);
  expect(outcome?.diagnostics).toMatchObject([{ message: "unknown node ghost", at: { kind: "node", node: "ghost" }, severity: "error" }]);
  expect(lint(motion, [watch({ node: "nope" })]).map((diagnostic) => diagnostic.message)).toEqual(["unknown node nope"]);
});

test("options that fail their schema become one error diagnostic", () => {
  const found = lint(checked(), [above({ maximum: "high" } as never)]);
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ severity: "error", at: { kind: "motion" } });
  expect(found[0]?.message).toContain("maximum");
});

test("a report round-trips through its schema", () => {
  const report = audit(checked(), [perNode().in("dot"), above().warn()]);
  expect(Schema.decodeUnknownSync(Report)(Schema.encodeSync(Report)(report))).toEqual(report);
});

test("a pack is an array of uses that spreads into lint", () => {
  const pack = [perNode(), above({ maximum: 0.2 })];
  const found = lint(checked(), [...pack, never()]);
  expect(found.map((diagnostic) => diagnostic.rule)).toEqual(["per-node", "per-node", "per-node", "per-node", "above"]);
});
test("uses are immutable and carry options and settings", () => {
  const base = above({ maximum: 0.2 });
  const labelled = base.as("fade").in("dot").warn();
  expect(base.settings).toEqual({});
  expect([labelled.rule.name, labelled.options, labelled.settings]).toEqual(["above", { maximum: 0.2 }, { label: "fade", within: ["dot"], severity: "warning" }]);
});

test("a rule carries its literal name and falls back to its options as data", () => {
  const name: "inside" = inside.name;
  expect(name).toBe("inside");
  expect(inside.data).toBe(inside.options);
  expect(perNode.data).not.toBe(perNode.options);
  expect(inside({ node: "dot", container: "card" }).rule).toBe(inside);
});

test("structural uses run in an ordinary audit list", () => {
  expect(audit(checked(), [...structure, never()])).toHaveLength(structure.length + 1);
  expect(lint(card, structure)).toEqual([]);
});

test("config encodes a use back to a tuple typed by its rule", () => {
  const encoded: ReadonlyArray<readonly [name: "above" | "never", options?: { readonly maximum?: number }, settings?: unknown]> = Schema.encodeSync(config([above, never]))([above({ maximum: 0.2 })]);
  expect(encoded).toEqual([["above", { maximum: 0.2 }, {}]]);
});
