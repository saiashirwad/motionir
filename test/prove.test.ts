import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import {
  cubic,
  easing,
  hex,
  keyframes,
  linear,
  scene,
  time,
  type Scene,
  type SceneLike,
} from "motionir";
import {
  and,
  apart,
  clock,
  delay,
  fits,
  inside,
  is,
  legible,
  not,
  onStage,
  or,
  pick,
  readableSize,
  prop,
  scaleX,
  settled,
  shown,
  speedLimit,
  width,
  within,
  type Predicate,
} from "motionir/expr";
import { check, prove, summarize, type Outcome } from "motionir/prove";
import { at, intervals } from "motionir/query";
import { decodeIR } from "@motionir/effect/schema";
import { expr, scenarios } from "./support/internal.ts";

type Failed = Extract<Outcome, { status: "fail" }>;
type Undecided = Extract<Outcome, { status: "unknown" }>;

const run = (target: SceneLike, spec: Predicate) =>
  prove(target, [check("c", spec)]);

const failure = (target: SceneLike, spec: Predicate): Failed => {
  const outcome = run(target, spec).outcomes.at(-1)!;
  if (outcome.status !== "fail") throw new Error("expected a failure");
  return outcome;
};

const undecided = (
  target: SceneLike,
  spec: Predicate,
  stop?: () => boolean,
): Undecided => {
  const outcome = prove(target, [check("c", spec)], stop && { stop })
    .outcomes[0]!;
  if (outcome.status !== "unknown") throw new Error("expected an unknown");
  return outcome;
};

const passes = (target: SceneLike, spec: Predicate) =>
  expect(run(target, spec).outcomes.at(-1)!.status).toBe("pass");

const near = (actual: number | undefined, expected: number, tolerance = 1e-3) =>
  expect(Math.abs((actual ?? Infinity) - expected)).toBeLessThan(tolerance);

const black = hex("#000000");
const white = hex("#ffffff");

const crossing = (end: number) =>
  scene({ size: [400, 200], duration: 2 }, (s) => {
    const a = s.rect("a", { size: [100, 100], offset: [0, 100] });
    const b = s.rect("b", {
      size: [100, 100],
      offset: keyframes(time, [0, [300, 100]], [2, [end, 100]]),
    });
    return { a, b };
  });

describe("apart", () => {
  test("passes when nodes never meet", () => {
    const { refs, ...rest } = crossing(200);
    passes({ refs, ...rest }, apart(refs.a, refs.b));
    expect(run(crossing(200), apart("a", "b")).ok).toBe(true);
  });

  test("fails from the moment they overlap", () => {
    const target = crossing(0);
    const found = failure(target, apart(target.refs.a, target.refs.b));
    expect(found.kind).toBe("apart");
    expect(found.message).toContain("a overlaps b");
    expect(found.layers).toEqual(["a", "b"]);
    const during = found.counterexample.during[0]!;
    near(during.from, 2 * (200 / 300));
    near(during.to, 2);
    near(found.counterexample.trace.time, (during.from + during.to) / 2);
  });

  test("needs at least two nodes", () => {
    expect(() => apart("a")).toThrow();
  });

  test("checks every pair among three nodes", () => {
    const target = scene({ size: [400, 200] }, (s) => {
      const a = s.rect("a", { size: [100, 100], offset: [50, 100] });
      const b = s.rect("b", { size: [100, 100], offset: [300, 100] });
      const c = s.rect("c", { size: [100, 100], offset: [100, 100] });
      return { a, b, c };
    });
    const { a, b, c } = target.refs;
    const found = failure(target, apart(a, b, c));
    expect(found.layers).toEqual(["a", "c"]);
    expect(found.counterexample.during).toEqual([{ from: 0, to: 0 }]);
    passes(target, apart(a, b));
  });
});

describe("inside and onStage", () => {
  const drifting = scene({ size: [200, 200], duration: 2 }, (s) => {
    const box = s.rect("box", { size: [200, 200], offset: [100, 100] });
    const chip = s.rect("chip", {
      size: [40, 40],
      offset: keyframes(time, [0, [100, 100]], [2, [250, 100]]),
    });
    return { box, chip };
  });

  test("inside fails once the layer leaves its container", () => {
    const found = failure(
      drifting,
      inside(drifting.refs.chip, drifting.refs.box),
    );
    expect(found.layers).toEqual(["chip", "box"]);
    near(found.counterexample.during[0]!.from, (2 * 80) / 150);
    near(found.counterexample.during[0]!.to, 2);
  });

  test("inside and onStage work directly in intervals()", () => {
    const insideDuring = intervals(
      drifting,
      inside(drifting.refs.chip, drifting.refs.box),
    ).during;
    expect(insideDuring).toHaveLength(1);
    expect(insideDuring[0]!.from).toBe(0);
    near(insideDuring[0]!.to, (2 * 80) / 150);
    const stageDuring = intervals(drifting, onStage(drifting.refs.chip)).during;
    expect(stageDuring).toHaveLength(1);
    near(stageDuring[0]!.to, (2 * 80) / 150);
  });

  test("inside passes when contained and ignores hidden nodes", () => {
    const target = scene({ size: [200, 200] }, (s) => {
      const box = s.rect("box", { size: [100, 100], offset: [100, 100] });
      const chip = s.rect("chip", { size: [40, 40], offset: [100, 100] });
      const gone = s.rect("gone", { size: [400, 40], visible: false });
      return { box, chip, gone };
    });
    passes(target, inside(target.refs.chip, target.refs.box));
    passes(target, inside(target.refs.gone, target.refs.box));
  });

  test("onStage fails with a cut-off message", () => {
    const found = failure(drifting, onStage(drifting.refs.chip));
    expect(found.message).toContain("cut off");
    near(found.counterexample.during[0]!.from, (2 * 80) / 150);
  });

  test("onStage passes for on-stage nodes", () => {
    passes(drifting, onStage(drifting.refs.box));
  });
});

