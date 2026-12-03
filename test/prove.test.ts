import { describe, expect, test } from "bun:test";
import { easing, hex, keys, scene, time, type Scene } from "motionir";
import { always, and, apart, check, inside, is, legible, not, onStage, or, prove, readableSize, sampled, shown, speedLimit, within, type CheckSpec, type Outcome } from "motionir/prove";
import { expr, scenarios } from "./support/internal.ts";
import { decodeScene, encodeScene } from "motionir/schema";

type Failed = Extract<Outcome, { status: "fail" }>;

const run = (target: Scene, spec: CheckSpec) => prove(target, [check("c", spec)]);

const failure = (target: Scene, spec: CheckSpec): Failed => {
  const outcome = run(target, spec).outcomes.at(-1)!;
  if (outcome.status !== "fail") throw new Error("expected a failure");
  return outcome;
};

const passes = (target: Scene, spec: CheckSpec) => expect(run(target, spec).outcomes.at(-1)!.status).toBe("pass");

const near = (actual: number | undefined, expected: number, tolerance = 1e-3) => expect(Math.abs((actual ?? Infinity) - expected)).toBeLessThan(tolerance);

const black = hex("#000000");
const white = hex("#ffffff");

const crossing = (end: number) =>
  scene({ size: [400, 200], duration: 2 }, (s) => {
    const a = s.rect("a", { size: [100, 100], offset: [0, 100] });
    const b = s.rect("b", { size: [100, 100], offset: keys(time, [0, [300, 100]], [2, [end, 100]]) });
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
    expect(found.nodes).toEqual(["a", "b"]);
    const during = found.counterexample!.during[0]!;
    near(during.from, 2 * (200 / 300));
    near(during.to, 2);
    near(found.counterexample!.trace.time, (during.from + during.to) / 2);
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
    expect(found.nodes).toEqual(["a", "c"]);
    expect(found.counterexample!.during).toEqual([{ from: 0, to: 0 }]);
    passes(target, apart(a, b));
  });
});

describe("inside and onStage", () => {
  const drifting = scene({ size: [200, 200], duration: 2 }, (s) => {
    const box = s.rect("box", { size: [200, 200], offset: [100, 100] });
    const chip = s.rect("chip", { size: [40, 40], offset: keys(time, [0, [100, 100]], [2, [250, 100]]) });
    return { box, chip };
  });

  test("inside fails once the node leaves its container", () => {
    const found = failure(drifting, inside(drifting.refs.chip, drifting.refs.box));
    expect(found.nodes).toEqual(["chip", "box"]);
    near(found.counterexample!.during[0]!.from, (2 * 80) / 150);
    near(found.counterexample!.during[0]!.to, 2);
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
    near(found.counterexample!.during[0]!.from, (2 * 80) / 150);
  });

  test("onStage passes for on-stage nodes", () => {
    passes(drifting, onStage(drifting.refs.box));
  });
});

describe("within", () => {
  const spin = scene({ size: [600, 600], duration: 2 }, (s) => {
    const spinner = s.ellipse("spinner", { size: [10, 10], rotate: keys(time, [0, 0], [2, 400]) });
    const card = s.rect("card", { size: [10, 10], offset: keys(time, [0, [0, 0]], [2, [500, 100]]) });
    return { spinner, card };
  });

  test("scalar bounds", () => {
    const found = failure(spin, within(spin.refs.spinner, "rotate", [0, 360]));
    near(found.counterexample!.during[0]!.from, 1.8);
    expect(found.data).toMatchObject({ property: "rotate" });
    passes(spin, within(spin.refs.spinner, "rotate", [0, 400]));
  });

  test("vector bounds are componentwise", () => {
    const found = failure(spin, within(spin.refs.card, "offset", [[0, 0], [480, 420]]));
    near(found.counterexample!.during[0]!.from, 1.92);
    passes(spin, within(spin.refs.card, "offset", [[0, 0], [500, 420]]));
    expect(failure(spin, within(spin.refs.card, "offset", [[0, 0], [600, 50]])).counterexample!.during[0]!.from).toBeGreaterThan(0.9);
  });
});

