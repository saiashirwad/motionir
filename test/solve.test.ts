import { describe, expect, test } from "bun:test";
import {
  easing,
  keyframes,
  scene,
  time,
  type Scene,
  type Trace,
} from "motionir";
import type { Check } from "motionir/prove";
import { checkout, checkoutChecks } from "../examples/checkout.ts";
import { deploy, deployChecks } from "../examples/deploy.ts";
import { launch, launchChecks } from "../examples/launch.ts";
import { arbitrary, nodeExpr, random } from "./support/arbitrary.ts";
import {
  expr as E,
  holdsAt,
  legibleAt,
  motionOf,
  scenarios,
  solve,
  traceView,
  verdictAt,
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

const still: Omit<Trace, "time"> = { params: {}, events: [] };

const timelineOf = (
  target: Scene,
  base: Omit<Trace, "time"> = still,
): Timeline => motionOf(target.ir).timeline(base);

describe("interval solver", () => {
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
    const solved = solve(traceView(timeline), holds, 0, 1);
    expect(solved.complete).toBe(true);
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
    const solved = solve(traceView(timeline), holds, 0.5, 1.5);
    expect(solved.complete).toBe(true);
    expect(solved.fails).toEqual([{ from: 1, to: 1 }]);
    expect(holdsAt(timeline.frame(1), holds)).toBe(false);
    expect(holdsAt(timeline.frame(1 - 1e-9), holds)).toBe(true);
    expect(holdsAt(timeline.frame(1 + 1e-9), holds)).toBe(true);
  });

  test("siblings touching inside an eased, scaling group pass within a small budget", () => {
    const touching = scene({ size: [400, 400], duration: 2 }, (s) => {
      s.group(
        "g",
        {
          offset: keyframes(
            time,
            [0, [100, 100], easing.inOut],
            [2, [300, 250]],
          ),
          scale: keyframes(time, [0, [0.5, 0.5], easing.out], [2, [2.5, 1.5]]),
        },
        (g) => {
          g.rect("a", { size: [20, 10], offset: [-10, 0] });
          g.rect("b", { size: [20, 10], offset: [10, 0] });
        },
      );
    });
    const solved = solve(
      traceView(timelineOf(touching)),
      apart("g/a", "g/b"),
      0,
      2,
      { budget: 200 },
    );
    expect(solved.fails).toEqual([]);
    expect(solved.complete).toBe(true);
  });

  test("a frame and its contents touching inside a rotating, eased group pass within a small budget", () => {
    const turning = scene({ size: [400, 400], duration: 2 }, (s) => {
      s.group(
        "g",
        {
          offset: keyframes(
            time,
            [0, [100, 100], easing.inOut],
            [2, [300, 250]],
          ),
          rotate: keyframes(time, [0, 0, easing.inOut], [2, 90]),
        },
        (g) => {
          g.rect("frame", { size: [40, 20] });
          g.rect("inner", { size: [40, 20] });
        },
      );
    });
    const [inner, frame] = ["g/inner", "g/frame"];
    const inside = E.and(
      E.ge(E.left(inner), E.left(frame)),
      E.le(E.right(inner), E.right(frame)),
      E.ge(E.top(inner), E.top(frame)),
      E.le(E.bottom(inner), E.bottom(frame)),
    );
    const solved = solve(traceView(timelineOf(turning)), inside, 0, 2, {
      budget: 200,
    });
    expect(solved.fails).toEqual([]);
    expect(solved.complete).toBe(true);
  });
});

describe("solver soundness on random scenes", () => {
  test("every failing interval replays and nothing outside it fails by more than slack", () => {
    const problems: string[] = [];
    let failing = 0;
    let incomplete = 0;
    let unknown = 0;
    let runs = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const { ir, bases } = arbitrary(seed);
      for (const [b, base] of bases.slice(0, 2).entries()) {
        const timeline = motionOf(ir).timeline(base);
        const until = Math.min(timeline.until, 3);
        for (let n = 0; n < 2; n++) {
          const stream = seed * 1009 + b * 31 + n;
          const holds = nodeExpr(random(stream), ir, 1e-6);
          const loose = nodeExpr(random(stream), ir, 2e-6);
          const solved = solve(traceView(timeline), holds, 0, until, {
            budget: 4000,
          });
          runs++;
          if (!solved.complete) incomplete++;
          if (solved.cells < 4000 && solved.unknown.length > 0) unknown++;
          if (solved.fails.length > 0) failing++;
          const r = random(stream * 7);
          for (const span of solved.fails) {
            const times =
              span.from === span.to
                ? [span.from]
                : Array.from(
                    { length: 6 },
                    () =>
                      span.from +
                      (span.to - span.from) * r.between(0.001, 0.999),
                  );
            for (const t of times)
              if (holdsAt(timeline.frame(t), holds))
                problems.push(
                  `seed ${seed}/${b}/${n}: fail interval ${JSON.stringify(span)} holds at ${t}`,
                );
          }
          const excluded = [
            ...solved.fails.map((span) => ({
              from: span.from - solved.precision,
              to: span.to + solved.precision,
            })),
            ...solved.unknown,
          ];
          const count = Math.ceil(until * 4000);
          for (let i = 0; i <= count; i++) {
            const t = Math.min(until, (until * i) / count);
            if (excluded.some((span) => t >= span.from && t <= span.to))
              continue;
            if (!verdictAt(timeline.frame(t), loose).wt)
              problems.push(
                `seed ${seed}/${b}/${n}: violated at ${t} outside ${JSON.stringify(solved.fails)}`,
              );
          }
        }
      }
    }
    expect(problems.slice(0, 8)).toEqual([]);
    expect(failing).toBeGreaterThan(runs / 10);
    expect(incomplete).toBeLessThan(runs / 25);
    expect(unknown).toBeLessThan(runs / 25);
  }, 120000);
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
    ["checkout", checkout, checkoutChecks],
    ["launch", launch, launchChecks],
    ["deploy", deploy, deployChecks],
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
      checkout.ir,
      apart("phone/pay/spinner", "phone/pay/label"),
    );
    const pairs = found.pairs.map(([node, property]) => `${node}.${property}`);
    expect(pairs).toContain("phone/pay/spinner.rotate");
    expect(pairs).toContain("phone/pay/label.content");
    expect(pairs).toContain("phone/pay.visible");
    expect(pairs).toContain("phone.opacity");
    expect(pairs).not.toContain("phone/pay/bg.size");
    expect(found.params).toEqual(["screen"]);
    const delayed = E.footprint(
      checkout.ir,
      E.ge(E.delay(0.5, E.prop("phone/pay/spinner", "rotate")), 0),
    );
    expect(delayed.props).toEqual([
      { layer: "phone/pay/spinner", property: "rotate", shift: 0.5 },
    ]);
    expect(E.reads(checkout.ir, E.is("theme", "dark")).params).toEqual([
      "theme",
    ]);
  });
});

describe("speed", () => {
  test("one apart obligation on checkout solves in under a millisecond warm", () => {
    const timeline = timelineOf(checkout);
    const holds = apart("phone/pay/spinner", "phone/pay/label");
    const until = timeline.until;
    solve(traceView(timeline), holds, 0, until);
    const runs = 50;
    const start = performance.now();
    for (let i = 0; i < runs; i++) solve(traceView(timeline), holds, 0, until);
    const each = (performance.now() - start) / runs;
    console.log(`apart(spinner, label) on checkout: ${each.toFixed(3)} ms`);
    expect(each).toBeLessThan(1);
  });
});