describe("within", () => {
  const spin = scene({ size: [600, 600], duration: 2 }, (s) => {
    const spinner = s.ellipse("spinner", {
      size: [10, 10],
      rotate: keyframes(time, [0, 0], [2, 400]),
    });
    const card = s.rect("card", {
      size: [10, 10],
      offset: keyframes(time, [0, [0, 0]], [2, [500, 100]]),
    });
    return { spinner, card };
  });

  test("scalar bounds", () => {
    const found = failure(spin, within(spin.refs.spinner, "rotate", [0, 360]));
    near(found.counterexample.during[0]!.from, 1.8);
    expect(found.data).toMatchObject({ property: "rotate" });
    passes(spin, within(spin.refs.spinner, "rotate", [0, 400]));
  });

  test("vector bounds are componentwise", () => {
    const found = failure(
      spin,
      within(spin.refs.card, "offset", [
        [0, 0],
        [480, 420],
      ]),
    );
    near(found.counterexample.during[0]!.from, 1.92);
    passes(
      spin,
      within(spin.refs.card, "offset", [
        [0, 0],
        [500, 420],
      ]),
    );
    expect(
      failure(
        spin,
        within(spin.refs.card, "offset", [
          [0, 0],
          [600, 50],
        ]),
      ).counterexample.during[0]!.from,
    ).toBeGreaterThan(0.9);
  });
});

