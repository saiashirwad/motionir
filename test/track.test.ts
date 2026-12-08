import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import type { Property, PropertyMap } from "motionir";
import { at } from "motionir/query";
import { PaintSchema } from "@motionir/effect/schema";
import { arbitrary, random } from "./support/arbitrary.ts";
import { lin, motionOf } from "./support/internal.ts";
import {
  clockTime,
  horizon,
  referenceFrame,
  valueOf,
  type Env,
} from "./support/reference.ts";

const properties: ReadonlyArray<Property> = [
  "offset",
  "rotate",
  "scale",
  "opacity",
  "size",
  "fill",
  "radius",
  "strokeWidth",
  "strokeColor",
  "visible",
  "content",
];

const isPaint = Schema.is(PaintSchema);

const parts = (value: unknown): ReadonlyArray<number> =>
  typeof value === "number" ? [value] : (value as ReadonlyArray<number>);

const nearNum = (a: number, b: number, tolerance: number) =>
  Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a));

const close = (a: unknown, b: unknown, tolerance = 1e-9): boolean => {
  if (typeof a === "boolean" || typeof a === "string") return a === b;
  if (isPaint(a) && isPaint(b)) {
    if (a.kind !== b.kind) return false;
    if (a.kind === "solid" && b.kind === "solid")
      return close(a.color, b.color, tolerance);
    if (a.kind === "linear" && b.kind === "linear") {
      return (
        close(a.from, b.from, tolerance) &&
        close(a.to, b.to, tolerance) &&
        a.stops.length === b.stops.length &&
        a.stops.every(
          ([atA, cA], i) =>
            nearNum(atA, b.stops[i]![0], tolerance) &&
            close(cA, b.stops[i]![1], tolerance),
        )
      );
    }
    if (a.kind === "radial" && b.kind === "radial") {
      return (
        close(a.center, b.center, tolerance) &&
        nearNum(a.radius, b.radius, tolerance) &&
        a.stops.length === b.stops.length &&
        a.stops.every(
          ([atA, cA], i) =>
            nearNum(atA, b.stops[i]![0], tolerance) &&
            close(cA, b.stops[i]![1], tolerance),
        )
      );
    }
    if (a.kind === "conic" && b.kind === "conic") {
      return (
        close(a.center, b.center, tolerance) &&
        nearNum(a.angle, b.angle, tolerance) &&
        a.stops.length === b.stops.length &&
        a.stops.every(
          ([atA, cA], i) =>
            nearNum(atA, b.stops[i]![0], tolerance) &&
            close(cA, b.stops[i]![1], tolerance),
        )
      );
    }
    return false;
  }
  const [x, y] = [parts(a), parts(b)];
  return (
    x.length === y.length && x.every((v, i) => nearNum(v, y[i]!, tolerance))
  );
};

const seeds = Array.from({ length: 120 }, (_, i) => i + 1);

