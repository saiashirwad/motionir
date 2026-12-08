import { describe, expect, test } from "bun:test";
import { easing, hex, keyframes, scene, time, type Scene } from "motionir";
import {
  apart,
  inside,
  left,
  legible,
  not,
  onStage,
  within,
} from "motionir/expr";
import { check, prove, type Check } from "motionir/prove";
import { at } from "motionir/query";
import { checkout, checkoutChecks } from "../examples/checkout.ts";
import { deploy, deployChecks } from "../examples/deploy.ts";
import { launch, launchChecks } from "../examples/launch.ts";
import {
  holdsAt,
  lower,
  motionOf,
  solve,
  traceView,
  verdictAt,
} from "./support/internal.ts";

const fast = scene({ size: [400, 200], duration: 1 }, (s) => {
  s.rect("a", { size: [10, 10], offset: [0, 0] });
  s.rect("b", {
    size: [10, 10],
    offset: keyframes(time, [0, [-10000, 0]], [1, [10000, 0]]),
  });
});

const blink = scene({ size: [400, 200], duration: 2 }, (s) => {
  const beat = s.loop("beat", { period: 1 });
  s.rect("a", {
    size: [40, 40],
    offset: [100, 100],
    visible: keyframes(beat, [0, true], [1, false]),
  });
  s.rect("b", { size: [40, 40], offset: [110, 100] });
});

const fading = scene({ size: [200, 200], duration: 2 }, (s) => {
  s.rect("frame", { size: [100, 100], offset: [100, 100] });
  s.group("g", { offset: [100, 100] }, (g) => {
    g.rect("only", {
      size: [20, 20],
      opacity: keyframes(time, [0, 1], [1, 0]),
    });
  });
  s.group(
    "rising",
    { offset: [100, 100], opacity: keyframes(time, [0, 0], [1, 1]) },
    (g) => {
      g.rect("only", { size: [20, 20] });
    },
  );
});

const touching = scene({ size: [400, 400], duration: 2 }, (s) => {
  s.group(
    "g",
    {
      offset: keyframes(time, [0, [100, 100], easing.inOut], [2, [300, 250]]),
      scale: keyframes(time, [0, [0.5, 0.5], easing.out], [2, [2.5, 1.5]]),
    },
    (g) => {
      g.rect("a", { size: [20, 10], offset: [-10, 0] });
      g.rect("b", { size: [20, 10], offset: [10, 0] });
    },
  );
});

const failure = (target: Scene, item: Check) => {
  const outcome = prove(target, [item]).outcomes.at(-1)!;
  if (outcome.status !== "fail")
    throw new Error(`expected a failure, got ${outcome.status}`);
  return outcome;
};