describe("legible", () => {
  const plain = (fill: ReturnType<typeof hex>) =>
    scene({ size: [200, 100] }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill,
      });
    });

  test("passes with strong contrast and fails with weak contrast", () => {
    passes(plain(black), legible());
    const found = failure(plain(hex("#eeeeee")), legible());
    expect(found.message).toContain("label");
    expect(found.layers).toEqual(["label", "bg"]);
    const data = found.data as {
      text: string;
      background: ReadonlyArray<string>;
      contrast: number;
      foreground: unknown;
      backdrop: unknown;
    };
    expect(data.text).toBe("label");
    expect(data.background).toEqual(["bg"]);
    expect(data.contrast).toBeLessThan(2);
    expect(data.foreground).toBeDefined();
    expect(data.backdrop).toEqual([1, 1, 1]);
  });

  test("minContrast and explicit background", () => {
    const target = plain(hex("#767676"));
    passes(target, legible());
    failure(target, legible({ minContrast: 7 }));
    passes(target, legible({ background: "bg", layers: ["label"] }));
  });

  test("an unrelated rect that does not contain the text is ignored", () => {
    const target = scene({ size: [200, 100] }, (s) => {
      s.rect("far", { size: [20, 20], offset: [10, 10], fill: black });
      s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [150, 50],
        fill: black,
      });
    });
    passes(target, legible());
  });

  test("track-animated colors are evaluated per frame", () => {
    const target = scene({ size: [200, 100], duration: 2 }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill: keyframes(time, [0, black], [2, hex("#f0f0f0")]),
      });
    });
    const found = failure(target, legible());
    expect(found.counterexample.during[0]!.from).toBeGreaterThan(0.9);
    near(found.counterexample.during[0]!.to, 2);
  });

  test("fails only while partially faded, ignoring invisible text", () => {
    const target = scene({ size: [200, 100], duration: 1 }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill: black,
        opacity: keyframes(time, [0, 0], [1, 1]),
      });
    });
    const found = failure(target, legible());
    const during = found.counterexample.during;
    expect(during).toHaveLength(1);
    expect(during[0]!.from).toBeLessThan(1e-3);
    const grey = 1 - 0.5347;
    near(during[0]!.to, 1 - grey, 2e-3);
  });

  test("a card and its text fading together as a group pass", () => {
    const target = scene({ size: [200, 100], duration: 1 }, (s) => {
      s.group("g", { opacity: keyframes(time, [0, 0], [1, 1]) }, (g) => {
        g.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
        g.text("label", {
          content: "Hello",
          fontSize: 16,
          offset: [100, 50],
          fill: black,
        });
      });
    });
    passes(target, legible());
    passes(target, legible({ background: "g/bg", layers: ["g/label"] }));
  });

  test("text fading alone over a dark card fails while partly faded", () => {
    const target = scene({ size: [200, 100], duration: 1 }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: black });
      s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill: white,
        opacity: keyframes(time, [0, 0], [1, 1]),
      });
    });
    const found = failure(target, legible());
    const during = found.counterexample.during;
    expect(during).toHaveLength(1);
    expect(during[0]!.from).toBeLessThan(1e-3);
    expect(during[0]!.to).toBeGreaterThan(0.3);
    expect(during[0]!.to).toBeLessThan(0.7);
  });

  test("invisible text is skipped", () => {
    const hidden = scene({ size: [200, 100] }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      s.text("a", { content: "x", fontSize: 16, fill: white, visible: false });
      s.text("b", { content: "x", fontSize: 16, fill: white, opacity: 0 });
    });
    passes(hidden, legible());
  });

  test("foreground and background depending on different choices", () => {
    const target = scene({ size: [200, 100] }, (s) => {
      const theme = s.choice("theme", ["light", "dark"], { initial: "light" });
      const mode = s.choice("mode", ["light", "dark"], { initial: "dark" });
      s.rect("bg", {
        size: [200, 100],
        offset: [100, 50],
        fill: mode.match({ light: white }, { default: hex("#767676") }),
      });
      s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill: theme.match({ light: black, dark: white }),
      });
    });
    const found = failure(target, legible());
    expect(found.counterexample.trace.params).toEqual({
      theme: "dark",
      mode: "light",
    });
    expect(found.counterexample.trace.events).toEqual([]);
    expect((found.data as { contrast: number }).contrast).toBeCloseTo(1, 5);
  });

  test("gradient backgrounds prove high-contrast stops and catch low-contrast stops", () => {
    const high = scene({ size: [200, 100] }, (s) => {
      const bg = s.rect("bg", {
        size: [200, 100],
        offset: [100, 50],
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, "#111111"],
            [1, "#1e3a8a"],
          ],
        ),
      });
      const label = s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill: "#ffffff",
      });
      return { bg, label };
    });
    passes(
      high,
      legible({ layers: [high.refs.label], background: high.refs.bg }),
    );
    const weak = scene({ size: [200, 100] }, (s) => {
      const bg = s.rect("bg", {
        size: [200, 100],
        offset: [100, 50],
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, "#111111"],
            [1, "#eeeeee"],
          ],
        ),
      });
      const label = s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill: "#ffffff",
      });
      return { bg, label };
    });
    const found = failure(
      weak,
      legible({ layers: [weak.refs.label], background: weak.refs.bg }),
    );
    expect((found.data as { contrast: number }).contrast).toBeLessThan(2);
  });

  test("clip layers keep clipped children inside and on stage", () => {
    const clipped = scene({ size: [200, 100], duration: 1 }, (s) => {
      const frame = s.rect("frame", { size: [100, 60], offset: [100, 50] });
      const win = s.clip(
        "win",
        { shape: "rect", size: [80, 40], offset: [100, 50] },
        (g) => {
          const ticker = g.rect("ticker", {
            size: [300, 20],
            offset: keyframes(time, [0, [-100, 0]], [1, [100, 0]]),
          });
          return { ticker };
        },
      );
      return { frame, win };
    });
    passes(clipped, inside(clipped.refs.win.ticker, clipped.refs.frame));
    passes(clipped, onStage(clipped.refs.win.ticker));
  });

  test("the anchored metrics box governs inside proofs", () => {
    const row = scene({ size: [200, 100] }, (s) => {
      const left = s.rect("left", { size: [60, 40], offset: [130, 50] });
      const around = s.rect("around", { size: [60, 40], offset: [100, 50] });
      const title = s.text("title", {
        content: "Wide",
        fontSize: 20,
        anchor: "start",
        offset: [100, 50],
      });
      return { left, around, title };
    });
    passes(row, inside(row.refs.title, row.refs.left));
    failure(row, inside(row.refs.title, row.refs.around));
  });
});

describe("readableSize", () => {
  const shrinking = scene({ size: [200, 100], duration: 2 }, (s) => {
    s.group(
      "g",
      { scale: keyframes(time, [0, [1, 1]], [2, [0.5, 0.5]]) },
      (g) => {
        g.text("t", { content: "Hi", fontSize: 20 });
      },
    );
  });

  test("fails once the rendered size drops under the minimum", () => {
    const found = failure(shrinking, readableSize());
    near(found.counterexample.during[0]!.from, 1.6);
    expect(found.layers).toEqual(["g/t"]);
    expect(found.message).toContain("12px");
  });

  test("min option", () => {
    passes(shrinking, readableSize({ min: 10 }));
    expect(
      failure(shrinking, readableSize({ min: 15 })).counterexample.during[0]!
        .from,
    ).toBeGreaterThan(0.99);
  });
});

