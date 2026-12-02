import { expect, test } from "bun:test";
import { clockTime, rest, valueAt, type Moment } from "../src/evaluate.ts";
import type { Motion } from "../src/model.ts";
import { validate, type Checked } from "../src/validate.ts";
import { built } from "./scene.ts";

const valid = <M extends Motion>(motion: M): Checked<M> => {
  const result = validate(motion);
  if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics));
  return result.motion;
};

const scene = valid(built.motion);
const { card, dot, dial, hover, progress, pulse } = built.refs;
const at = (time: number, inputs: Moment["inputs"] = {}): Moment => ({ time, inputs });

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
  expect(clockTime(scene, pulse, at(3.5))).toBe(1.5);
  expect(valueAt(scene, dot, "scale", at(0.5))).toEqual([1.5, 1.5]);
  expect(valueAt(scene, dot, "scale", at(3))).toEqual([2, 2]);
});

test("an input clock reads the range value, defaulting to its minimum", () => {
  expect(valueAt(scene, dial, "rotate", at(0))).toBe(0);
  expect(valueAt(scene, dial, "rotate", at(0, { [progress]: { kind: "range", value: 0.25 } }))).toBe(90);
});

test("a choice change transitions between variant values", () => {
  const hovered = (time: number) => at(time, { [hover]: { kind: "choice", value: "on", from: "off", since: 1 } });
  expect(valueAt(scene, card, "offset", at(5))).toEqual([0, 0]);
  expect(valueAt(scene, card, "offset", hovered(1))).toEqual([0, 0]);
  expect(valueAt(scene, card, "offset", hovered(1.25))).toEqual([0, -5]);
  expect(valueAt(scene, card, "offset", hovered(3))).toEqual([0, -10]);
});

test("an unanimated property is at rest", () => {
  expect(valueAt(scene, dot, "rotate", at(2))).toBe(rest.rotate);
});

test("a mismatched input state throws", () => {
  expect(() => valueAt(scene, dial, "rotate", at(0, { [progress]: { kind: "choice", value: "x", from: "x", since: 0 } }))).toThrow();
});
