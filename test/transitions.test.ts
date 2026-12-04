import { describe, expect, test } from "bun:test";
import type { Binding, Event, SceneIR, Scene } from "motionir";
import { at, clockPieces, curve } from "motionir/query";

const lit = <T>(value: T): Binding<T> => ({ kind: "const", value });
const linear = { kind: "linear" } as const;

const wrap = (ir: SceneIR): Scene => ({ ir, refs: {}, sources: {}, checks: [] });

const base = (over: Partial<SceneIR>): SceneIR => ({
  size: [100, 100],
  duration: 2,
  root: "root",
  nodes: { root: { kind: "group", children: ["n"] }, n: { kind: "rect" } },
  bindings: {},
  clocks: {},
  inputs: {},
  ...over,
});

const choice = (values: ReadonlyArray<string>, transition: number, initial = values[0]!) =>
  ({ kind: "choice", values, initial, transition, ease: linear }) as const;

const simple = wrap(
  base({
    bindings: { n: { opacity: { kind: "match", input: "c", cases: { a: lit(0), b: lit(1) } } } },
    inputs: { c: choice(["a", "b"], 1) },
  }),
);

const value = (scene: Scene, time: number, events: ReadonlyArray<Event> = [], inputs: Record<string, string | number> = {}) =>
  at(scene, { time, events, inputs }).value("n", "opacity");

const choose = (input: string, value: string, time: number): Event => ({ kind: "choose", at: time, input, value });

describe("settled values", () => {
  test("initial and trace inputs", () => {
    expect(value(simple, 0)).toBe(0);
    expect(value(simple, 1.5)).toBe(0);
    expect(value(simple, 0, [], { c: "b" })).toBe(1);
    expect(at(simple, { inputs: { c: "b" } }).input("c")).toBe("b");
  });

  test("a choose event ramps linearly over the transition", () => {
    const events = [choose("c", "b", 0)];
    expect(value(simple, 0, events)).toBe(0);
    expect(value(simple, 0.5, events)).toBeCloseTo(0.5, 12);
    expect(value(simple, 1, events)).toBeCloseTo(1, 12);
    expect(value(simple, 1.7, events)).toBe(1);
    expect(at(simple, { time: 0.5, events }).input("c")).toBe("b");
  });

  test("events after the time are not applied", () => {
    const events = [choose("c", "b", 1)];
    expect(value(simple, 0.9, events)).toBe(0);
    expect(at(simple, { time: 0.9, events }).input("c")).toBe("a");
  });

  test("trace inputs settle without a transition and seed the first ramp", () => {
    const events = [choose("c", "a", 0)];
    expect(value(simple, 0, events, { c: "b" })).toBe(1);
    expect(value(simple, 0.5, events, { c: "b" })).toBeCloseTo(0.5, 12);
  });
});

describe("interrupted transitions", () => {
  const events = [choose("c", "b", 0), choose("c", "a", 0.5)];

  test("the in-flight value is continuous at the interruption", () => {
    expect(value(simple, 0.25, events)).toBeCloseTo(0.25, 12);
    expect(value(simple, 0.5, events)).toBeCloseTo(0.5, 12);
    expect(value(simple, 0.5 - 1e-9, events)).toBeCloseTo(0.5, 6);
    expect(value(simple, 0.5 + 1e-9, events)).toBeCloseTo(0.5, 6);
  });

  test("continues from the frozen value toward the new target", () => {
    expect(value(simple, 1, events)).toBeCloseTo(0.25, 12);
    expect(value(simple, 1.5, events)).toBeCloseTo(0, 12);
    expect(value(simple, 1.9, events)).toBe(0);
  });

  test("event order in the trace does not matter", () => {
    expect(value(simple, 1, events.toReversed())).toBeCloseTo(0.25, 12);
  });
});