describe("speedLimit", () => {
  const sprint = scene({ size: [400, 100], duration: 2 }, (s) => {
    const dot = s.ellipse("dot", {
      size: [10, 10],
      offset: keyframes(time, [0, [0, 50]], [1, [300, 50]]),
    });
    return { dot };
  });

  test("fails while faster than the limit", () => {
    const found = failure(sprint, speedLimit(sprint.refs.dot, { max: 200 }));
    const during = found.counterexample.during[0]!;
    near(during.from, 200 / 300 / 60, 1e-4);
    near(during.to, 1 + (1 - 200 / 300) / 60, 1e-4);
    expect((found.data as { speed: number }).speed).toBeCloseTo(300, 0);
  });

  test("the window is configurable and a jump fails for the whole window", () => {
    const hop = scene({ size: [400, 100], duration: 2 }, (s) => {
      s.ellipse("dot", {
        size: [10, 10],
        offset: keyframes(time, [0, [0, 50], easing.step], [1, [100, 50]]),
      });
    });
    const found = failure(hop, speedLimit("dot", { max: 1000, over: 0.05 }));
    near(found.counterexample.during[0]!.from, 1, 1e-6);
    near(found.counterexample.during[0]!.to, 1.05, 1e-6);
    passes(hop, speedLimit("dot", { max: 2001, over: 0.05 }));
  });

  test("passes under the limit", () => {
    passes(sprint, speedLimit(sprint.refs.dot, { max: 400 }));
  });
});

describe("predicates and composed rules", () => {
  const toggled = scene({ size: [100, 100] }, (s) => {
    const mode = s.choice("mode", ["a", "b"]);
    const box = s.rect("box", { size: [60, 60], offset: [50, 50] });
    const n = s.rect("n", {
      size: [10, 10],
      offset: mode.match({ a: [50, 50], b: [95, 50] }),
      visible: mode.is("b"),
    });
    return { mode, box, n };
  });

  test("an expression over an input and visibility", () => {
    const { mode, n } = toggled.refs;
    passes(toggled, or(is(mode, "a"), shown(n)));
    const found = failure(toggled, or(is(mode, "a"), not(shown(n))));
    expect(found.message).toBe('is(mode, "a") or not(shown(n)) is false');
    expect(found.layers).toEqual(["n"]);
    expect(found.counterexample.trace.params).toEqual({ mode: "b" });
  });

  test("a failing comparison says what it compared", () => {
    const found = failure(
      toggled,
      width(toggled.refs.n).le(width("box").sub(55)),
    );
    expect(found.message).toBe("width(box) - 55 >= width(n) is false: 5 < 10");
  });

  test("rules compose with implies and keep rich failure messages", () => {
    const { mode, box, n } = toggled.refs;
    passes(toggled, is(mode, "a").implies(inside(n, box)));
    const found = failure(toggled, is(mode, "b").implies(inside(n, box)));
    expect(found.message).toContain("n sticks out of box");
    expect(found.counterexample.trace.params).toEqual({ mode: "b" });
  });
});

describe("transitions", () => {
  const sliding = scene({ size: [300, 200], duration: 0 }, (s) => {
    const pos = s.choice("pos", ["left", "right"], { transition: 1 });
    const a = s.rect("a", { size: [40, 40], offset: [100, 100] });
    const b = s.rect("b", {
      size: [40, 40],
      offset: pos.match({ left: [0, 100], right: [200, 100] }),
    });
    return { a, b };
  });

  test("a crossing that exists only while the transition is in flight", () => {
    const found = failure(sliding, apart(sliding.refs.a, sliding.refs.b));
    const { trace, during } = found.counterexample;
    expect(trace.params).toEqual({ pos: "left" });
    expect(trace.events).toMatchObject([
      { kind: "choose", param: "pos", value: "right" },
    ]);
    const start = trace.events[0]!.at;
    near(during[0]!.from, start + 0.3);
    near(during[0]!.to, start + 0.7);
    expect(trace.time).toBeGreaterThanOrEqual(during[0]!.from);
    expect(trace.time).toBeLessThanOrEqual(during[0]!.to);
  });

  test("an interrupted transition is explored", () => {
    const target = scene({ size: [300, 200] }, (s) => {
      const pos = s.choice("pos", ["left", "mid", "right"], { transition: 1 });
      const a = s.rect("a", { size: [40, 40], offset: [100, 100] });
      const b = s.rect("b", {
        size: [40, 40],
        offset: pos.match({ left: [0, 100], mid: [0, 200], right: [0, 300] }),
      });
      return { a, b };
    });
    passes(target, apart(target.refs.a, target.refs.b));
  });

  const springy = scene({ size: [400, 200], duration: 1 }, (s) => {
    const side = s.choice("side", ["left", "right"], {
      transition: 0.5,
      ease: cubic(0.3, 1.5, 0.6, 1),
    });
    s.rect("dot", {
      size: [10, 10],
      offset: side.match({ left: [100, 100], right: [300, 100] }),
    });
    s.rect("pin", { size: [10, 10], offset: [200, 100] });
  });

  test("an overshooting choice that may be interrupted again and again is undecided, not proved", () => {
    expect(run(springy, onStage("dot"))).toMatchObject({
      ok: false,
      proved: false,
      unknown: 1,
    });
    const outcome = undecided(springy, onStage("dot"));
    expect(outcome.reason).toMatchObject({
      limit: "overlap",
      obligation: "onStage(dot)",
      causes: [{ layer: "dot", property: "offset", param: "side" }],
    });
    expect(outcome.reason.replayed).toBeGreaterThan(0);
    expect(outcome.message).toStartWith("onStage(dot): ");
    expect(outcome.message).toContain("past 2 overlapping transitions");
    expect(outcome.message).toEndWith("loosest: dot.offset driven by side");
  });

  test("one undecided obligation leaves its check unknown, a later failure still fails", () => {
    for (const holds of [
      and(onStage("dot"), onStage("pin")),
      and(onStage("pin"), onStage("dot")),
    ])
      expect(run(springy, holds).outcomes[0]!.status).toBe("unknown");
    const found = failure(springy, and(onStage("dot"), apart("dot", "pin")));
    expect(
      at(springy, found.counterexample.trace).holds(found.check.holds),
    ).toBe(false);
  });

  test("summarize lets only warnings through and counts each status", () => {
    const checks = [
      check("pinned", onStage("pin")),
      check("dot", onStage("dot"), { severity: "warning" }),
      check("apart", apart("dot", "pin"), { severity: "warning" }),
    ];
    expect(summarize(prove(springy, checks).outcomes)).toEqual({
      ok: true,
      proved: false,
      pass: 1,
      fail: 1,
      unknown: 1,
    });
    expect(
      prove(springy, [...checks, check("strict", onStage("dot"))]),
    ).toMatchObject({
      ok: false,
      proved: false,
      unknown: 2,
    });
  });
});