describe("tracks reproduce the reference evaluator", () => {
  test("Track.at matches valueOf at random times, knots and near knots", () => {
    const mismatches: string[] = [];
    for (const seed of seeds) {
      const { ir, bases } = arbitrary(seed);
      const r = random(seed * 7919);
      for (const base of bases) {
        const timeline = motionOf(ir).timeline(base);
        const until = timeline.until;
        const env: Env = { ir, trace: { ...base, time: until } };
        for (const id of Object.keys(ir.layers)) {
          for (const property of properties) {
            const track = timeline.track(id, property);
            const knots = Array.from(track.knots).filter(
              (k) => Number.isFinite(k) && k <= until,
            );
            const times = [
              0,
              until,
              ...Array.from({ length: 24 }, () => r.between(-0.5, until)),
              ...knots,
              ...knots.flatMap((k) => [k - 1e-7, k + 1e-7]),
            ];
            for (const t of times) {
              if (t > until) continue;
              const want = valueOf(env, id, property, t);
              const got = track.at(t);
              if (!close(got, want))
                mismatches.push(
                  `seed ${seed} ${id}.${property} t=${t}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`,
                );
            }
          }
        }
        for (const clock of Object.keys(ir.clocks)) {
          for (const t of [
            0,
            until,
            ...Array.from({ length: 10 }, () => r.between(-0.5, until)),
          ]) {
            const got = timeline.timing(clock).at(t);
            const want = clockTime(env, clock, t);
            if (!close(got, want))
              mismatches.push(
                `seed ${seed} clock ${clock} t=${t}: got ${got} want ${want}`,
              );
          }
        }
      }
    }
    expect(mismatches.slice(0, 10)).toEqual([]);
  });

  test("frames match the reference frame, including past the horizon", () => {
    const mismatches: string[] = [];
    for (const seed of seeds.slice(0, 60)) {
      const { ir, bases } = arbitrary(seed);
      const r = random(seed * 104729);
      const scene = { ir, refs: {}, sources: {}, checks: [] };
      for (const base of bases) {
        const end = horizon(ir, base.events);
        for (const time of [
          0,
          end,
          end + 1.3,
          ...Array.from({ length: 6 }, () => r.between(0, end + 0.5)),
        ]) {
          const mine = at(scene, { ...base, time });
          const theirs = referenceFrame(ir, { ...base, time });
          for (const id of Object.keys(ir.layers)) {
            const [a, b] = [mine.layer(id), theirs.layer(id)];
            const ok =
              close(a.world, b.world, 1e-8) &&
              a.visible === b.visible &&
              close(a.opacity, b.opacity) &&
              (a.bounds === undefined) === (b.bounds === undefined) &&
              (a.bounds === undefined ||
                (close(a.bounds.min, b.bounds!.min, 1e-8) &&
                  close(a.bounds.max, b.bounds!.max, 1e-8)));
            if (!ok) mismatches.push(`seed ${seed} ${id} t=${time}`);
          }
        }
      }
    }
    expect(mismatches.slice(0, 10)).toEqual([]);
  });

  test("a linear keyframe between gradient kinds switches at its own midpoint", () => {
    const stops = [
      [0, [1, 0, 0, 1]],
      [1, [0, 0, 1, 1]],
    ] as const;
    const ir = {
      size: [100, 100] as const,
      duration: 3,
      root: "root",
      layers: {
        root: { kind: "group", children: ["a"] } as const,
        a: { kind: "rect" } as const,
      },
      bindings: {
        a: {
          fill: {
            kind: "keyframes",
            clock: "time",
            keyframes: [
              {
                at: 0,
                value: { kind: "linear", from: [0, 0], to: [1, 1], stops },
                ease: { kind: "linear" },
              },
              {
                at: 4,
                value: {
                  kind: "radial",
                  center: [0.5, 0.5],
                  radius: 0.7,
                  stops,
                },
                ease: { kind: "linear" },
              },
            ],
          },
        },
      },
      clocks: {},
      params: {},
    } as const;
    const base = { params: {}, events: [] };
    const track = motionOf(ir as never)
      .timeline(base)
      .track("a", "fill");
    const env: Env = { ir: ir as never, trace: { ...base, time: 3 } };
    for (const t of [1, 1.9, 2.1, 2.9])
      expect(track.at(t)).toEqual(valueOf(env, "a", "fill", t));
    expect(track.at(1.9).kind).toBe("linear");
    expect(track.at(2.1).kind).toBe("radial");
  });

  test("a looped range value near an integer multiple of period matches clock modulo", () => {
    const ir = {
      size: [100, 100] as const,
      duration: 2,
      root: "root",
      layers: {
        root: { kind: "group", children: ["a"] } as const,
        a: { kind: "rect" } as const,
      },
      bindings: {
        a: {
          strokeWidth: {
            kind: "keyframes",
            clock: "loop",
            keyframes: [
              { at: 1, value: 3, ease: { kind: "linear" } },
              { at: 2, value: 9, ease: { kind: "linear" } },
            ],
          },
        },
      },
      clocks: {
        loop: { kind: "loop", parent: "r", period: 1.671 } as const,
      },
      params: {
        r: { kind: "range", min: 0, max: 6, initial: 5.013 } as const,
      },
    } as const;
    const base = { params: {}, events: [] };
    const track = motionOf(ir as never)
      .timeline(base)
      .track("a", "strokeWidth");
    const env: Env = { ir: ir as never, trace: { ...base, time: 2 } };
    for (const t of [0, 0.5, 1, 2])
      expect(track.at(t)).toBeCloseTo(
        valueOf(env, "a", "strokeWidth", t) as number,
        9,
      );
  });

  test("since trigger tracks do not share cached timings across different event histories", () => {
    const ir = {
      size: [100, 100] as const,
      duration: 2,
      root: "root",
      layers: {
        root: { kind: "group", children: ["a"] } as const,
        a: { kind: "rect" } as const,
      },
      bindings: {
        a: {
          opacity: {
            kind: "keyframes",
            clock: "pop",
            keyframes: [
              { at: 0, value: 1, ease: { kind: "linear" } },
              { at: 0.5, value: 0, ease: { kind: "linear" } },
            ],
          },
        },
      },
      clocks: {
        pop: {
          kind: "since",
          param: "s",
          edge: "enter",
          value: "on",
          duration: 0.5,
        } as const,
      },
      params: {
        s: {
          kind: "choice",
          values: ["off", "on"],
          initial: "off",
          transition: 0,
          ease: { kind: "linear" },
        } as const,
      },
    } as const;
    const motion = motionOf(ir as never);
    const quiet = motion.timeline({ params: {}, events: [] });
    const fired = motion.timeline({
      params: {},
      events: [{ kind: "choose", at: 1, param: "s", value: "on" }],
    });
    const refired = motion.timeline({
      params: {},
      events: [
        { kind: "choose", at: 0.5, param: "s", value: "on" },
        { kind: "choose", at: 0.6, param: "s", value: "on" },
        { kind: "choose", at: 0.7, param: "s", value: "off" },
        { kind: "choose", at: 0.8, param: "s", value: "on" },
      ],
    });
    expect(quiet.track("a", "opacity").at(1.25)).toBe(0);
    expect(fired.track("a", "opacity").at(1.25)).toBeCloseTo(0.5, 9);
    expect(refired.track("a", "opacity").at(0.65)).toBeCloseTo(0.7, 9);
    expect(refired.track("a", "opacity").at(0.85)).toBeCloseTo(0.9, 9);
  });
});

