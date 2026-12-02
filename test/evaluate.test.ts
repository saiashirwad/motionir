import { expect, test } from "bun:test";
import { curve, rest, valueAt } from "../src/evaluate.ts";
import type { Event, Motion, Trace } from "../src/model.ts";
import { validate, type Checked } from "../src/validate.ts";
import { built } from "./scene.ts";

const valid = <M extends Motion>(motion: M): Checked<M> => {
  const result = validate(motion);
  if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics));
  return result.motion;
};

const scene = valid(built.motion);
const { card, dot, dial, hover, progress } = built.refs;
const at = (time: number, ...events: Event[]): Trace => ({ time, events });

test("a still is at rest", () => {
  const still = valid({ kind: "still", root: "a", nodes: { a: { kind: "shape" } } });
  expect(valueAt(still, "a", "opacity", at(3))).toBe(rest.opacity);
});

test("a span holds its ends and interpolates between keys", () => {
  expect(valueAt(scene, card, "opacity", at(0))).toBe(0);
  expect(valueAt(scene, card, "opacity", at(1.5))).toBe(0.5);
  expect(valueAt(scene, card, "opacity", at(9))).toBe(1);
});

test("a loop wraps its parent's time", () => {
  expect(valueAt(scene, dot, "scale", at(0.5))).toEqual([1.5, 1.5]);
  expect(valueAt(scene, dot, "scale", at(3))).toEqual([2, 2]);
  expect(valueAt(scene, dot, "scale", at(3.5))).toEqual([1.5, 1.5]);
});

test("a range input drives its clock, starting at its initial value", () => {
  expect(valueAt(scene, dial, "rotate", at(0))).toBe(0);
  expect(valueAt(scene, dial, "rotate", at(1, { kind: "set", at: 0.5, input: progress, value: 0.25 }))).toBe(90);
  expect(valueAt(scene, dial, "rotate", at(1, { kind: "set", at: 0.5, input: progress, value: 7 }))).toBe(360);
});

test("choosing a value transitions to its pose", () => {
  const hovered = (time: number) => at(time, { kind: "choose", at: 1, input: hover, value: "on" });
  expect(valueAt(scene, card, "offset", hovered(0.5))).toEqual([0, 0]);
  expect(valueAt(scene, card, "offset", hovered(1))).toEqual([0, 0]);
  expect(valueAt(scene, card, "offset", hovered(1.25))).toEqual([0, -5]);
  expect(valueAt(scene, card, "offset", hovered(3))).toEqual([0, -10]);
});

test("an interrupted transition starts again from the previous value", () => {
  const events: Event[] = [
    { kind: "choose", at: 1, input: hover, value: "on" },
    { kind: "choose", at: 1.25, input: hover, value: "off" },
  ];
  expect(valueAt(scene, card, "offset", at(1.25, ...events))).toEqual([0, -10]);
  expect(valueAt(scene, card, "offset", at(1.5, ...events))).toEqual([0, -5]);
});

test("a curve gives exact pieces over its driver", () => {
  expect(curve(scene, card, "opacity")).toEqual({
    kind: "track",
    driver: { kind: "time" },
    pieces: [
      { from: 0, to: 1, start: 0, end: 0 },
      { from: 1, to: 2, start: 0, end: 1 },
      { from: 2, to: 4, start: 1, end: 1 },
    ],
  });
  expect(curve(scene, dot, "scale")).toEqual({
    kind: "track",
    driver: { kind: "time" },
    pieces: [
      { from: 0, to: 1, start: [1, 1], end: [2, 2] },
      { from: 1, to: 2, start: [2, 2], end: [1, 1] },
      { from: 2, to: 3, start: [1, 1], end: [2, 2] },
      { from: 3, to: 4, start: [2, 2], end: [1, 1] },
    ],
  });
  expect(curve(scene, dial, "rotate")).toMatchObject({ driver: { kind: "range", input: "progress" } });
  expect(curve(scene, card, "offset")).toEqual({ kind: "choice", input: "hover", values: { off: [0, 0], on: [0, -10] } });
  expect(curve(scene, dot, "rotate")).toEqual({ kind: "rest", value: 0 });
});

test("an event of the wrong kind throws", () => {
  expect(() => valueAt(scene, card, "offset", at(1, { kind: "set", at: 0, input: hover, value: 1 }))).toThrow();
});