describe("legible", () => {
  const plain = (fill: ReturnType<typeof hex>) =>
    scene({ size: [200, 100] }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      s.text("label", { content: "Hello", fontSize: 16, offset: [100, 50], fill });
    });

  test("passes with strong contrast and fails with weak contrast", () => {
    passes(plain(black), legible());
    const found = failure(plain(hex("#eeeeee")), legible());
    expect(found.message).toContain("label");
    expect(found.nodes).toEqual(["label", "bg"]);
    const data = found.data as { text: string; background: ReadonlyArray<string>; contrast: number; foreground: unknown; backdrop: unknown };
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
    passes(target, legible({ background: "bg", nodes: ["label"] }));
  });

  test("an unrelated rect that does not contain the text is ignored", () => {
    const target = scene({ size: [200, 100] }, (s) => {
      s.rect("far", { size: [20, 20], offset: [10, 10], fill: black });
      s.text("label", { content: "Hello", fontSize: 16, offset: [150, 50], fill: black });
    });
    passes(target, legible());
  });

  test("track-animated colors are evaluated per frame", () => {
    const target = scene({ size: [200, 100], duration: 2 }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      s.text("label", { content: "Hello", fontSize: 16, offset: [100, 50], fill: keys(time, [0, black], [2, hex("#f0f0f0")]) });
    });
    const found = failure(target, legible());
    expect(found.counterexample!.during[0]!.from).toBeGreaterThan(0.9);
    near(found.counterexample!.during[0]!.to, 2);
  });

  test("fails only while partially faded, ignoring invisible text", () => {
    const target = scene({ size: [200, 100], duration: 1 }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      s.text("label", { content: "Hello", fontSize: 16, offset: [100, 50], fill: black, opacity: keys(time, [0, 0], [1, 1]) });
    });
    const found = failure(target, legible());
    const during = found.counterexample!.during;
    expect(during).toHaveLength(1);
    expect(during[0]!.from).toBeLessThan(1e-3);
    const grey = 1 - 0.5347;
    near(during[0]!.to, 1 - grey, 2e-3);
  });

  test("a card and its text fading together as a group pass", () => {
    const target = scene({ size: [200, 100], duration: 1 }, (s) => {
      s.group(
        "g",
        (g) => {
          g.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
          g.text("label", { content: "Hello", fontSize: 16, offset: [100, 50], fill: black });
        },
        { opacity: keys(time, [0, 0], [1, 1]) },
      );
    });
    passes(target, legible());
    passes(target, legible({ background: "g/bg", nodes: ["g/label"] }));
  });

  test("text fading alone over a dark card fails while partly faded", () => {
    const target = scene({ size: [200, 100], duration: 1 }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: black });
      s.text("label", { content: "Hello", fontSize: 16, offset: [100, 50], fill: white, opacity: keys(time, [0, 0], [1, 1]) });
    });
    const found = failure(target, legible());
    const during = found.counterexample!.during;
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
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: mode.match({ light: white }, { default: hex("#767676") }) });
      s.text("label", { content: "Hello", fontSize: 16, offset: [100, 50], fill: theme.match({ light: black, dark: white }) });
    });
    const found = failure(target, legible());
    expect(found.counterexample!.trace.inputs).toEqual({ theme: "dark", mode: "light" });
    expect(found.counterexample!.trace.events).toEqual([]);
    expect((found.data as { contrast: number }).contrast).toBeCloseTo(1, 5);
  });
});

describe("readableSize", () => {
  const shrinking = scene({ size: [200, 100], duration: 2 }, (s) => {
    s.group("g", (g) => g.text("t", { content: "Hi", fontSize: 20 }), { scale: keys(time, [0, [1, 1]], [2, [0.5, 0.5]]) });
  });

  test("fails once the rendered size drops under the minimum", () => {
    const found = failure(shrinking, readableSize());
    near(found.counterexample!.during[0]!.from, 1.6);
    expect(found.nodes).toEqual(["g/t"]);
    expect(found.message).toContain("12px");
  });

  test("min option", () => {
    passes(shrinking, readableSize({ min: 10 }));
    expect(failure(shrinking, readableSize({ min: 15 })).counterexample!.during[0]!.from).toBeGreaterThan(0.99);
  });
});

