import { expect, test } from "bun:test";
import { easing } from "../src/build.ts";
import { clockPieces, curve, defaults, ease, valueAt } from "../src/evaluate.ts";
import type { Event, Motion, Trace } from "../src/model.ts";
import { validate, type Checked } from "../src/validate.ts";
import { built, card as fixture } from "./scene.ts";

const valid = <M extends Motion>(motion: M): Checked<M> => {
  const result = validate(motion);
  if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics));
  return result.motion;
};

const scene = valid(built.motion);
const { card, dot, dial, hover, progress } = built.refs;
const at = (time: number, ...events: Event[]): Trace => ({ time, events });

test("an unanimated property is at its node's rest pose, or the default", () => {
  const still = valid({ kind: "still", size: [10, 10], root: "a", nodes: { a: { kind: "hole" } }, rest: { a: { opacity: 0.5 } } });
  expect(valueAt(still, "a", "opacity", at(3))).toBe(0.5);
  expect(valueAt(still, "a", "rotate", at(3))).toBe(defaults.rotate);
});

test("a span holds its ends and interpolates between keys", () => {
  expect(valueAt(scene, card, "opacity", at(0))).toBe(0);
  expect(valueAt(scene, card, "opacity", at(1.5))).toBe(0.5);
  expect(valueAt(scene, card, "opacity", at(9))).toBe(1);
});

test("a loop keeps wrapping after the duration", () => {
  expect(valueAt(scene, dot, "scale", at(0.5))).toEqual([1.5, 1.5]);
  expect(valueAt(scene, dot, "scale", at(3))).toEqual([2, 2]);
  expect(valueAt(scene, dot, "scale", at(9.5))).toEqual([1.5, 1.5]);
});

test("a range input drives its clock, starting at its initial value", () => {
  expect(valueAt(scene, dial, "rotate", at(0))).toBe(0);
  expect(valueAt(scene, dial, "rotate", at(1, { kind: "set", at: 0.5, input: progress, value: 0.25 }))).toBe(90);
  expect(valueAt(scene, dial, "rotate", at(1, { kind: "set", at: 0.5, input: progress, value: 7 }))).toBe(360);
});

test("choosing a value transitions to its pose", () => {
  const hovered = (time: number) => at(time, { kind: "choose", at: 1, input: hover, value: "on" });
  expect(valueAt(scene, card, "offset", hovered(0.5))).toEqual([0, 0]);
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

test("easing shapes progress between keys", () => {
  expect(ease(easing.linear, 0.25)).toBe(0.25);
  expect(ease(easing.step, 0.99)).toBe(0);
  expect(ease(easing.inOut, 0)).toBe(0);
  expect(ease(easing.inOut, 1)).toBe(1);
  expect(ease(easing.inOut, 0.5)).toBeCloseTo(0.5, 5);
  expect(ease(easing.out, 0.25)).toBeGreaterThan(0.25);
  expect(ease(easing.back, 0.8)).toBeGreaterThan(1);
});

test("a step key holds its value until the next key", () => {
  const stepped = valid({
    ...fixture,
    tracks: { card: { rotate: { clock: "time", keys: [{ at: 0, value: 0, ease: easing.step }, { at: 2, value: 90, ease: easing.linear }] } } },
  });
  expect(valueAt(stepped, "card", "rotate", at(1.99))).toBe(0);
  expect(valueAt(stepped, "card", "rotate", at(2))).toBe(90);
  expect(curve(stepped, "card", "rotate")).toEqual({
    kind: "track",
    driver: { kind: "time" },
    exact: true,
    pieces: [
      { from: 0, to: 2, start: 0, end: 0 },
      { from: 2, to: 4, start: 90, end: 90 },
    ],
  });
});

test("colors interpolate per channel", () => {
  const tinted = valid({
    ...fixture,
    tracks: {
      card: { fill: { clock: "time", keys: [{ at: 0, value: [0, 0, 0, 1], ease: easing.linear }, { at: 2, value: [1, 0.5, 0, 1], ease: easing.linear }] } },
    },
  });
  expect(valueAt(tinted, "card", "fill", at(1))).toEqual([0.5, 0.25, 0, 1]);
});

test("a curve gives exact pieces over its driver", () => {
  expect(curve(scene, card, "opacity")).toEqual({
    kind: "track",
    driver: { kind: "time" },
    exact: true,
    pieces: [
      { from: 0, to: 1, start: 0, end: 0 },
      { from: 1, to: 2, start: 0, end: 1 },
      { from: 2, to: 4, start: 1, end: 1 },
    ],
  });
  expect(curve(scene, dot, "scale")).toMatchObject({ exact: true, pieces: { length: 4 } });
  expect(curve(scene, dial, "rotate")).toMatchObject({ driver: { kind: "range", input: "progress" } });
  expect(curve(scene, card, "offset")).toEqual({ kind: "choice", input: "hover", values: { off: [0, 0], on: [0, -10] } });
  expect(curve(scene, dot, "rotate")).toEqual({ kind: "rest", value: 0 });
});

test("an eased track is flattened and marked inexact", () => {
  const eased = valid({
    ...fixture,
    tracks: { card: { opacity: { clock: "time", keys: [{ at: 0, value: 0, ease: easing.inOut }, { at: 2, value: 1, ease: easing.linear }] } } },
  });
  const found = curve(eased, "card", "opacity");
  expect(found.kind === "track" && found.exact).toBe(false);
  expect(found.kind === "track" && found.pieces.length).toBe(17);
});

test("an event of the wrong kind throws", () => {
  expect(() => valueAt(scene, card, "offset", at(1, { kind: "set", at: 0, input: hover, value: 1 }))).toThrow();
});

test("playback and curves agree on every linear track", () => {
  const duration = scene.kind === "still" ? 0 : scene.duration;
  for (const node of Object.keys(scene.nodes)) {
    for (const property of ["opacity", "rotate"] as const) {
      const found = curve(scene, node, property);
      if (found.kind !== "track" || found.driver.kind !== "time") continue;
      for (let time = 0; time <= duration; time += 0.037) {
        const piece = found.pieces.findLast((p) => p.from <= time && time <= p.to)!;
        const u = piece.to === piece.from ? 0 : (time - piece.from) / (piece.to - piece.from);
        expect(valueAt(scene, node, property, at(time))).toBeCloseTo(piece.start + (piece.end - piece.start) * u, 9);
      }
    }
    const scale = curve(scene, node, "scale");
    if (scale.kind !== "track") continue;
    for (let time = 0; time <= duration; time += 0.037) {
      const piece = scale.pieces.findLast((p) => p.from <= time && time <= p.to)!;
      const u = piece.to === piece.from ? 0 : (time - piece.from) / (piece.to - piece.from);
      expect(valueAt(scene, node, "scale", at(time))[0]).toBeCloseTo(piece.start[0] + (piece.end[0] - piece.start[0]) * u, 9);
    }
  }
});

test("clockPieces and curve extend looping pieces up to a given time horizon", () => {
  expect(clockPieces(scene, "pulse").pieces).toHaveLength(2);
  expect(clockPieces(scene, "pulse", 6).pieces).toEqual([
    { from: 0, to: 2, start: 0, end: 2 },
    { from: 2, to: 4, start: 0, end: 2 },
    { from: 4, to: 6, start: 0, end: 2 },
  ]);
  expect(curve(scene, dot, "scale")).toMatchObject({ pieces: { length: 4 } });
  expect(curve(scene, dot, "scale", 6)).toMatchObject({ pieces: { length: 6 } });
});