describe("reasons", () => {
  test("a stop names the layer and the range still being split", () => {
    const slider = scene({ size: [400, 200] }, (s) => {
      const progress = s.range("progress", { min: 0, max: 1 });
      s.rect("card", {
        size: [40, 40],
        offset: keyframes(progress, [0, [100, 50]], [1, [300, 150]]),
      });
      s.rect("wall", { size: [40, 40], offset: [250, 60] });
    });
    passes(slider, apart("card", "wall"));
    let polls = 0;
    expect(
      undecided(slider, apart("card", "wall"), () => polls++ >= 1),
    ).toMatchObject({
      message:
        "apart(card, wall): 1 region undecided when stopped after 1 region; loosest: card.offset driven by progress",
      reason: {
        limit: "stopped",
        obligation: "apart(card, wall)",
        regions: 1,
        undecided: 1,
        causes: [{ layer: "card", property: "offset", param: "progress" }],
      },
    });
  });

  test("a bound that stays tight at the finest split is unknown at the resolution limit", () => {
    const dial = scene({ size: [400, 200] }, (s) => {
      const level = s.range("level", { min: 0, max: 1 });
      s.rect("knob", {
        size: [10, 10],
        scale: keyframes(level, [0, [0, 1]], [1, [1, 1]]),
      });
    });
    const x = prop("knob", "scale.x");
    expect(
      undecided(dial, x.mul(x).ge(x.mul(2).sub(1), 0)).reason,
    ).toMatchObject({
      limit: "resolution",
      causes: [{ layer: "knob", property: "scale", param: "level" }],
    });
  });

  test("a product of two ranges runs out of regions and names both", () => {
    const bell = scene({ size: [400, 200] }, (s) => {
      const zoom = s.range("zoom", { min: 0, max: 1 });
      const grow = s.range("grow", { min: 0, max: 1 });
      s.group(
        "bell",
        { scale: keyframes(zoom, [0, [0, 0]], [1, [1, 1]]) },
        (g) => {
          g.rect("badge", {
            size: [10, 10],
            scale: keyframes(grow, [0, [0, 0]], [1, [1, 1]]),
          });
        },
      );
      return { zoom, grow };
    });
    const { zoom, grow } = bell.refs;
    const found = undecided(
      bell,
      scaleX("bell/badge").ge(clock(zoom).add(clock(grow)).sub(1), 0),
    );
    expect(found.reason).toMatchObject({ limit: "regions", regions: 20000 });
    expect(found.reason.causes).toEqual(
      expect.arrayContaining([
        {
          kind: "property",
          layer: "bell/badge",
          property: "scale",
          param: "grow",
        },
        { kind: "property", layer: "bell", property: "scale", param: "zoom" },
      ]),
    );
  });
});

describe("dependencies", () => {
  const wide = scene({ size: [100, 100], duration: 1 }, (s) => {
    const big = s.choice(
      "big",
      Array.from({ length: 50 }, (_, i) => `v${i}`),
      { transition: 0.5 },
    );
    const quiet = s.rect("quiet", {
      size: [10, 10],
      offset: keyframes(time, [0, [0, 0]], [1, [50, 0]]),
    });
    const loud = s.rect("loud", {
      size: big.match({ v1: [20, 20] }, { default: [10, 10] }),
    });
    return { quiet, loud };
  });

  const explored = (target: Scene, holds: expr.Bool) =>
    scenarios(target.ir, new Set(expr.reads(target.ir, holds).params)).length;

  test("a node unaffected by a choice explores a single scenario", () => {
    const holds = shown(wide.refs.quiet);
    expect(explored(wide, holds)).toBe(1);
    expect(run(wide, holds).outcomes[0]!.status).toBe("pass");
  });

  test("a node that depends on the choice explores every value", () => {
    const holds = width(wide.refs.loud).le(20);
    expect(explored(wide, holds)).toBeGreaterThan(50);
    expect(run(wide, holds).outcomes[0]!.status).toBe("pass");
  });

  test("inputs reached through visibility bindings are explored together", () => {
    const target = scene({ size: [100, 100] }, (s) => {
      const gate = s.choice("gate", ["open", "shut"]);
      const deep = s.choice("deep", ["x", "y"]);
      const n = s.rect("n", { size: [10, 10], visible: gate.is("open") });
      const m = s.rect("m", { size: [10, 10], visible: deep.is("x") });
      return { gate, deep, n, m };
    });
    const { n, m, gate, deep } = target.refs;
    const found = failure(
      target,
      not(and(is(gate, "open"), is(deep, "y"), shown(n), not(shown(m)))),
    );
    expect(found.counterexample.trace.params).toEqual({
      gate: "open",
      deep: "y",
    });
  });
});

