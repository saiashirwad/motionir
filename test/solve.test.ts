import { describe, expect, test } from "bun:test";
import { keyframes, scene, time, type Scene, type Trace } from "motionir";
import type { Check } from "motionir/prove";
import { architecture } from "./fixtures/architecture.ts";
import { protocol } from "./fixtures/protocol.ts";
import { telemetry } from "./fixtures/telemetry.ts";
import {
  expr as E,
  failingIntervals,
  holdsAt,
  legibleAt,
  motionOf,
  numAt,
  scenarios,
  type Timeline,
} from "./support/internal.ts";

type Bool = E.Bool;
type Num = E.Num;

const overlap = (a: string, b: string, axis: "x" | "y"): Num =>
  axis === "x"
    ? E.sub(E.min(E.right(a), E.right(b)), E.max(E.left(a), E.left(b)))
    : E.sub(E.min(E.bottom(a), E.bottom(b)), E.max(E.top(a), E.top(b)));

const apart = (a: string, b: string, slack = 1e-6): Bool =>
  E.not(
    E.and(
      E.shown(a),
      E.shown(b),
      E.ge(overlap(a, b, "x"), slack, slack),
      E.ge(overlap(a, b, "y"), slack, slack),
    ),
  );

const still: Omit<Trace, "time"> = { params: {} };

const timelineOf = (
  target: Scene,
  base: Omit<Trace, "time"> = still,
): Timeline => motionOf(target.ir).timeline(base);

describe("failingIntervals", () => {
  test("finds a 1 ms overlap between two fast rects and its witness replays", () => {
    const fast = scene({ size: [400, 200], duration: 1 }, (s) => {
      s.rect("a", { size: [10, 10], offset: [0, 0] });
      s.rect("b", {
        size: [10, 10],
        offset: keyframes(time, [0, [-10000, 0]], [1, [10000, 0]]),
      });
    });
    const timeline = timelineOf(fast);
    const holds = apart("a", "b");
    const solved = failingIntervals(timeline, holds, 0, 1);
    expect(solved.fails.length).toBe(1);
    const [found] = solved.fails;
    expect(Math.abs(found!.from - 0.4995)).toBeLessThan(1e-6);
    expect(Math.abs(found!.to - 0.5005)).toBeLessThan(1e-6);
    expect(holdsAt(timeline.frame((found!.from + found!.to) / 2), holds)).toBe(
      false,
    );
  });

  test("finds an overlap that exists only at a single knot instant", () => {
    const blink = scene({ size: [400, 200], duration: 2 }, (s) => {
      const beat = s.loop("beat", { period: 1 });
      s.rect("a", {
        size: [40, 40],
        offset: [100, 100],
        visible: keyframes(beat, [0, true], [1, false]),
      });
      s.rect("b", { size: [40, 40], offset: [110, 100] });
    });
    const timeline = timelineOf(blink);
    const holds = apart("a", "b");
    const solved = failingIntervals(timeline, holds, 0.5, 1.5);
    expect(solved.fails).toEqual([{ from: 1, to: 1 }]);
    expect(holdsAt(timeline.frame(1), holds)).toBe(false);
    expect(holdsAt(timeline.frame(1 - 1e-9), holds)).toBe(true);
    expect(holdsAt(timeline.frame(1 + 1e-9), holds)).toBe(true);
  });

  test("ge tolerance widens the bound by its slack", () => {
    const target = scene({ size: [100, 100], duration: 1 }, (s) => {
      s.rect("a", { size: [10, 10], offset: [0, 0] });
    });
    const timeline = timelineOf(target);
    const frame = timeline.frame(0);
    expect(holdsAt(frame, E.ge(E.left("a"), -4))).toBe(false);
    expect(holdsAt(frame, E.ge(E.left("a"), -4, 2))).toBe(true);
    expect(holdsAt(frame, E.le(E.left("a"), -6, 2))).toBe(true);
    expect(
      failingIntervals(timeline, E.ge(E.left("a"), -4, 2), 0, 1).fails,
    ).toEqual([]);
  });

  test("NaN comparisons are false at a point and fail under any negation", () => {
    const empty = scene({ size: [100, 100], duration: 1 }, (s) => {
      s.group("g", (g) => {
        g.rect("r", { size: [10, 10], visible: false });
      });
      s.rect("x", {
        size: [10, 10],
        offset: keyframes(time, [0, [0, 0]], [1, [50, 0]]),
      });
    });
    const timeline = timelineOf(empty);
    const nan = E.sub(E.left("g"), E.left("g"));
    expect(Number.isNaN(numAt(timeline.frame(0.5), nan))).toBe(true);
    for (const holds of [
      E.ge(nan, 0),
      E.lt(nan, 0),
      E.gt(nan, 0),
      E.not(E.ge(nan, 0)),
      E.not(E.lt(nan, 0)),
    ]) {
      expect(holdsAt(timeline.frame(0.5), holds)).toBe(false);
      expect(
        failingIntervals(timeline, holds, 0, 1).fails.length,
      ).toBeGreaterThan(0);
    }
  });
});

