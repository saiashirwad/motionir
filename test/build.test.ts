import { expect, test } from "bun:test";
import { group, motion, shape, text, type NodeRef } from "../src/build.ts";
import { validate } from "../src/validate.ts";
import { built, card } from "./scene.ts";

test("the builder produces the same IR as the hand-written scene", () => {
  expect(built.motion).toEqual(card);
  expect(validate(built.motion).kind).toBe("valid");
});

test("every declaration becomes a typed ref without being returned", () => {
  const card: NodeRef<"shape"> = built.refs.card;
  const stage: NodeRef<"group"> = built.refs.stage;
  type Typo = "crad" extends keyof typeof built.refs ? false : true;
  const typo: Typo = true;
  expect<ReadonlyArray<unknown>>([card, stage, typo]).toEqual(["card", "stage", true]);
  expect(Object.keys(built.refs).sort()).toEqual(["card", "dial", "dot", "hover", "intro", "progress", "pulse", "stage"]);
});

test("nested groups own only their direct children", () => {
  const nested = motion("root", { duration: 1 }, function* () {
    yield* group("outer", function* () {
      yield* group("inner", function* () {
        yield* text("label");
      });
      yield* shape("box");
    });
  });
  expect(nested.motion.nodes).toEqual({
    root: { kind: "group", children: ["outer"] },
    outer: { kind: "group", children: ["inner", "box"] },
    inner: { kind: "group", children: ["label"] },
    label: { kind: "text" },
    box: { kind: "shape" },
  });
  expect(nested.motion.kind).toBe("still");
  const label: NodeRef<"text"> = nested.refs.label;
  expect<string>(label).toBe("label");
});

test("declaring an id twice throws", () => {
  expect(() =>
    motion("root", { duration: 1 }, function* () {
      yield* shape("a");
      yield* shape("a");
    }),
  ).toThrow("a is declared twice");
});