describe("moving targets", () => {
  const moving = wrap(
    base({
      bindings: {
        n: {
          opacity: {
            kind: "match",
            input: "c",
            cases: { a: lit(0), b: { kind: "keys", clock: "time", keys: [{ at: 0, value: 0, ease: linear }, { at: 2, value: 2, ease: linear }] } },
          },
        },
      },
      inputs: { c: choice(["a", "b"], 1) },
    }),
  );

  test("a moving target is followed live", () => {
    const events = [choose("c", "b", 1)];
    expect(value(moving, 1, events)).toBeCloseTo(0, 12);
    expect(value(moving, 1.5, events)).toBeCloseTo(0.75, 12);
    expect(value(moving, 2, events)).toBeCloseTo(2, 12);
  });

  test("interrupting a moving target stays continuous", () => {
    const events = [choose("c", "b", 1), choose("c", "a", 1.5)];
    expect(value(moving, 1.5 - 1e-9, events)).toBeCloseTo(0.75, 6);
    expect(value(moving, 1.5, events)).toBeCloseTo(0.75, 12);
    expect(value(moving, 2, events)).toBeCloseTo(0.375, 12);
    expect(value(moving, 2.5, events)).toBeCloseTo(0, 12);
  });
});

describe("nested matches", () => {
  const nested = wrap(
    base({
      duration: 4,
      bindings: {
        n: {
          opacity: {
            kind: "match",
            input: "outer",
            cases: { a: lit(0), b: { kind: "match", input: "inner", cases: { x: lit(10), y: lit(20) } } },
          },
        },
      },
      inputs: { outer: choice(["a", "b"], 1), inner: choice(["x", "y"], 2) },
    }),
  );
  const events = [choose("outer", "b", 0), choose("inner", "y", 0.5)];

  test("both choices fold together", () => {
    expect(value(nested, 0, events)).toBeCloseTo(0, 12);
    expect(value(nested, 0.5, events)).toBeCloseTo(5, 12);
    expect(value(nested, 0.75, events)).toBeCloseTo(0.75 * 11.25, 12);
    expect(value(nested, 1.5, events)).toBeCloseTo(15, 12);
    expect(value(nested, 3, events)).toBeCloseTo(20, 12);
  });

  test("the outer choice interrupted while the inner moves", () => {
    const more = [...events, choose("outer", "a", 1)];
    const inFlight = 10 + 10 * (0.5 / 2);
    expect(value(nested, 1, more)).toBeCloseTo(inFlight, 12);
    expect(value(nested, 1.5, more)).toBeCloseTo(inFlight * 0.5, 12);
    expect(value(nested, 2, more)).toBeCloseTo(0, 12);
  });
});

describe("ranges", () => {
  const ranged = wrap(
    base({
      bindings: { n: { opacity: { kind: "keys", clock: "r", keys: [{ at: 0, value: 0, ease: linear }, { at: 10, value: 1, ease: linear }] } } },
      inputs: { r: { kind: "range", min: 0, max: 10, initial: 2 } },
    }),
  );
  const set = (time: number, v: number): Event => ({ kind: "set", at: time, input: "r", value: v });

  test("set events switch instantly", () => {
    const events = [set(0.5, 5)];
    expect(value(ranged, 0.4, events)).toBeCloseTo(0.2, 12);
    expect(value(ranged, 0.5, events)).toBeCloseTo(0.5, 12);
    expect(at(ranged, { time: 1, events }).input("r")).toBe(5);
  });

  test("trace inputs seed the range and values clamp", () => {
    expect(value(ranged, 0, [], { r: 4 })).toBeCloseTo(0.4, 12);
    expect(value(ranged, 1, [set(0.5, 20)])).toBe(1);
    expect(at(ranged, { time: 1, events: [set(0.5, -3)] }).input("r")).toBe(0);
  });

  test("the last set at or before the time wins", () => {
    const events = [set(0.8, 9), set(0.2, 3)];
    expect(value(ranged, 0.5, events)).toBeCloseTo(0.3, 12);
    expect(value(ranged, 1, events)).toBeCloseTo(0.9, 12);
  });

  test("clock pieces split at set events", () => {
    const pieces = clockPieces(ranged, "r", { events: [set(0.5, 5)], until: 1 });
    expect(pieces).toEqual([
      { from: 0, to: 0.5, start: 2, end: 2 },
      { from: 0.5, to: 1, start: 5, end: 5 },
    ]);
  });
});