describe("reports", () => {
  const two = crossing(0);

  test("decoded IR can be proved directly", () => {
    const decoded = Effect.runSync(
      decodeIR(JSON.parse(JSON.stringify(two.ir))),
    );
    const report = prove(decoded, [check("apart", apart("a", "b"))]);
    expect(report.ok).toBe(false);
    expect(report.outcomes[0]!.status).toBe("fail");
  });

  test("checks preserve order and warnings do not flip ok", () => {
    const target = scene({ size: [400, 200], duration: 2 }, (s) => {
      const a = s.rect("a", { size: [100, 100], offset: [100, 100] });
      const b = s.rect("b", {
        size: [100, 100],
        offset: keyframes(time, [0, [300, 100]], [2, [100, 100]]),
      });
      return { a, b };
    });
    const warn = check("never touch", apart(target.refs.a, target.refs.b), {
      severity: "warning",
    });
    const stage = check("on stage", onStage("a"));
    const report = prove(target, [warn, stage]);
    expect(report.outcomes.map((o) => [o.label, o.status, o.severity])).toEqual(
      [
        ["never touch", "fail", "warning"],
        ["on stage", "pass", "error"],
      ],
    );
    expect(report.outcomes[0]!.check).toBe(warn);
    expect(summarize(report.outcomes)).toEqual({
      ok: true,
      proved: false,
      pass: 1,
      fail: 1,
      unknown: 0,
    });
    expect(prove(target, [warn, check("strict", apart("a", "b"))]).ok).toBe(
      false,
    );
  });

  test("a check that throws is a defect and propagates out of prove", () => {
    expect(() => prove(two, [check("missing", onStage("nope"))])).toThrow(
      "nope",
    );
  });
});

describe("performance", () => {
  const big = scene({ size: [800, 600], duration: 3 }, (s) => {
    const screen = s.choice("screen", ["a", "b", "c", "d"], {
      transition: 0.3,
      ease: easing.inOut,
    });
    const theme = s.choice("theme", ["light", "dark"]);
    const dense = s.choice("dense", ["yes", "no"]);
    const level = s.range("level", { min: 0, max: 10, initial: 5 });
    const intro = s.span("intro", { duration: 1 });
    s.rect("bg", {
      size: [800, 600],
      offset: [400, 300],
      fill: theme.match({ light: white, dark: hex("#111111") }),
    });
    const cards = Array.from({ length: 12 }, (_, i) =>
      s.group(
        `card${i}`,
        {
          offset: [60 + (i % 4) * 190, 80 + Math.floor(i / 4) * 150],
          visible: dense.is("yes", "no"),
        },
        (g) => {
          g.rect("face", {
            size: [100, 50],
            fill: theme.match({ light: hex("#f4f4f5"), dark: hex("#27272a") }),
            opacity: keyframes(intro, [0, 0], [1, 1]),
          });
          g.text("title", {
            content: screen.match(
              { a: "Alpha", b: "Beta" },
              { default: "Other" },
            ),
            fontSize: 14,
            fill: theme.match({ light: black, dark: white }),
          });
          g.rect("bar", {
            size: keyframes(level, [0, [0, 4]], [10, [90, 4]]),
            offset: [0, 20],
            fill: hex("#3b82f6"),
          });
        },
      ),
    );
    return { cards };
  });

  const bigChecks = [
    ...big.refs.cards
      .slice(1, 4)
      .map((card, i) =>
        check(`card ${i + 1} apart`, apart(big.refs.cards[i]!, card)),
      ),
    check("legible", legible()),
    check("sizes", readableSize()),
    check("on stage", onStage(big.refs.cards[0]!)),
    check("speed", speedLimit(big.refs.cards[0]!, { max: 5000 })),
    check(
      "within",
      within("card0/bar", "size", [
        [0, 0],
        [100, 10],
      ]),
    ),
    check("shown", shown("card0")),
  ];

  test("a ~40 layer scene proves well under two seconds", () => {
    expect(Object.keys(big.ir.layers).length).toBeGreaterThan(40);
    const started = performance.now();
    const report = prove(big, bigChecks);
    const elapsed = performance.now() - started;
    console.log(
      `prove took ${elapsed.toFixed(0)}ms for ${report.outcomes.length} checks`,
    );
    expect(report.ok).toBe(true);
    expect(elapsed).toBeLessThan(2000);
  });

  test("every outcome carries where its check was declared", () => {
    for (const outcome of prove(big, bigChecks).outcomes) {
      expect(outcome.check.source?.file).toEndWith("test/prove.test.ts");
      expect(outcome.check.source?.line).toBeGreaterThan(0);
    }
  });

  test("a check stopped at any point of its proof is unknown, never proved", () => {
    const target = crossing(200);
    let polls = 0;
    const holds = check("apart", apart("a", "b"));
    expect(
      prove(target, [holds], { stop: () => (polls++, false) }).proved,
    ).toBe(true);
    const total = polls;
    for (let limit = 0; limit < total; limit++) {
      polls = 0;
      expect(
        prove(target, [holds], { stop: () => polls++ >= limit }).outcomes[0],
      ).toMatchObject({ status: "unknown", reason: { limit: "stopped" } });
    }
  });

  test("a stopped check is unknown instead of running on", () => {
    const report = prove(big, bigChecks, { stop: () => true });
    expect(report).toMatchObject({ ok: false, proved: false, pass: 0 });
    for (const outcome of report.outcomes)
      expect(outcome).toMatchObject({
        status: "unknown",
        reason: { limit: "stopped", regions: 0 },
      });
  });
});