describe("track enclosures", () => {
  test("over(cell) encloses dense samples of the track", () => {
    const misses: string[] = [];
    for (const seed of seeds.slice(0, 80)) {
      const { ir, bases } = arbitrary(seed);
      const r = random(seed * 31337);
      for (const base of bases.slice(0, 2)) {
        const timeline = motionOf(ir).timeline(base);
        const until = Math.max(timeline.until, 0.5);
        for (const id of Object.keys(ir.layers)) {
          for (const property of properties) {
            if (property === "visible" || property === "content") continue;
            const track = timeline.track(id, property);
            for (let n = 0; n < 3; n++) {
              const from = r.between(0, until);
              const to = r.chance(0.5)
                ? Math.min(until, from + r.between(0, 0.05))
                : r.between(from, until);
              if (!(to > from)) continue;
              const cell = lin.cell(from, to);
              const enclosure = track.over(cell) as
                | lin.Lin
                | ReadonlyArray<lin.Lin>;
              const forms = Array.isArray(enclosure)
                ? enclosure
                : [enclosure as lin.Lin];
              const ranges = forms.map((form) => lin.range(cell, form));
              for (let s = 1; s < 200; s++) {
                const t = from + ((to - from) * s) / 200;
                const sample = track.at(t) as PropertyMap[typeof property];
                const vectors = isPaint(sample)
                  ? sample.kind === "solid"
                    ? [sample.color]
                    : sample.stops.map(([, c]) => c)
                  : [parts(sample)];
                for (const v of vectors) {
                  v.forEach((x, i) => {
                    const [lo, hi] = ranges[i]!;
                    const slack = 1e-9 * Math.max(1, Math.abs(x));
                    if (!(x >= lo - slack && x <= hi + slack))
                      misses.push(
                        `seed ${seed} ${id}.${property}[${i}] t=${t} value ${x} outside [${lo}, ${hi}]`,
                      );
                  });
                }
              }
            }
          }
        }
      }
    }
    expect(misses.slice(0, 10)).toEqual([]);
  });

  test("eased siblings share symbols, so their difference is tight", () => {
    const ir = {
      size: [100, 100] as const,
      duration: 2,
      root: "root",
      layers: {
        root: { kind: "group", children: ["a", "b"] } as const,
        a: { kind: "rect" } as const,
        b: { kind: "rect" } as const,
      },
      bindings: {
        root: {
          offset: {
            kind: "keyframes",
            clock: "time",
            keyframes: [
              {
                at: 0,
                value: [0, 0],
                ease: { kind: "cubic", x1: 0.34, y1: 1.56, x2: 0.64, y2: 1 },
              },
              { at: 2, value: [200, 50], ease: { kind: "linear" } },
            ],
          },
        },
        a: {
          offset: {
            kind: "keyframes",
            clock: "time",
            keyframes: [
              {
                at: 0,
                value: [0, 0],
                ease: { kind: "cubic", x1: 0.34, y1: 1.56, x2: 0.64, y2: 1 },
              },
              { at: 2, value: [200, 50], ease: { kind: "linear" } },
            ],
          },
        },
        b: {
          offset: {
            kind: "keyframes",
            clock: "time",
            keyframes: [
              {
                at: 0,
                value: [10, 0],
                ease: { kind: "cubic", x1: 0.34, y1: 1.56, x2: 0.64, y2: 1 },
              },
              { at: 2, value: [210, 50], ease: { kind: "linear" } },
            ],
          },
        },
      },
      clocks: {},
      params: {},
    } as const;
    const timeline = motionOf(ir as never).timeline({ params: {}, events: [] });
    const cell = lin.cell(0.2, 1.4);
    const [ax] = timeline.track("a", "offset").over(cell);
    const [bx] = timeline.track("b", "offset").over(cell);
    const [lo, hi] = lin.range(cell, lin.sub(bx, ax));
    expect(lo).toBeCloseTo(10, 9);
    expect(hi).toBeCloseTo(10, 9);
    const [alone] = lin.range(cell, ax);
    expect(lin.range(cell, ax)[1] - alone).toBeGreaterThan(50);
  });
});