describe("speedLimit", () => {
  const sprint = scene({ size: [400, 100], duration: 2 }, (s) => {
    const dot = s.ellipse("dot", { size: [10, 10], offset: keys(time, [0, [0, 50]], [1, [300, 50]]) });
    return { dot };
  });

  test("fails while faster than the limit", () => {
    const found = failure(sprint, speedLimit(sprint.refs.dot, { max: 200 }));
    const during = found.counterexample!.during[0]!;
    near(during.from, (200 / 300) / 60, 1e-4);
    near(during.to, 1 + (1 - 200 / 300) / 60, 1e-4);
    expect((found.data as { speed: number }).speed).toBeCloseTo(300, 0);
  });

  test("the window is configurable and a jump fails for the whole window", () => {
    const hop = scene({ size: [400, 100], duration: 2 }, (s) => {
      s.ellipse("dot", { size: [10, 10], offset: keys(time, [0, [0, 50], easing.step], [1, [100, 50]]) });
    });
    const found = failure(hop, speedLimit("dot", { max: 1000, over: 0.05 }));
    near(found.counterexample!.during[0]!.from, 1, 1e-6);
    near(found.counterexample!.during[0]!.to, 1.05, 1e-6);
    passes(hop, speedLimit("dot", { max: 2001, over: 0.05 }));
  });

  test("passes under the limit", () => {
    passes(sprint, speedLimit(sprint.refs.dot, { max: 400 }));
  });
});

describe("always", () => {
  const toggled = scene({ size: [100, 100] }, (s) => {
    const mode = s.choice("mode", ["a", "b"]);
    const n = s.rect("n", { size: [10, 10], visible: mode.is("b") });
    return { mode, n };
  });

  test("an expression over an input and visibility", () => {
    const { mode, n } = toggled.refs;
    passes(toggled, always(or(is(mode, "a"), shown(n))));
    const found = failure(toggled, always(or(is(mode, "a"), not(shown(n)))));
    expect(found.message).toBe("condition is false");
    expect(found.guarantee).toBe("proved");
    expect(found.nodes).toEqual(["n"]);
    expect(found.counterexample!.trace.inputs).toEqual({ mode: "b" });
  });

  test("a sampled predicate keeps the frame api", () => {
    const { mode, n } = toggled.refs;
    const pass = run(toggled, sampled((f) => f.input(mode) === "a" || f.visible(n))).outcomes[0]!;
    expect(pass).toMatchObject({ status: "pass", guarantee: "sampled" });
    expect(run(toggled, sampled((f) => f.visible(n))).proved).toBe(false);
    const found = failure(toggled, sampled((f) => f.input(mode) === "a" || !f.visible(n)));
    expect(found).toMatchObject({ message: "predicate is false", guarantee: "sampled" });
    expect(found.counterexample!.trace.inputs).toEqual({ mode: "b" });
  });
});

describe("transitions", () => {
  const sliding = scene({ size: [300, 200], duration: 0 }, (s) => {
    const pos = s.choice("pos", ["left", "right"], { transition: 1 });
    const a = s.rect("a", { size: [40, 40], offset: [100, 100] });
    const b = s.rect("b", { size: [40, 40], offset: pos.match({ left: [0, 100], right: [200, 100] }) });
    return { a, b };
  });

  test("a crossing that exists only while the transition is in flight", () => {
    const found = failure(sliding, apart(sliding.refs.a, sliding.refs.b));
    const { trace, during } = found.counterexample!;
    expect(trace.inputs).toEqual({ pos: "left" });
    expect(trace.events).toMatchObject([{ kind: "choose", input: "pos", value: "right" }]);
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
      const b = s.rect("b", { size: [40, 40], offset: pos.match({ left: [0, 100], mid: [0, 200], right: [0, 300] }) });
      return { a, b };
    });
    passes(target, apart(target.refs.a, target.refs.b));
  });
});

describe("dependencies", () => {
  const wide = scene({ size: [100, 100], duration: 1 }, (s) => {
    const big = s.choice("big", Array.from({ length: 50 }, (_, i) => `v${i}`), { transition: 0.5 });
    const quiet = s.rect("quiet", { size: [10, 10], offset: keys(time, [0, [0, 0]], [1, [50, 0]]) });
    const loud = s.rect("loud", { size: big.match({ v1: [20, 20] }, { default: [10, 10] }) });
    return { quiet, loud };
  });

  const explored = (target: Scene, holds: expr.Bool) => scenarios(target.ir, new Set(expr.reads(target.ir, holds).inputs)).length;

  test("a node unaffected by a choice explores a single scenario", () => {
    const holds = shown(wide.refs.quiet);
    expect(explored(wide, holds)).toBe(1);
    expect(run(wide, always(holds)).outcomes[0]!.status).toBe("pass");
  });

  test("a node that depends on the choice explores every value", () => {
    const holds = expr.le(expr.width(wide.refs.loud), 20);
    expect(explored(wide, holds)).toBeGreaterThan(50);
    expect(run(wide, always(holds)).outcomes[0]!.status).toBe("pass");
    const seen = new Set<string>();
    run(wide, sampled((f) => (seen.add(String(f.input("big"))), true)));
    expect(seen.size).toBe(50);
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
    const found = failure(target, always(not(and(is(gate, "open"), is(deep, "y"), shown(n), not(shown(m))))));
    expect(found.counterexample!.trace.inputs).toEqual({ gate: "open", deep: "y" });
  });
});

