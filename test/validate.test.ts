import { expect, test } from "bun:test";
import type { Diagnostic } from "../src/lint.ts";
import type { Interactive, Motion } from "../src/model.ts";
import { validate } from "../src/validate.ts";
import { card } from "./scene.ts";

const diagnostics = (motion: Motion): ReadonlyArray<Diagnostic> => {
  const result = validate(motion);
  return result.kind === "invalid" ? result.diagnostics : [];
};

const broken = (change: Partial<Interactive>): Interactive => ({ ...card, ...change });

test("the example scene is valid", () => {
  expect(validate(card).kind).toBe("valid");
});

test("nodes form a tree from the root", () => {
  const nodes = { a: { kind: "group", children: ["b", "b", "c"] }, b: { kind: "hole" }, lost: { kind: "hole" } } as const;
  expect(diagnostics({ kind: "still", size: [10, 10], root: "a", nodes, rest: {} })).toEqual([
    { rule: "tree", at: { kind: "node", node: "b" }, related: [], message: "has more than one parent" },
    { rule: "tree", at: { kind: "node", node: "a" }, related: [], message: "unknown child c" },
    { rule: "tree", at: { kind: "node", node: "lost" }, related: [], message: "is not reachable from the root" },
  ]);
});

test("clocks have real parents, range inputs and no cycles", () => {
  const found = diagnostics(
    broken({
      clocks: {
        time: { kind: "loop", parent: "time", period: 1 },
        a: { kind: "span", parent: "b", start: 0, duration: 1 },
        b: { kind: "loop", parent: "a", period: 0 },
        c: { kind: "span", parent: "nowhere", start: 0, duration: 1 },
        d: { kind: "input", input: "hover" },
      },
      tracks: {},
    }),
  );
  expect(found.map((d) => [d.rule, d.at])).toEqual([
    ["clocks", { kind: "clock", clock: "time" }],
    ["clocks", { kind: "clock", clock: "b" }],
    ["clocks", { kind: "clock", clock: "c" }],
    ["clocks", { kind: "clock", clock: "d" }],
    ["clock-cycles", { kind: "clock", clock: "time" }],
    ["clock-cycles", { kind: "clock", clock: "a" }],
    ["clock-cycles", { kind: "clock", clock: "b" }],
  ]);
});

test("inputs start at one of their values", () => {
  const found = diagnostics(
    broken({
      inputs: {
        hover: { kind: "choice", initial: "maybe", values: { on: { transition: -1, set: { ghost: { opacity: 0 } } } } },
        progress: { kind: "range", initial: 2, min: 0, max: 1 },
      },
    }),
  );
  expect(found).toEqual([
    { rule: "inputs", at: { kind: "input", input: "hover" }, related: [], message: "initial maybe is not one of its values" },
    { rule: "inputs", at: { kind: "choice", input: "hover", value: "on" }, related: [], message: "transition must not be negative" },
    {
      rule: "inputs",
      at: { kind: "choice", input: "hover", value: "on" },
      related: [{ kind: "node", node: "ghost" }],
      message: "unknown node ghost",
    },
    { rule: "inputs", at: { kind: "input", input: "progress" }, related: [], message: "initial is outside min and max" },
  ]);
});

test("tracks have ordered keys and each property has one owner", () => {
  const found = diagnostics(
    broken({
      tracks: {
        card: {
          opacity: { clock: "time", keys: [] },
          offset: { clock: "intro", keys: [{ at: 0, value: [0, 0], ease: { kind: "linear" } as const }] },
        },
        dot: { rotate: { clock: "time", keys: [{ at: 1, value: 0, ease: { kind: "linear" } as const }, { at: 1, value: 1, ease: { kind: "linear" } as const }] } },
      },
    }),
  );
  expect(found).toEqual([
    { rule: "tracks", at: { kind: "property", node: "card", property: "opacity" }, related: [], message: "has no keys" },
    { rule: "tracks", at: { kind: "property", node: "dot", property: "rotate" }, related: [], message: "keys must be in increasing order" },
    {
      rule: "single-owner",
      at: { kind: "property", node: "card", property: "offset" },
      related: [
        { kind: "clock", clock: "intro" },
        { kind: "input", input: "hover" },
      ],
      message: "has more than one owner",
    },
  ]);
});

test("node contents and the stage are well formed", () => {
  const found = diagnostics({
    kind: "still",
    size: [0, 10],
    root: "a",
    nodes: {
      a: { kind: "group", children: ["p", "r", "t"] },
      p: { kind: "path", points: [[0, 0]], closed: false, stroke: { kind: "none" } },
      r: { kind: "rect", radius: -1, stroke: { kind: "solid", color: [0, 0, 0, 1], width: -2 } },
      t: { kind: "text", content: "x", font: "serif", fontSize: 0, weight: 400 },
    },
    rest: { ghost: { opacity: 0 } },
  });
  expect(found.map((d) => d.message)).toEqual([
    "a path needs at least two points",
    "radius must not be negative",
    "stroke width must not be negative",
    "font size must be positive",
    "has a rest pose but is not a node",
    "stage size must be positive",
  ]);
});