test("a range that barely moves a text box does not stop another range being split", () => {
  const dial = scene({ size: [360, 360] }, (s) => {
    const target = s.range("target", { min: 0, max: 1 });
    const room = s.range("room", { min: 9, max: 10 });
    const knob = s.group(
      "knob",
      { offset: [180, 180], rotate: keyframes(target, [0, -135], [1, 135]) },
      (g) => void g.ellipse("rim", { size: [30, 30], offset: [0, -104] }),
    );
    const ambient = s.text("ambient", {
      content: keyframes(room, [9, "Room 9°", easing.step], [10, "Room 10°"]),
      offset: [180, 220],
    });
    return { knob, ambient };
  });
  passes(dial, apart(dial.refs.knob, dial.refs.ambient));
});

describe("settled", () => {
  const pill = scene({ size: [300, 100], duration: 1 }, (s) => {
    const mode = s.choice("mode", ["narrow", "wide"], { transition: 0.4 });
    const instant = s.choice("instant", ["a", "b"]);
    const box = s.rect("box", {
      size: mode.match({ narrow: [80, 40], wide: [180, 40] }),
      offset: [150, 50],
    });
    const label = s.text("label", {
      content: mode.match({ narrow: "Hi", wide: "Much wider text" }),
      fontSize: 16,
      offset: [150, 50],
    });
    return { mode, instant, box, label };
  });

  test("holds at rest and after transition, false in flight including re-choose", () => {
    const { mode, instant } = pill.refs;
    expect(at(pill, 0).settled(mode)).toBe(true);
    expect(at(pill, 0).settled(instant)).toBe(true);
    const trace = {
      params: { mode: "narrow" },
      events: [
        { kind: "choose" as const, at: 0.5, param: "mode", value: "narrow" },
      ],
    };
    expect(at(pill, { ...trace, time: 0.49 }).settled(mode)).toBe(true);
    expect(at(pill, { ...trace, time: 0.5 }).settled(mode)).toBe(false);
    expect(at(pill, { ...trace, time: 0.89 }).settled(mode)).toBe(false);
    expect(at(pill, { ...trace, time: 0.9 }).settled(mode)).toBe(true);
    expect(
      at(pill, {
        time: 0.5,
        params: {},
        events: [{ kind: "choose", at: 0.5, param: "instant", value: "b" }],
      }).settled(instant),
    ).toBe(true);
  });

  test("scopes an in-flight failure to rest states", () => {
    const { mode, box, label } = pill.refs;
    failure(pill, fits(label, box));
    passes(pill, settled(mode).implies(fits(label, box)));
  });

  test("settled(choice) alone fails with a transition event and passes when transition is 0", () => {
    const { mode, instant } = pill.refs;
    passes(pill, settled(instant));
    const found = failure(pill, settled(mode));
    expect(found.counterexample.trace.events.length).toBeGreaterThanOrEqual(1);
    expect(at(pill, found.counterexample.trace).settled(mode)).toBe(false);
  });

  test("delay of settled is evaluated soundly", () => {
    const { mode } = pill.refs;
    const delayed = pick(settled(mode), 1, 0).delay(0.1).ge(0.5);
    const found = failure(pill, delayed);
    expect(at(pill, found.counterexample.trace).holds(delayed)).toBe(false);
  });
});