describe("prove is sound", () => {
  test("a 1 ms overlap between two fast rects is caught", () => {
    const found = failure(fast, check("apart", apart("a", "b")));
    const [during] = found.counterexample!.during;
    expect(Math.abs(during!.from - 0.4995)).toBeLessThan(1e-6);
    expect(Math.abs(during!.to - 0.5005)).toBeLessThan(1e-6);
    expect(at(fast, found.counterexample!.trace).overlaps("a", "b")).toBe(true);
  });

  test("an overlap that exists only at knot instants is caught", () => {
    const found = failure(blink, check("apart", apart("a", "b")));
    const { trace, during } = found.counterexample!;
    expect(during.every((span) => span.from === span.to)).toBe(true);
    expect(during.map((span) => span.from)).toContain(1);
    expect(at(blink, trace).overlaps("a", "b")).toBe(true);
  });

  test("a witness is never a passing knot at the edge of a failing interval", () => {
    const edge = scene({ size: [400, 200], duration: 2 }, (s) => {
      s.rect("a", { size: [100, 100], offset: [0, 100] });
      s.rect("b", {
        size: [100, 100],
        offset: keyframes(
          time,
          [0, [300, 100]],
          [1, [50, 100], easing.step],
          [1.001, [300, 100]],
        ),
      });
    });
    const found = failure(edge, check("apart", apart("a", "b")));
    const { trace, during } = found.counterexample!;
    expect(at(edge, { ...trace, time: 1.001 }).overlaps("a", "b")).toBe(false);
    expect(during.some((span) => span.to === 1.001)).toBe(true);
    expect(trace.time).toBeLessThan(1.001);
    expect(at(edge, trace).overlaps("a", "b")).toBe(true);
  });

  test("siblings touching inside an eased, scaling group pass within 200 cells", () => {
    const [obligation] = lower(touching.ir, apart("g/a", "g/b"));
    const timeline = motionOf(touching.ir).timeline({ params: {}, events: [] });
    const solved = solve(
      traceView(timeline),
      obligation!.holds,
      0,
      timeline.until,
      { budget: 200 },
    );
    expect(solved.fails).toEqual([]);
    expect(solved.complete).toBe(true);
    expect(
      prove(touching, [check("apart", apart("g/a", "g/b"))]).outcomes[0],
    ).toMatchObject({ status: "pass", scope: "all" });
  });

  test("a group whose only child fades out still decides", () => {
    const report = prove(fading, [
      check("inside", inside("g", "frame")),
      check("on stage", onStage("g")),
      check("apart", apart("g", "rising")),
      check("rising inside", inside("rising", "frame")),
    ]);
    expect(report.outcomes.map((outcome) => outcome.status)).toEqual([
      "pass",
      "pass",
      "fail",
      "pass",
    ]);
    expect(report.proved).toBe(true);
  });

  test("NaN comparisons are false at a point and never pass a cell, under any negation", () => {
    const empty = scene({ size: [100, 100], duration: 1 }, (s) => {
      s.group("g", (g) => {
        g.rect("r", { size: [10, 10], visible: false });
      });
      s.rect("x", {
        size: [10, 10],
        offset: keyframes(time, [0, [0, 0]], [1, [50, 0]]),
      });
    });
    const nan = left("g").sub(left("g"));
    const timeline = motionOf(empty.ir).timeline({ params: {}, events: [] });
    for (const holds of [
      nan.ge(0),
      nan.lt(0),
      nan.gt(0),
      not(nan.ge(0)),
      not(nan.lt(0)),
    ]) {
      expect(holdsAt(timeline.frame(0.5), holds)).toBe(false);
      expect(verdictAt(timeline.frame(0.5), holds).wt).toBe(false);
      const solved = solve(traceView(timeline), holds, 0, 1);
      expect(solved.fails.length + solved.unknown.length).toBeGreaterThan(0);
      expect(prove(empty, [check("nan", holds)]).outcomes[0]!.status).not.toBe(
        "pass",
      );
    }
  });
});

describe("counterexamples replay", () => {
  const fixtures: ReadonlyArray<readonly [Scene, ReadonlyArray<Check>]> = [
    [checkout, checkoutChecks],
    [launch, launchChecks],
    [deploy, deployChecks],
    [fast, [check("apart", apart("a", "b"))]],
    [
      blink,
      [
        check("apart", apart("a", "b")),
        check(
          "within",
          within("a", "offset", [
            [0, 0],
            [100, 100],
          ]),
        ),
      ],
    ],
    [fading, [check("apart", apart("g", "rising"))]],
    [
      scene({ size: [200, 100], duration: 1 }, (s) => {
        s.rect("bg", {
          size: [200, 100],
          offset: [100, 50],
          fill: hex("#000000"),
        });
        s.text("label", {
          content: "Hello",
          fontSize: 16,
          offset: [100, 50],
          fill: hex("#ffffff"),
          opacity: keyframes(time, [0, 0], [1, 1]),
        });
      }),
      [check("legible", legible())],
    ],
  ];

  test("every failing outcome replays through the point evaluator", () => {
    let replayed = 0;
    for (const [target, checks] of fixtures) {
      const report = prove(target, checks);
      for (const outcome of report.outcomes) {
        expect(outcome.status).not.toBe("unknown");
        if (outcome.status !== "fail") continue;
        const trace = outcome.counterexample!.trace;
        expect(at(target, trace).holds(outcome.check.holds)).toBe(false);
        replayed++;
      }
    }
    expect(replayed).toBe(6);
  });
});

describe("speed", () => {
  test("checkout proves in under 100 ms warm", () => {
    prove(checkout, checkoutChecks);
    const times = Array.from({ length: 5 }, () => {
      const started = performance.now();
      prove(checkout, checkoutChecks);
      return performance.now() - started;
    }).sort((a, b) => a - b);
    console.log(`checkout prove: ${times[2]!.toFixed(1)} ms warm`);
    expect(times[2]!).toBeLessThan(100);
  });
});
