import { expect, test } from "bun:test";
import { after, easing, group, hex, keys, motion, rect, scope, span, stagger, text, type ClockRef, type NodeRef } from "../src/build.ts";
import { validate } from "../src/validate.ts";
import { built, card } from "./scene.ts";

test("the builder produces the same IR as the hand-written scene", () => {
  expect(built.motion).toEqual(card);
  expect(validate(built.motion).kind).toBe("valid");
});

test("every declaration becomes a typed ref without being returned", () => {
  const card: NodeRef<"rect"> = built.refs.card;
  const stage: NodeRef<"group"> = built.refs.stage;
  type Typo = "crad" extends keyof typeof built.refs ? false : true;
  const typo: Typo = true;
  expect<ReadonlyArray<unknown>>([card, stage, typo]).toEqual(["card", "stage", true]);
  expect(Object.keys(built.refs).sort()).toEqual(["card", "dial", "dot", "hover", "intro", "progress", "pulse", "stage"]);
});

test("nested groups own only their direct children", () => {
  const nested = motion("root", { size: [100, 100], duration: 1 }, function* () {
    yield* group("outer", function* () {
      yield* group("inner", function* () {
        yield* text("label", "hi");
      });
      yield* rect("box");
    });
  });
  expect(nested.motion.nodes).toEqual({
    root: { kind: "group", children: ["outer"] },
    outer: { kind: "group", children: ["inner", "box"] },
    inner: { kind: "group", children: ["label"] },
    label: { kind: "text", content: "hi", font: "system-ui, sans-serif", fontSize: 16, weight: 400 },
    box: { kind: "rect", radius: 0, stroke: { kind: "none" } },
  });
  expect(nested.motion.kind).toBe("still");
  const label: NodeRef<"text"> = nested.refs.label;
  expect<string>(label).toBe("label");
});

test("declaring an id twice throws", () => {
  expect(() =>
    motion("root", { size: [100, 100], duration: 1 }, function* () {
      yield* rect("a");
      yield* rect("a");
    }),
  ).toThrow("a is declared twice");
});

test("static props become the rest pose, colors parse from hex, and keys carry easing", () => {
  const built = motion("root", { size: [100, 100], duration: 2 }, function* () {
    const fade = yield* span("fade", 0, 1);
    yield* rect("a", { size: [10, 20], fill: hex("#ff000080"), opacity: keys(fade, [0, 0, easing.out], [1, 1]) });
  });
  expect(built.motion.rest).toEqual({ a: { size: [10, 20], fill: [1, 0, 0, 128 / 255] } });
  expect(built.motion.kind === "animation" && built.motion.tracks.a?.opacity?.keys[0]?.ease).toEqual(easing.out);
});

test("after and stagger resolve to plain span starts", () => {
  const built = motion("root", { size: [100, 100], duration: 5 }, function* () {
    const intro = yield* span("intro", 0.5, 1);
    yield* stagger("items", { count: 3, start: after(intro, 0.25), duration: 0.5, step: 0.1 });
  });
  const clocks = built.motion.kind === "still" ? {} : built.motion.clocks;
  expect(Object.values(clocks).map((clock) => (clock.kind === "span" ? clock.start : undefined))).toEqual([0.5, 1.75, 1.85, 1.95]);
  expect<ReadonlyArray<string>>(built.refs.items).toEqual(["items.0", "items.1", "items.2"]);
});

test("scope prefixes everything declared inside it and keeps outside refs", () => {
  function* badge(clock: ClockRef) {
    const blink = yield* span("blink", 0, 0.5, clock);
    yield* rect("dot", { opacity: keys(blink, [0, 1], [0.5, 0]) });
  }
  const built = motion("root", { size: [100, 100], duration: 2 }, function* () {
    const intro = yield* span("intro", 0, 1);
    yield* scope("a", () => badge(intro));
    yield* scope("b", () => badge(intro));
  });
  expect<object>(built.refs.a).toEqual({ blink: "a.blink", dot: "a.dot" });
  expect(built.motion.nodes.root).toEqual({ kind: "group", children: ["a.dot", "b.dot"] });
  const clocks = built.motion.kind === "still" ? {} : built.motion.clocks;
  expect(clocks["b.blink"]).toEqual({ kind: "span", parent: "intro", start: 0, duration: 0.5 });
});

test("every declaration records where it was written", () => {
  const built = motion("root", { size: [100, 100], duration: 1 }, function* () {
    yield* rect("a");
  });
  expect(built.sources.a?.file).toEndWith("test/build.test.ts");
  expect(built.sources.a?.line).toBeGreaterThan(0);
});