describe("fits", () => {
  test("checks unclipped text size with padding, even inside a clip", () => {
    const clipped = scene({ size: [300, 100], duration: 1 }, (s) => {
      const state = s.choice("state", ["short", "long"], { transition: 0.3 });
      const card = s.clip(
        "card",
        { size: [120, 40], offset: [150, 50] },
        (g) => {
          const bg = g.rect("bg", { size: [120, 40] });
          const title = g.text("title", {
            content: state.match({
              short: "Save",
              long: "Save everything now",
            }),
            fontSize: 16,
          });
          return { bg, title };
        },
      );
      return { state, card };
    });
    const { state, card } = clipped.refs;
    const found = failure(
      clipped,
      fits(card.title, card.bg, { padding: [12, 4] }),
    );
    expect(found.kind).toBe("fits");
    expect(found.message).toContain("card/title is");
    expect(found.message).toContain("12px padding");
    expect(found.message).toContain("card/bg is 120px wide");
    expect(found.data).toMatchObject({
      axis: "width",
      padding: 12,
      room: 120,
    });
    failure(
      clipped,
      is(state, "short").implies(
        fits(card.title, card.bg, { padding: [12, 4] }),
      ),
    );
    passes(
      clipped,
      settled(state)
        .and(is(state, "short"))
        .implies(fits(card.title, card.bg, { padding: [12, 4] })),
    );
  });

  test("reports height overflow and respects animated ancestor scales", () => {
    const scaled = scene({ size: [300, 200], duration: 1 }, (s) => {
      const mode = s.choice("mode", ["normal", "big"], {
        transition: 0.3,
        ease: cubic(0.34, 1.56, 0.64, 1),
      });
      const box = s.rect("box", { size: [200, 30], offset: [150, 100] });
      const wrap = s.group(
        "wrap",
        {
          offset: [150, 100],
          scale: mode.match({ normal: [1, 1], big: [1, 2] }),
        },
        (g) => {
          const text = g.text("text", { content: "Hi", fontSize: 16 });
          return { text };
        },
      );
      return { mode, box, wrap };
    });
    const found = failure(scaled, fits(scaled.refs.wrap.text, scaled.refs.box));
    expect(found.message).toContain("tall");
    expect(found.data).toMatchObject({ axis: "height", padding: 0, room: 30 });
    passes(
      scaled,
      settled(scaled.refs.mode)
        .and(is(scaled.refs.mode, "normal"))
        .implies(fits(scaled.refs.wrap.text, scaled.refs.box)),
    );
  });

  test("rejects rotated chains and sizeless boxes", () => {
    const bad = scene({ size: [200, 200] }, (s) => {
      const g = s.group("g", { rotate: 15 }, (c) => {
        const a = c.rect("a", { size: [10, 10] });
        return { a };
      });
      const b = s.rect("b", { size: [40, 40] });
      return { g, b };
    });
    expect(() => run(bad, fits(bad.refs.g.a, bad.refs.b))).toThrow("rotated");
    expect(() => run(bad, fits(bad.refs.b, bad.refs.g))).toThrow("has no size");
  });
});

describe("since triggers", () => {
  const pulse = (transition: number) =>
    scene({ size: [200, 100], duration: 1 }, (s) => {
      const mode = s.choice("mode", ["off", "on"], { transition });
      const pop = s.since("pop", mode, {
        edge: "enter",
        value: "on",
        duration: 1,
      });
      const dot = s.rect("dot", {
        size: [20, 20],
        offset: keyframes(
          pop,
          [0, [100, 50]],
          [0.8, [100, 50]],
          [0.85, [220, 50]],
          [0.9, [100, 50]],
          [1, [100, 50]],
        ),
      });
      return { mode, pop, dot };
    });

  test("catches a late spike when trigger outlives transition, including T = 0", () => {
    for (const transition of [0.3, 0]) {
      const target = pulse(transition);
      const found = failure(target, onStage(target.refs.dot));
      expect(
        at(target, found.counterexample.trace).holds(onStage(target.refs.dot)),
      ).toBe(false);
    }
  });

  test("catches an exit trigger failure and proves safe enter/exit triggers", () => {
    const leaving = scene({ size: [200, 100], duration: 1 }, (s) => {
      const mode = s.choice("mode", ["a", "b"], { transition: 0.2 });
      const bye = s.since("bye", mode, {
        edge: "exit",
        value: "b",
        duration: 0.5,
      });
      const spark = s.rect("spark", {
        size: [20, 20],
        offset: keyframes(
          bye,
          [0, [100, 50]],
          [0.25, [240, 50]],
          [0.5, [100, 50]],
        ),
      });
      const safe = s.rect("safe", {
        size: [20, 20],
        offset: keyframes(
          bye,
          [0, [100, 50]],
          [0.25, [140, 50]],
          [0.5, [100, 50]],
        ),
      });
      return { mode, bye, spark, safe };
    });
    const found = failure(leaving, onStage(leaving.refs.spark));
    expect(
      at(leaving, found.counterexample.trace).holds(
        onStage(leaving.refs.spark),
      ),
    ).toBe(false);
    passes(leaving, onStage(leaving.refs.safe));
  });

  test("settled interacts cleanly with trigger durations", () => {
    const target = pulse(0.3);
    failure(
      target,
      settled(target.refs.mode).implies(onStage(target.refs.dot)),
    );
    const contained = scene({ size: [200, 100], duration: 1 }, (s) => {
      const mode = s.choice("mode", ["off", "on"], { transition: 0.5 });
      const pop = s.since("pop", mode, {
        edge: "enter",
        value: "on",
        duration: 0.5,
      });
      const dot = s.rect("dot", {
        size: [20, 20],
        visible: pop.active,
        offset: keyframes(
          pop,
          [0, [100, 50]],
          [0.25, [240, 50]],
          [0.5, [100, 50]],
        ),
      });
      return { mode, dot };
    });
    failure(contained, onStage(contained.refs.dot));
    passes(
      contained,
      settled(contained.refs.mode).implies(onStage(contained.refs.dot)),
    );
  });
});
