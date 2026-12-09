import { describe, expect, test } from "bun:test";
import {
  cubic,
  easing,
  hex,
  keyframes,
  linear,
  scene,
  time,
  type Ease,
  type Event,
  type Scene,
} from "motionir";
import {
  apart,
  clock,
  fits,
  inside,
  is,
  left,
  legible,
  not,
  onStage,
  readableSize,
  says,
  settled,
  shown,
  within,
  type Predicate,
} from "motionir/expr";
import { check, prove, type Check } from "motionir/prove";
import { at } from "motionir/query";
import { checkout, checkoutChecks } from "./fixtures/checkout.ts";
import { deploy, deployChecks } from "./fixtures/deploy.ts";
import { launch, launchChecks } from "./fixtures/launch.ts";
import {
  holdsAt,
  horizonOf,
  lin,
  lower,
  motionOf,
  regionView,
  solve,
  traceView,
  verdictAt,
} from "./support/internal.ts";
import { random } from "./support/arbitrary.ts";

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
    const [during] = found.counterexample.during;
    expect(Math.abs(during!.from - 0.4995)).toBeLessThan(1e-6);
    expect(Math.abs(during!.to - 0.5005)).toBeLessThan(1e-6);
    expect(at(fast, found.counterexample.trace).overlaps("a", "b")).toBe(true);
  });

  test("an overlap that exists only at knot instants is caught", () => {
    const found = failure(blink, check("apart", apart("a", "b")));
    const { trace, during } = found.counterexample;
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
    const { trace, during } = found.counterexample;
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
    ).toMatchObject({ status: "pass" });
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
    expect(report.unknown).toBe(0);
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

  test("C1: step and discrete keyframes at t = 0 and t = duration are caught", () => {
    const stepEnd = scene({ size: [400, 200], duration: 2 }, (s) => ({
      box: s.rect("box", {
        size: [40, 40],
        offset: keyframes(time, [0, [100, 100], easing.step], [2, [500, 100]]),
      }),
    }));
    const endFail = failure(
      stepEnd,
      check("onStage", onStage(stepEnd.refs.box)),
    );
    expect(
      at(stepEnd, endFail.counterexample.trace).holds(
        onStage(stepEnd.refs.box),
      ),
    ).toBe(false);

    const stepText = scene({ size: [400, 200], duration: 2 }, (s) => ({
      box: s.rect("box", { size: [100, 40], offset: [200, 100] }),
      label: s.text("label", {
        content: keyframes(
          time,
          [0, "Hi", easing.step],
          [2, "This string is way too wide for the 100px box"],
        ),
        offset: [200, 100],
        fontSize: 16,
      }),
    }));
    const textFail = failure(
      stepText,
      check("fits", fits(stepText.refs.label, stepText.refs.box)),
    );
    expect(
      at(stepText, textFail.counterexample.trace).holds(
        fits(stepText.refs.label, stepText.refs.box),
      ),
    ).toBe(false);

    const linearStartContent = scene(
      { size: [400, 200], duration: 2 },
      (s) => ({
        box: s.rect("box", { size: [60, 40], offset: [200, 100] }),
        label: s.text("label", {
          content: keyframes(
            time,
            [0, "THIS IS WAY TOO LONG FOR 60PX"],
            [2, "OK"],
          ),
          offset: [200, 100],
          fontSize: 16,
        }),
      }),
    );
    const startContentFail = failure(
      linearStartContent,
      check(
        "fits",
        fits(linearStartContent.refs.label, linearStartContent.refs.box),
      ),
    );
    expect(startContentFail.counterexample.trace.time).toBe(0);

    const linearStartVis = scene({ size: [400, 200], duration: 2 }, (s) => ({
      box: s.rect("box", {
        size: [40, 40],
        offset: [500, 100],
        visible: keyframes(time, [0, true], [2, false]),
      }),
    }));
    const startVisFail = failure(
      linearStartVis,
      check("onStage", onStage(linearStartVis.refs.box)),
    );
    expect(startVisFail.counterexample.trace.time).toBe(0);

    const spanStep = scene({ size: [400, 200], duration: 2 }, (s) => {
      const sp = s.span("sp", { start: 0.5, duration: 1.5 });
      const box = s.rect("box", {
        size: [40, 40],
        offset: keyframes(sp, [0, [100, 100], easing.step], [1.5, [500, 100]]),
      });
      return { sp, box };
    });
    failure(spanStep, check("onStage", onStage(spanStep.refs.box)));

    const groupStep = scene({ size: [400, 200], duration: 2 }, (s) => ({
      g: s.group(
        "g",
        { opacity: keyframes(time, [0, 0, easing.step], [2, 1]) },
        (g) => ({
          box: g.rect("box", { size: [40, 40], offset: [500, 100] }),
        }),
      ),
    }));
    failure(groupStep, check("onStage", onStage(groupStep.refs.g.box)));
  });

  test("C2: discrete choice properties keep their origin state at t === event.at", () => {
    const contentScene = scene({ size: [400, 200], duration: 2 }, (s) => {
      const mode = s.choice("mode", ["a", "b"], { transition: 0.5 });
      const box = s.rect("box", { size: [60, 40], offset: [200, 100] });
      const label = s.text("label", {
        content: mode.match({ a: "A-very-long-label-overflow", b: "B" }),
        offset: [200, 100],
        fontSize: 16,
      });
      return { mode, box, label };
    });
    const saysCheck = check(
      "says B",
      is(contentScene.refs.mode, "b").implies(
        says(contentScene.refs.label, "B"),
      ),
    );
    const saysFail = failure(contentScene, saysCheck);
    expect(
      at(contentScene, saysFail.counterexample.trace).holds(saysCheck.holds),
    ).toBe(false);

    const fitsCheck = check(
      "fits when b",
      is(contentScene.refs.mode, "b").implies(
        fits(contentScene.refs.label, contentScene.refs.box),
      ),
    );
    const fitsFail = failure(contentScene, fitsCheck);
    expect(
      at(contentScene, fitsFail.counterexample.trace).holds(fitsCheck.holds),
    ).toBe(false);

    const visScene = scene({ size: [400, 200], duration: 2 }, (s) => {
      const mode = s.choice("mode", ["a", "b"], {
        transition: 0.5,
        ease: cubic(0.2, 0.8, 0.2, 1),
      });
      const boxA = s.rect("boxA", {
        size: [40, 40],
        offset: [500, 100],
        visible: mode.is("a"),
      });
      return { mode, boxA };
    });
    const visCheck = check(
      "hidden when b",
      is(visScene.refs.mode, "b").implies(shown(visScene.refs.boxA).not()),
    );
    const visFail = failure(visScene, visCheck);
    expect(
      at(visScene, visFail.counterexample.trace).holds(visCheck.holds),
    ).toBe(false);

    const trigScene = scene({ size: [400, 200], duration: 1 }, (s) => {
      const mode = s.choice("mode", ["a", "b"], { transition: 0.5 });
      const trig = s.since("trig", mode, {
        edge: "enter",
        value: "b",
        duration: 0.5,
      });
      const label = s.text("label", {
        content: mode.match({ a: "A", b: "B" }),
        offset: [200, 100],
        fontSize: 16,
      });
      return { mode, trig, label };
    });
    const trigCheck = check(
      "trig active implies B",
      clock(trigScene.refs.trig)
        .lt(0.5)
        .implies(says(trigScene.refs.label, "B")),
    );
    const trigFail = failure(trigScene, trigCheck);
    expect(
      at(trigScene, trigFail.counterexample.trace).holds(trigCheck.holds),
    ).toBe(false);

    const exclusive = scene({ size: [400, 200], duration: 2 }, (s) => {
      const mode = s.choice("mode", ["a", "b"], { transition: 0.3 });
      const panelA = s.rect("panelA", {
        size: [80, 40],
        offset: [200, 100],
        visible: mode.is("a"),
      });
      const panelB = s.rect("panelB", {
        size: [80, 40],
        offset: [200, 100],
        visible: mode.is("b"),
      });
      return { mode, panelA, panelB };
    });
    expect(
      prove(exclusive, [
        check("apart", apart(exclusive.refs.panelA, exclusive.refs.panelB)),
      ]).outcomes[0]!.status,
    ).toBe("pass");
  });

  test("C3: step-eased choice with age spanning transition encloses target state", () => {
    const stepSince = scene({ size: [400, 200], duration: 2 }, (s) => {
      const mode = s.choice("mode", ["a", "b"], {
        initial: "a",
        transition: 0.5,
        ease: easing.step,
      });
      const trig = s.since("trig", mode, {
        edge: "enter",
        value: "b",
        duration: 2,
      });
      const box1 = s.rect("box1", {
        size: [40, 40],
        offset: mode.match({ a: [100, 100], b: [200, 100] }),
      });
      const box2 = s.rect("box2", {
        size: [40, 40],
        offset: keyframes(
          trig,
          [0, [300, 100], easing.step],
          [1, [200, 100], easing.step],
          [2, [300, 100]],
        ),
      });
      return { mode, trig, box1, box2 };
    });
    const view = regionView(motionOf(stepSince.ir), {
      choices: {
        mode: {
          kind: "moving",
          now: "b",
          age: { lo: 0, hi: 2 },
          from: { kind: "settled", value: "a" },
        },
      },
      ranges: {},
    });
    const cell = view.cell(0, 2);
    const [ox] = view.over("box1", "offset", cell);
    const [lo, hi] = lin.range(cell, ox);
    expect(lo).toBeLessThanOrEqual(100);
    expect(hi).toBeGreaterThanOrEqual(200);

    const found = failure(
      stepSince,
      check("apart", apart(stepSince.refs.box1, stepSince.refs.box2)),
    );
    expect(found.counterexample.trace.events.length).toBe(1);
    expect(
      at(stepSince, found.counterexample.trace).holds(
        apart(stepSince.refs.box1, stepSince.refs.box2),
      ),
    ).toBe(false);
  });

  test("M2: tiny positive opacity matches frame.visible > 0", () => {
    const faint = scene({ size: [400, 200], duration: 1 }, (s) => ({
      box: s.rect("box", {
        size: [40, 40],
        offset: [500, 100],
        opacity: 5e-7,
      }),
    }));
    expect(at(faint, 0.5).visible(faint.refs.box)).toBe(true);
    expect(at(faint, 0.5).holds(onStage(faint.refs.box))).toBe(false);
    failure(faint, check("onStage", onStage(faint.refs.box)));
  });

  test("H5: legible checks full text bounds and continuous gradient stops", () => {
    const dotTrick = scene({ size: [400, 200], duration: 1 }, (s) => {
      s.rect("bg", { size: [400, 200], offset: [200, 100], fill: "#ffffff" });
      s.rect("dot", { size: [2, 2], offset: [200, 100], fill: "#000000" });
      const label = s.text("label", {
        content: "White text on white except center dot",
        offset: [200, 100],
        fontSize: 16,
        fill: "#ffffff",
      });
      return { label };
    });
    expect(
      at(dotTrick, 0.5).holds(legible({ layers: [dotTrick.refs.label] })),
    ).toBe(false);
    failure(
      dotTrick,
      check("legible", legible({ layers: [dotTrick.refs.label] })),
    );

    const overhang = scene({ size: [400, 200], duration: 1 }, (s) => {
      s.rect("stage", {
        size: [400, 200],
        offset: [200, 100],
        fill: "#ffffff",
      });
      s.rect("pill", { size: [40, 40], offset: [200, 100], fill: "#000000" });
      const label = s.text("label", {
        content: "Much wider than pill",
        offset: [200, 100],
        fontSize: 16,
        fill: "#ffffff",
      });
      return { label };
    });
    expect(
      at(overhang, 0.5).holds(legible({ layers: [overhang.refs.label] })),
    ).toBe(false);
    failure(
      overhang,
      check("legible", legible({ layers: [overhang.refs.label] })),
    );

    const midGrad = scene({ size: [400, 200], duration: 1 }, (s) => {
      const bg = s.rect("bg", {
        size: [400, 200],
        offset: [200, 100],
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, "#000000"],
            [1, "#ffffff"],
          ],
        ),
      });
      const label = s.text("label", {
        content: "Invisible in middle",
        offset: [200, 100],
        fontSize: 18,
        fill: "#767676",
      });
      return { bg, label };
    });
    const gradCheck = check(
      "legible",
      legible({ layers: [midGrad.refs.label], background: midGrad.refs.bg }),
    );
    expect(at(midGrad, 0.5).holds(gradCheck.holds)).toBe(false);
    const gradFail = failure(midGrad, gradCheck);
    expect((gradFail.data as { contrast: number }).contrast).toBeLessThan(1.05);

    const dipGrad = scene({ size: [400, 200], duration: 1 }, (s) => {
      const bg = s.rect("bg", {
        size: [400, 200],
        offset: [200, 100],
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, "#ff0000"],
            [1, "#00ff00"],
          ],
        ),
      });
      const label = s.text("label", {
        content: "Dips below 4.5",
        offset: [200, 100],
        fontSize: 18,
        fill: "#000000",
      });
      return { bg, label };
    });
    const dipCheck = check(
      "legible",
      legible({ layers: [dipGrad.refs.label], background: dipGrad.refs.bg }),
    );
    expect(at(dipGrad, 0.5).holds(dipCheck.holds)).toBe(false);
    failure(dipGrad, dipCheck);
  });

  test("seeded random scenes never pass when dense at() sampling violates", () => {
    const easings: ReadonlyArray<Ease> = [
      easing.linear,
      easing.step,
      easing.in,
      easing.out,
      easing.inOut,
      easing.back,
      cubic(0.34, 1.56, 0.64, 1),
      cubic(0.2, -0.6, 0.8, 1.6),
    ];
    const words = ["Hi", "OK", "Save", "Long label text", "X"] as const;
    const colors = [
      "#000000",
      "#ffffff",
      "#1e3a8a",
      "#767676",
      "#dc2626",
    ] as const;
    const violations: string[] = [];
    let passed = 0;
    let failed = 0;

    for (let seed = 1; seed <= 80; seed++) {
      const r = random(seed * 2654435761);
      const duration = r.pick([1, 1.5, 2]);
      const transition = r.pick([0, 0.25, 0.4, 0.5]);
      const modeEase = r.pick(easings);
      const sinceDur = r.pick([0.2, 0.5, 1.2]);
      const sinceEdge = r.pick(["enter", "exit"] as const);
      const kfEase1 = r.pick(easings);
      const kfEase2 = r.pick(easings);
      const rangeEase = r.pick(easings);
      const visEase = r.pick([easing.linear, easing.step]);
      const contentEase = r.pick([easing.linear, easing.step]);
      const staggerCount = 2;
      const staggerStep = 0.25;
      const staggerDur = duration - staggerStep;

      const s = scene({ size: [400, 200], duration }, (b) => {
        const mode = b.choice("mode", ["a", "b", "c"], {
          initial: r.pick(["a", "b", "c"]),
          transition,
          ease: modeEase,
        });
        const lvl = b.range("lvl", { min: 0, max: 100, initial: 50 });
        const trig = b.since("trig", mode, {
          edge: sinceEdge,
          value: "b",
          duration: sinceDur,
        });
        const st = b.stagger("st", {
          count: staggerCount,
          step: staggerStep,
          duration: staggerDur,
        });

        const bg = b.rect("bg", {
          size: [400, 200],
          offset: [200, 100],
          fill: r.pick(["#ffffff", "#0f172a"]),
        });

        const x0 = r.int(40, 360);
        const x1 = r.int(40, 360);
        const x2 = r.int(40, 360);
        const box1 = b.rect("box1", {
          size: [r.int(30, 80), 36],
          offset: r.chance(0.5)
            ? mode.match({
                a: [x0, 100],
                b: [x1, 100],
                c: [x2, 100],
              })
            : keyframes(
                r.chance(0.5) ? time : st[1]!,
                [0, [x0, 100], kfEase1],
                [
                  r.chance(0.5) ? duration * 0.5 : duration * 0.6,
                  [x1, 100],
                  kfEase2,
                ],
                [r.chance(0.5) ? duration : staggerDur, [x2, 100]],
              ),
          opacity: r.chance(0.25)
            ? keyframes(
                time,
                [0, r.pick([0, 0.5, 1]), kfEase1],
                [duration, r.pick([0, 1])],
              )
            : 1,
          visible: r.chance(0.35)
            ? mode.is(r.pick(["a", "b"]), "c")
            : r.chance(0.5)
              ? keyframes(
                  time,
                  [0, r.chance(0.5), visEase],
                  [duration, r.chance(0.5)],
                )
              : true,
          fill: r.pick(colors),
        });

        const r0 = r.int(40, 340);
        const r1 = r.int(40, 340);
        const box2 = b.rect("box2", {
          size: [r.int(40, 110), 36],
          offset: r.chance(0.5)
            ? keyframes(lvl, [0, [r0, 100], rangeEase], [100, [r1, 100]])
            : keyframes(
                trig,
                [0, [r0, 100], kfEase1],
                [sinceDur * 0.5, [r1, 100], kfEase2],
                [sinceDur, [r0, 100]],
              ),
          visible: r.chance(0.35)
            ? trig.active
            : r.chance(0.35)
              ? mode.is("b")
              : true,
          fill: r.pick(colors),
        });

        const wA = r.pick(words);
        const wB = r.pick(words);
        const wC = r.pick(words);
        const label = b.text("label", {
          content: r.chance(0.5)
            ? mode.match({ a: wA, b: wB, c: wC })
            : keyframes(time, [0, wA, contentEase], [duration, wB]),
          offset: [200, 100],
          fontSize: r.pick([12, 16]),
          fill: r.pick(colors),
        });

        return { mode, lvl, trig, bg, box1, box2, label };
      });

      const candidates: ReadonlyArray<Predicate> = [
        onStage(s.refs.box1),
        onStage(s.refs.box2),
        apart(s.refs.box1, s.refs.box2),
        fits(s.refs.label, s.refs.box2),
        is(s.refs.mode, "b").implies(says(s.refs.label, "OK")),
        is(s.refs.mode, "b").implies(fits(s.refs.label, s.refs.box2)),
        is(s.refs.mode, "b").implies(shown(s.refs.box1).not()),
        settled(s.refs.mode).implies(onStage(s.refs.box1)),
        settled(s.refs.mode).not().implies(onStage(s.refs.box1)),
        clock(s.refs.trig)
          .lt(sinceDur * 0.75)
          .implies(onStage(s.refs.box1)),
        within(s.refs.box1, "offset", [
          [20, 40],
          [380, 160],
        ]),
        readableSize({ min: 10 }),
        legible({ layers: [s.refs.label] }),
      ];

      const picked = [
        candidates[seed % candidates.length]!,
        candidates[(seed * 5 + 3) % candidates.length]!,
      ];

      for (const pred of picked) {
        const chk = check(`seed-${seed}`, pred);
        const started = performance.now();
        const outcome = prove(s, [chk], {
          stop: () => performance.now() - started > 200,
        }).outcomes[0]!;
        if (outcome.status === "fail") {
          failed++;
          if (at(s, outcome.counterexample.trace).holds(pred)) {
            violations.push(
              `seed ${seed}: bogus counterexample at ${JSON.stringify(outcome.counterexample.trace)}`,
            );
          }
          continue;
        }
        if (outcome.status !== "pass") continue;
        passed++;
        const end = horizonOf(s.ir);
        const values = ["a", "b", "c"] as const;
        const traces: Array<{
          readonly params: Record<string, string | number>;
          readonly events: ReadonlyArray<Event>;
        }> = [
          { params: { mode: "a", lvl: 0 }, events: [] },
          { params: { mode: "b", lvl: 50 }, events: [] },
          { params: { mode: "c", lvl: 100 }, events: [] },
        ];
        for (let k = 0; k < 6; k++) {
          const params: Record<string, string | number> = {
            mode: r.pick(values),
            lvl: r.pick([0, 25, 50, 75, 100, r.between(0, 100)]),
          };
          const events: Event[] = [];
          const count = r.int(1, 3);
          let cursor = r.pick([0, r.between(0, duration), duration]);
          for (let e = 0; e < count; e++) {
            const evAt =
              e === 0
                ? cursor
                : r.pick([
                    cursor,
                    Math.min(end, cursor + r.between(0, 0.35)),
                    r.between(0, end),
                  ]);
            cursor = evAt;
            events.push({
              kind: "choose",
              at: evAt,
              param: "mode",
              value: r.pick(values),
            });
          }
          traces.push({ params, events });
        }
        for (const base of traces) {
          const timeSet = new Set<number>([0, duration, end]);
          for (let i = 0; i <= 24; i++) timeSet.add((end * i) / 24);
          for (const ev of base.events) {
            for (const dt of [
              0,
              1e-6,
              1e-3,
              transition * 0.5,
              transition - 1e-6,
              transition,
              transition + 1e-6,
              sinceDur * 0.5,
              sinceDur,
            ]) {
              const t = ev.at + dt;
              if (t >= 0 && t <= end) timeSet.add(t);
            }
          }
          for (const t of timeSet) {
            if (!at(s, { ...base, time: t }).holds(pred)) {
              violations.push(
                `seed ${seed}: pass violated at t=${t} trace=${JSON.stringify(base)}`,
              );
              break;
            }
          }
          if (violations.length >= 5) break;
        }
      }
      if (violations.length >= 5) break;
    }

    expect(violations).toEqual([]);
    expect(passed).toBeGreaterThan(20);
    expect(failed).toBeGreaterThan(20);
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
        const trace = outcome.counterexample.trace;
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