const legibleTargets = (checks: ReadonlyArray<Check>) =>
  checks.flatMap((item) =>
    item.holds.kind === "legible"
      ? (item.holds.layers ?? []).map((text) => ({
          text,
          background:
            item.holds.kind === "legible" ? item.holds.background : undefined,
        }))
      : [],
  );

describe("contrast atom", () => {
  test.each([
    ["telemetry", telemetry, telemetry.checks],
    ["architecture", architecture, architecture.checks],
    ["protocol", protocol, protocol.checks],
  ] as const)(
    "agrees with legible on %s",
    (_, target, checks) => {
      const { ir } = target;
      const targets = legibleTargets(checks);
      const mismatches: string[] = [];
      let failures = 0;
      let checked = 0;
      const deps = new Set(Object.keys(ir.params));
      const pairs = [
        ...targets,
        ...targets
          .slice(0, 3)
          .map(({ text }) => ({ text, background: undefined })),
      ];
      for (const scenario of scenarios(ir, deps).slice(0, 10)) {
        const timeline: Timeline = motionOf(ir).timeline(scenario);
        const until = timeline.until;
        for (const min of [1.5, 4.5, 7]) {
          for (const { text, background } of pairs) {
            const holds = E.implies(
              E.shown(text),
              E.contrast(
                text,
                background === undefined ? { min } : { background, min },
              ),
            );
            for (let i = 0; i <= 60; i++) {
              const t = (until * i) / 60;
              const frame = timeline.frame(t);
              const want = legibleAt(frame, text, background, min);
              const got = holdsAt(frame, holds);
              checked++;
              if (!want) failures++;
              if (want !== got)
                mismatches.push(
                  `${text} on ${background} min ${min} at ${t} in ${JSON.stringify(scenario)}: legible ${want}, contrast ${got}`,
                );
            }
          }
        }
      }
      expect(mismatches.slice(0, 5)).toEqual([]);
      expect(failures).toBeGreaterThan(0);
      expect(failures).toBeLessThan(checked);
    },
    60000,
  );
});

describe("reads", () => {
  test("folds the properties and inputs an expression depends on", () => {
    const found = E.reads(
      telemetry.ir,
      apart("cluster/spinner", "cluster/header"),
    );
    const pairs = found.pairs.map(([node, property]) => `${node}.${property}`);
    expect(pairs).toContain("cluster/spinner.rotate");
    expect(pairs).toContain("cluster/header.content");
    expect(pairs).toContain("cluster/spinner.visible");
    expect(pairs).toContain("cluster.opacity");
    expect(pairs).not.toContain("cluster/panel.size");
    expect(found.params).toEqual(["view"]);
    const delayed = E.footprint(
      telemetry.ir,
      E.ge(E.delay(0.5, E.prop("cluster/spinner", "rotate")), 0),
    );
    expect(delayed.props).toEqual([
      { layer: "cluster/spinner", property: "rotate", shift: 0.5 },
    ]);
    expect(E.reads(telemetry.ir, E.is("theme", "dark")).params).toEqual([
      "theme",
    ]);
  });
});

describe("speed", () => {
  test("one apart obligation on telemetry solves in under a millisecond warm", () => {
    const timeline = timelineOf(telemetry);
    const holds = apart("cluster/spinner", "cluster/header");
    const until = timeline.until;
    failingIntervals(timeline, holds, 0, until);
    const runs = Array.from({ length: 50 }, () => {
      const start = performance.now();
      failingIntervals(timeline, holds, 0, until);
      return performance.now() - start;
    });
    const fastest = Math.min(...runs);
    console.log(
      `apart(spinner, header) on telemetry: ${fastest.toFixed(3)} ms`,
    );
    expect(fastest).toBeLessThan(1);
  });
});
