import { describe, expect, test } from "bun:test";
import type { Binding, Event, SceneIR } from "motionir";
import { at, track } from "motionir/query";

const lit = <T>(value: T): Binding<T> => ({ kind: "const", value });
const linear = { kind: "linear" } as const;

const base = (over: Partial<SceneIR>): SceneIR => ({
  size: [100, 100],
  duration: 2,
  root: "root",
  layers: { root: { kind: "group", children: ["n"] }, n: { kind: "rect" } },
  bindings: {},
  clocks: {},
  params: {},
  ...over,
});

const choice = (
  values: ReadonlyArray<string>,
  transition: number,
  initial = values[0]!,
) => ({ kind: "choice", values, initial, transition, ease: linear }) as const;

const simple = base({
  bindings: {
    n: {
      opacity: { kind: "match", param: "c", cases: { a: lit(0), b: lit(1) } },
    },
  },
  params: { c: choice(["a", "b"], 1) },
});

const value = (
  ir: SceneIR,
  time: number,
  events: ReadonlyArray<Event> = [],
  params: Record<string, string | number> = {},
) => at(ir, { time, events, params }).value("n", "opacity");

const choose = (param: string, value: string, time: number): Event => ({
  kind: "choose",
  at: time,
  param,
  value,
});

describe("settled values", () => {
  test("initial and trace params", () => {
    expect(value(simple, 0)).toBe(0);
    expect(value(simple, 1.5)).toBe(0);
    expect(value(simple, 0, [], { c: "b" })).toBe(1);
    expect(at(simple, { params: { c: "b" } }).param("c")).toBe("b");
  });

  test("a choose event ramps linearly over the transition", () => {
    const events = [choose("c", "b", 0)];
    expect(value(simple, 0, events)).toBe(0);
    expect(value(simple, 0.5, events)).toBeCloseTo(0.5, 12);
    expect(value(simple, 1, events)).toBeCloseTo(1, 12);
    expect(value(simple, 1.7, events)).toBe(1);
    expect(at(simple, { time: 0.5, events }).param("c")).toBe("b");
  });

  test("events after the time are not applied", () => {
    const events = [choose("c", "b", 1)];
    expect(value(simple, 0.9, events)).toBe(0);
    expect(at(simple, { time: 0.9, events }).param("c")).toBe("a");
  });

  test("trace params settle without a transition and seed the first ramp", () => {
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
  const moving = base({
    bindings: {
      n: {
        opacity: {
          kind: "match",
          param: "c",
          cases: {
            a: lit(0),
            b: {
              kind: "keyframes",
              clock: "time",
              keyframes: [
                { at: 0, value: 0, ease: linear },
                { at: 2, value: 2, ease: linear },
              ],
            },
          },
        },
      },
    },
    params: { c: choice(["a", "b"], 1) },
  });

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
  const nested = base({
    duration: 4,
    bindings: {
      n: {
        opacity: {
          kind: "match",
          param: "outer",
          cases: {
            a: lit(0),
            b: {
              kind: "match",
              param: "inner",
              cases: { x: lit(10), y: lit(20) },
            },
          },
        },
      },
    },
    params: { outer: choice(["a", "b"], 1), inner: choice(["x", "y"], 2) },
  });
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
  const ranged = base({
    bindings: {
      n: {
        opacity: {
          kind: "keyframes",
          clock: "r",
          keyframes: [
            { at: 0, value: 0, ease: linear },
            { at: 10, value: 1, ease: linear },
          ],
        },
      },
    },
    params: { r: { kind: "range", min: 0, max: 10, initial: 2 } },
  });
  const set = (time: number, v: number): Event => ({
    kind: "set",
    at: time,
    param: "r",
    value: v,
  });

  test("set events switch instantly", () => {
    const events = [set(0.5, 5)];
    expect(value(ranged, 0.4, events)).toBeCloseTo(0.2, 12);
    expect(value(ranged, 0.5, events)).toBeCloseTo(0.5, 12);
    expect(at(ranged, { time: 1, events }).param("r")).toBe(5);
  });

  test("trace params seed the range, and values outside it break the timeline's precondition", () => {
    expect(value(ranged, 0, [], { r: 4 })).toBeCloseTo(0.4, 12);
    expect(() => at(ranged, { time: 1, events: [set(0.5, 20)] })).toThrow(
      "events.0: 20 is not a number within [0, 10] for r",
    );
  });

  test("the last set at or before the time wins", () => {
    const events = [set(0.8, 9), set(0.2, 3)];
    expect(value(ranged, 0.5, events)).toBeCloseTo(0.3, 12);
    expect(value(ranged, 1, events)).toBeCloseTo(0.9, 12);
  });

  test("track over a range clock splits at set events", () => {
    const found = track(ranged, "r", { events: [set(0.5, 5)], until: 1 });
    expect(found.exact).toBe(true);
    expect(found.segments.map((s) => [s.from, s.to, s.start, s.end])).toEqual([
      [0, 0.5, 2, 2],
      [0.5, 1, 5, 5],
    ]);
  });
});

describe("track over transitions", () => {
  const events = [choose("c", "b", 0), choose("c", "a", 0.5)];

  test("segments are continuous, exact, and agree with at()", () => {
    const found = track(simple, "n", "opacity", { events });
    expect(found.exact).toBe(true);
    const { segments } = found;
    expect(segments[0]!.from).toBe(0);
    expect(segments.at(-1)!.to).toBe(2);
    segments.slice(1).forEach((segment, i) => {
      expect(segment.from).toBe(segments[i]!.to);
      expect(segment.start).toBeCloseTo(segments[i]!.end, 9);
    });
    for (const segment of segments) {
      for (const u of [0.1, 0.5, 0.9]) {
        const time = segment.from + u * (segment.to - segment.from);
        const expected = segment.start + u * (segment.end - segment.start);
        expect(at(simple, { time, events }).value("n", "opacity")).toBeCloseTo(
          expected,
          9,
        );
        expect(found.at(time)).toBeCloseTo(expected, 9);
      }
    }
  });

  test("a moving target gives an inexact blend segment whose at() stays exact", () => {
    const moving = base({
      bindings: {
        n: {
          opacity: {
            kind: "match",
            param: "c",
            cases: {
              a: lit(0),
              b: {
                kind: "keyframes",
                clock: "time",
                keyframes: [
                  { at: 0, value: 0, ease: linear },
                  { at: 2, value: 2, ease: linear },
                ],
              },
            },
          },
        },
      },
      params: { c: choice(["a", "b"], 1) },
    });
    const ev = [choose("c", "b", 0.5)];
    const found = track(moving, "n", "opacity", { events: ev });
    expect(found.exact).toBe(false);
    for (const segment of found.segments) {
      expect(segment.start).toBeCloseTo(
        at(moving, { time: segment.from, events: ev }).value("n", "opacity"),
        9,
      );
      expect(segment.end).toBeCloseTo(
        at(moving, { time: segment.to, events: ev }).value("n", "opacity"),
        9,
      );
    }
    expect(found.at(1)).toBeCloseTo(
      at(moving, { time: 1, events: ev }).value("n", "opacity"),
      9,
    );
  });

  test("cubic keyframes preserve exact ease metadata", () => {
    const cubicEase = {
      kind: "cubic",
      x1: 0.42,
      y1: 0,
      x2: 0.58,
      y2: 1,
    } as const;
    const eased = base({
      bindings: {
        n: {
          opacity: {
            kind: "keyframes",
            clock: "time",
            keyframes: [
              { at: 0, value: 0, ease: cubicEase },
              { at: 1, value: 1, ease: linear },
            ],
          },
        },
      },
    });
    const found = track(eased, "n", "opacity");
    expect(found.exact).toBe(true);
    expect(found.segments[0]).toEqual({
      from: 0,
      to: 1,
      start: 0,
      end: 1,
      ease: cubicEase,
      exact: true,
    });
    expect(found.at(0.5)).toBeCloseTo(0.5, 6);
  });
});

describe("discrete properties", () => {
  const shown = base({
    bindings: {
      n: {
        visible: {
          kind: "match",
          param: "d",
          cases: { off: lit(false), on: lit(true) },
        },
      },
    },
    params: { d: choice(["off", "on"], 0) },
  });
  const events = [choose("d", "on", 0.7)];

  test("visible switches at the event time", () => {
    expect(at(shown, { time: 0.69, events }).value("n", "visible")).toBe(false);
    expect(at(shown, { time: 0.7, events }).value("n", "visible")).toBe(true);
    expect(at(shown, { time: 0.7, events }).visible("n")).toBe(true);
    expect(at(shown, { time: 0.69, events }).visible("n")).toBe(false);
  });

  test("track gives constant segments split at the change", () => {
    const found = track(shown, "n", "visible", { events });
    expect(found.exact).toBe(true);
    expect(found.segments.map((s) => [s.from, s.to, s.start, s.end])).toEqual([
      [0, 0.7, false, false],
      [0.7, 2, true, true],
    ]);
  });

  test("with a transition the switch happens as soon as progress is positive", () => {
    const slow: SceneIR = { ...shown, params: { d: choice(["off", "on"], 1) } };
    expect(at(slow, { time: 0.7, events }).value("n", "visible")).toBe(false);
    expect(at(slow, { time: 0.7001, events }).value("n", "visible")).toBe(true);
  });
});

describe("errors", () => {
  test("unknown param", () => {
    expect(() =>
      at(simple, { time: 1, events: [choose("nope", "a", 0)] }),
    ).toThrow();
    expect(() => at(simple, 0).param("nope")).toThrow();
  });

  test("wrong event kinds", () => {
    const mixed = base({
      params: {
        c: choice(["a", "b"], 0),
        r: { kind: "range", min: 0, max: 1, initial: 0 },
      },
    });
    expect(() =>
      at(mixed, { events: [{ kind: "set", at: 0, param: "c", value: 1 }] }),
    ).toThrow();
    expect(() =>
      at(mixed, {
        events: [{ kind: "choose", at: 0, param: "r", value: "a" }],
      }),
    ).toThrow();
  });

  test("choose with a value outside the choice", () => {
    expect(() =>
      at(simple, { time: 1, events: [choose("c", "zzz", 0)] }),
    ).toThrow();
  });
});
