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
  const nodes = { a: { kind: "group", children: ["b", "b", "c"] }, b: { kind: "shape" }, lost: { kind: "text" } } as const;
  expect(diagnostics({ kind: "still", root: "a", nodes })).toEqual([
    { rule: "tree", at: { kind: "node", id: "b" }, message: "has more than one parent" },
    { rule: "tree", at: { kind: "node", id: "a" }, message: "unknown child c" },
    { rule: "tree", at: { kind: "node", id: "lost" }, message: "is not reachable from the root" },
  ]);
});

test("clocks reference real parents and inputs of the right kind, without cycles", () => {
  const found = diagnostics(
    broken({
      clocks: {
        main: { kind: "root", duration: 4 },
        a: { kind: "span", parent: "b", start: 0, duration: 1 },
        b: { kind: "loop", parent: "a", period: 0 },
        c: { kind: "span", parent: "nowhere", start: 0, duration: 1 },
        d: { kind: "input", input: "hover" },
        e: { kind: "change", input: "progress", duration: 1 },
        f: { kind: "change", input: "hover", duration: 1 },
        g: { kind: "change", input: "hover", duration: 1 },
      },
      lanes: [],
    }),
  );
  expect(found.map((d) => [d.rule, d.at])).toEqual([
    ["clock-references", { kind: "clock", id: "c" }],
    ["clock-references", { kind: "clock", id: "d" }],
    ["clock-references", { kind: "clock", id: "e" }],
    ["clock-cycles", { kind: "clock", id: "a" }],
    ["clock-cycles", { kind: "clock", id: "b" }],
    ["clock-lengths", { kind: "clock", id: "b" }],
    ["transitions", { kind: "clock", id: "g" }],
  ]);
});

test("lanes have ordered keys and one owner per property", () => {
  const found = diagnostics(
    broken({
      lanes: [
        { kind: "opacity", node: "card", clock: "main", keys: [] },
        { kind: "rotate", node: "dot", clock: "main", keys: [{ t: 1, value: 0 }, { t: 1, value: 1 }] },
        { kind: "offset", node: "card", clock: "main", keys: [{ t: 0, value: [0, 0] }] },
      ],
    }),
  );
  expect(found).toEqual([
    { rule: "lanes", at: { kind: "lane", index: 0 }, message: "has no keys" },
    { rule: "lanes", at: { kind: "lane", index: 1 }, message: "keys must be in increasing time" },
    { rule: "single-owner", at: { kind: "motion" }, message: "card.offset is set by lane 2, input hover" },
  ]);
});

test("variants name a real choice value once", () => {
  const found = diagnostics(
    broken({
      variants: [
        { input: "hover", value: "maybe", set: [] },
        { input: "hover", value: "on", set: [] },
        { input: "hover", value: "on", set: [{ kind: "opacity", node: "ghost", value: 0 }] },
      ],
    }),
  );
  expect(found.map((d) => d.message)).toEqual([
    "maybe is not a value of hover",
    "hover = on is already defined",
    "unknown node ghost",
  ]);
});