describe("curve over transitions", () => {
  const events = [choose("c", "b", 0), choose("c", "a", 0.5)];

  test("pieces are continuous, exact, and agree with at()", () => {
    const found = curve(simple, "n", "opacity", { events });
    expect(found.exact).toBe(true);
    const { pieces } = found;
    expect(pieces[0]!.from).toBe(0);
    expect(pieces.at(-1)!.to).toBe(2);
    pieces.slice(1).forEach((piece, i) => {
      expect(piece.from).toBe(pieces[i]!.to);
      expect(piece.start).toBeCloseTo(pieces[i]!.end, 9);
    });
    for (const piece of pieces) {
      for (const u of [0.1, 0.5, 0.9]) {
        const time = piece.from + u * (piece.to - piece.from);
        const expected = piece.start + u * (piece.end - piece.start);
        expect(at(simple, { time, events }).value("n", "opacity")).toBeCloseTo(expected, 9);
      }
    }
  });

  test("a moving target gives an inexact curve that still tracks the value", () => {
    const moving = wrap(
      base({
        bindings: {
          n: {
            opacity: {
              kind: "match",
              input: "c",
              cases: { a: lit(0), b: { kind: "keys", clock: "time", keys: [{ at: 0, value: 0, ease: linear }, { at: 2, value: 2, ease: linear }] } },
            },
          },
        },
        inputs: { c: choice(["a", "b"], 1) },
      }),
    );
    const found = curve(moving, "n", "opacity", { events: [choose("c", "b", 0.5)] });
    expect(found.exact).toBe(false);
    expect(found.pieces.length).toBeGreaterThanOrEqual(16);
    for (const piece of found.pieces) {
      expect(piece.start).toBeCloseTo(at(moving, { time: piece.from, events: [choose("c", "b", 0.5)] }).value("n", "opacity"), 9);
      expect(piece.end).toBeCloseTo(at(moving, { time: piece.to, events: [choose("c", "b", 0.5)] }).value("n", "opacity"), 9);
    }
  });

  test("cubic keys are inexact", () => {
    const eased = wrap(
      base({
        bindings: { n: { opacity: { kind: "keys", clock: "time", keys: [{ at: 0, value: 0, ease: { kind: "cubic", x1: 0.42, y1: 0, x2: 0.58, y2: 1 } }, { at: 1, value: 1, ease: linear }] } } },
      }),
    );
    expect(curve(eased, "n", "opacity").exact).toBe(false);
  });
});

describe("discrete properties", () => {
  const shown = wrap(
    base({
      bindings: { n: { visible: { kind: "match", input: "d", cases: { off: lit(false), on: lit(true) } } } },
      inputs: { d: choice(["off", "on"], 0) },
    }),
  );
  const events = [choose("d", "on", 0.7)];

  test("visible switches at the event time", () => {
    expect(at(shown, { time: 0.69, events }).value("n", "visible")).toBe(false);
    expect(at(shown, { time: 0.7, events }).value("n", "visible")).toBe(true);
    expect(at(shown, { time: 0.7, events }).visible("n")).toBe(true);
    expect(at(shown, { time: 0.69, events }).visible("n")).toBe(false);
  });

  test("curve gives constant pieces split at the change", () => {
    const found = curve(shown, "n", "visible", { events });
    expect(found.pieces).toEqual([
      { from: 0, to: 0.7, start: false, end: false },
      { from: 0.7, to: 2, start: true, end: true },
    ]);
  });

  test("with a transition the switch happens as soon as progress is positive", () => {
    const slow = wrap({ ...shown.ir, inputs: { d: choice(["off", "on"], 1) } });
    expect(at(slow, { time: 0.7, events }).value("n", "visible")).toBe(false);
    expect(at(slow, { time: 0.7001, events }).value("n", "visible")).toBe(true);
  });
});

describe("errors", () => {
  test("unknown input", () => {
    expect(() => at(simple, { time: 1, events: [choose("nope", "a", 0)] })).toThrow();
    expect(() => at(simple, 0).input("nope")).toThrow();
  });

  test("wrong event kinds", () => {
    const mixed = wrap(base({ inputs: { c: choice(["a", "b"], 0), r: { kind: "range", min: 0, max: 1, initial: 0 } } }));
    expect(() => at(mixed, { events: [{ kind: "set", at: 0, input: "c", value: 1 }] })).toThrow();
    expect(() => at(mixed, { events: [{ kind: "choose", at: 0, input: "r", value: "a" }] })).toThrow();
  });

  test("choose with a value outside the choice", () => {
    expect(() => at(simple, { time: 1, events: [choose("c", "zzz", 0)] })).toThrow();
  });
});