describe("reports", () => {
  const two = crossing(0);

  test("decoded scenes can be proved", () => {
    const decoded = decodeScene(JSON.parse(JSON.stringify(encodeScene(two))));
    const report = prove(decoded, [check("apart", apart("a", "b"))]);
    expect(report.ok).toBe(false);
    expect(report.outcomes[0]!.status).toBe("fail");
  });

  test("scene checks run before extras and warnings do not flip ok", () => {
    const withCheck = scene({ size: [400, 200], duration: 2 }, (s) => {
      const a = s.rect("a", { size: [100, 100], offset: [100, 100] });
      const b = s.rect("b", { size: [100, 100], offset: keys(time, [0, [300, 100]], [2, [100, 100]]) });
      s.check("never touch", apart(a, b), { severity: "warning" });
    });
    const report = prove(withCheck, [check("on stage", onStage("a"))]);
    expect(report.outcomes.map((o) => [o.label, o.status, o.severity])).toEqual([
      ["never touch", "fail", "warning"],
      ["on stage", "pass", "error"],
    ]);
    expect(report.ok).toBe(true);
    expect(prove(withCheck, [check("strict", apart("a", "b"))]).ok).toBe(false);
  });

  test("a throwing sampled predicate is reported as a failure", () => {
    const boom: CheckSpec = sampled(() => {
      throw new Error("boom");
    });
    const outcome = prove(two, [check("boom", boom)]).outcomes[0]!;
    expect(outcome).toMatchObject({ status: "fail", message: "boom", guarantee: "sampled" });
    expect((outcome as Failed).counterexample).toBeUndefined();
  });
});

describe("performance", () => {
  const big = scene({ size: [800, 600], duration: 3 }, (s) => {
    const screen = s.choice("screen", ["a", "b", "c", "d"], { transition: 0.3, ease: easing.inOut });
    const theme = s.choice("theme", ["light", "dark"]);
    const dense = s.choice("dense", ["yes", "no"]);
    const level = s.range("level", { min: 0, max: 10, initial: 5 });
    const intro = s.span("intro", { duration: 1 });
    s.rect("bg", { size: [800, 600], offset: [400, 300], fill: theme.match({ light: white, dark: hex("#111111") }) });
    const cards = Array.from({ length: 12 }, (_, i) =>
      s.group(`card${i}`, (g) => {
        g.rect("face", { size: [100, 50], fill: theme.match({ light: hex("#f4f4f5"), dark: hex("#27272a") }), opacity: keys(intro, [0, 0], [1, 1]) });
        g.text("title", { content: screen.match({ a: "Alpha", b: "Beta" }, { default: "Other" }), fontSize: 14, fill: theme.match({ light: black, dark: white }) });
        g.rect("bar", { size: keys(level, [0, [0, 4]], [10, [90, 4]]), offset: [0, 20], fill: hex("#3b82f6") });
      }, { offset: [60 + (i % 4) * 190, 80 + Math.floor(i / 4) * 150 + 0], visible: dense.is("yes", "no") }),
    );
    cards.forEach((card, i) => {
      if (i > 0 && i < 4) s.check(`card ${i} apart`, apart(cards[i - 1]!, card));
    });
    s.check("legible", legible());
    s.check("sizes", readableSize());
    s.check("on stage", onStage(cards[0]!));
    s.check("speed", speedLimit(cards[0]!, { max: 5000 }));
    s.check("within", within("card0/bar", "size", [[0, 0], [100, 10]]));
    s.check("always", always(shown("card0")));
  });

  test("a ~40 node scene proves well under two seconds", () => {
    expect(Object.keys(big.ir.nodes).length).toBeGreaterThan(40);
    const started = performance.now();
    const report = prove(big);
    const elapsed = performance.now() - started;
    console.log(`prove took ${elapsed.toFixed(0)}ms for ${report.outcomes.length} checks`);
    expect(report.ok).toBe(true);
    expect(elapsed).toBeLessThan(2000);
  });
});
