import { describe, expect, test } from "bun:test";
import {
  keyframes as kf,
  linear as linearPaint,
  path,
  scene,
  solid,
  time,
  type Binding,
  type Event,
  type Layer,
  type SceneIR,
  type Vec,
} from "motionir";
import {
  and,
  apart,
  clock,
  inside,
  now,
  onStage,
  opacity,
  prop,
  says,
} from "motionir/expr";
import { validateIR } from "motionir/ir";
import { at, intervals, track } from "motionir/query";

const lit = <T>(value: T): Binding<T> => ({ kind: "const", value });
const linearEase = { kind: "linear" } as const;
const makeKeys = <T>(
  clockId: string,
  ...points: ReadonlyArray<readonly [number, T]>
): Binding<T> => ({
  kind: "keyframes",
  clock: clockId,
  keyframes: points.map(([t, value]) => ({ at: t, value, ease: linearEase })),
});

const layers: Readonly<Record<string, Layer>> = {
  root: {
    kind: "group",
    children: [
      "bg",
      "g",
      "r",
      "grp",
      "hid",
      "label",
      "a",
      "b",
      "c",
      "d",
      "p1",
      "p2",
      "fade",
      "ghost",
    ],
  },
  bg: { kind: "rect" },
  g: { kind: "group", children: ["gr"] },
  gr: { kind: "rect" },
  r: { kind: "rect" },
  grp: { kind: "group", children: ["g1", "g2"] },
  g1: { kind: "rect" },
  g2: { kind: "rect" },
  hid: { kind: "group", children: ["hc"] },
  hc: { kind: "rect" },
  label: {
    kind: "text",
    font: "sans",
    fontSize: 10,
    weight: 400,
    metrics: {
      hi: { min: [0, -6], max: [11, 6] },
      bonjour: { min: [-2, -6], max: [40, 7] },
    },
  },
  a: { kind: "rect" },
  b: { kind: "rect" },
  c: { kind: "rect" },
  d: { kind: "rect" },
  p1: { kind: "rect" },
  p2: { kind: "rect" },
  fade: { kind: "rect" },
  ghost: { kind: "ellipse" },
};

const ir: SceneIR = {
  size: [200, 100],
  duration: 5,
  root: "root",
  layers,
  bindings: {
    bg: { size: lit<Vec>([200, 100]), offset: lit<Vec>([100, 50]) },
    g: {
      offset: lit<Vec>([10, 20]),
      scale: lit<Vec>([2, 2]),
      opacity: lit(0.5),
    },
    gr: {
      offset: lit<Vec>([5, 0]),
      size: lit<Vec>([10, 10]),
      opacity: lit(0.5),
    },
    r: {
      offset: lit<Vec>([50, 50]),
      rotate: lit(90),
      size: lit<Vec>([20, 10]),
    },
    grp: { offset: lit<Vec>([60, 60]) },
    g1: { size: lit<Vec>([10, 10]), offset: lit<Vec>([-20, 0]) },
    g2: {
      size: lit<Vec>([10, 10]),
      offset: lit<Vec>([30, 0]),
      visible: lit(false),
    },
    hid: { visible: lit(false) },
    hc: { size: lit<Vec>([10, 10]) },
    label: {
      offset: lit<Vec>([100, 10]),
      content: {
        kind: "match",
        param: "lang",
        cases: { en: lit("hi"), fr: lit("bonjour") },
      },
    },
    a: { offset: lit<Vec>([20, 80]), size: lit<Vec>([20, 20]) },
    b: { offset: lit<Vec>([30, 80]), size: lit<Vec>([20, 20]) },
    c: { offset: lit<Vec>([100, 80]), size: lit<Vec>([20, 20]) },
    d: { offset: lit<Vec>([40, 80]), size: lit<Vec>([20, 20]) },
    p1: { offset: lit<Vec>([150, 50]), size: lit<Vec>([40, 40]) },
    p2: { offset: lit<Vec>([160, 50]), size: lit<Vec>([40, 40]) },
    fade: {
      size: lit<Vec>([10, 10]),
      opacity: makeKeys("time", [0, 0], [1, 1]),
    },
    ghost: {
      size: lit<Vec>([4, 4]),
      opacity: makeKeys("pos", [0, 0], [10, 1]),
      visible: {
        kind: "match",
        param: "mode",
        cases: { on: lit(true) },
        default: lit(false),
      },
    },
  },
  clocks: {
    s: { kind: "span", parent: "time", start: 1, duration: 2 },
    inner: { kind: "span", parent: "s", start: 0.5, duration: 1 },
    l: { kind: "loop", parent: "time", period: 1.5 },
    ls: { kind: "loop", parent: "s", period: 0.75 },
    rs: { kind: "span", parent: "pos", start: 2, duration: 4 },
  },
  params: {
    lang: {
      kind: "choice",
      values: ["en", "fr"],
      initial: "en",
      transition: 0,
      ease: linearEase,
    },
    mode: {
      kind: "choice",
      values: ["on", "off"],
      initial: "off",
      transition: 0,
      ease: linearEase,
    },
    pos: { kind: "range", min: 0, max: 10, initial: 0 },
  },
};

const near = (
  box: { readonly min: Vec; readonly max: Vec } | undefined,
  min: Vec,
  max: Vec,
) => {
  expect(box).toBeDefined();
  expect(box!.min[0]).toBeCloseTo(min[0], 9);
  expect(box!.min[1]).toBeCloseTo(min[1], 9);
  expect(box!.max[0]).toBeCloseTo(max[0], 9);
  expect(box!.max[1]).toBeCloseTo(max[1], 9);
};

describe("matrices and bounds", () => {
  const f = at(ir, 0);

  test("local and world matrices", () => {
    expect(f.layer("g").local.map((x) => x + 0)).toEqual([2, 0, 0, 2, 10, 20]);
    expect(f.layer("gr").local.map((x) => x + 0)).toEqual([1, 0, 0, 1, 5, 0]);
    expect(f.layer("gr").world.map((x) => x + 0)).toEqual([2, 0, 0, 2, 20, 20]);
    const r = f.layer("r").local;
    expect(r[0]).toBeCloseTo(0, 12);
    expect(r[1]).toBeCloseTo(1, 12);
    expect(r[2]).toBeCloseTo(-1, 12);
  });

  test("bounds follow the world transform", () => {
    near(f.bounds("bg"), [0, 0], [200, 100]);
    near(f.bounds("gr"), [10, 10], [30, 30]);
    near(f.bounds("r"), [45, 40], [55, 60]);
  });

  test("local and world opacity", () => {
    expect(f.layer("gr").localOpacity).toBe(0.5);
    expect(f.layer("gr").opacity).toBe(0.25);
    expect(f.opacity("gr")).toBe(0.25);
    expect(f.opacity("bg")).toBe(1);
  });

  test("group bounds ignore invisible children", () => {
    near(f.bounds("grp"), [35, 55], [45, 65]);
    expect(f.visible("g2")).toBe(false);
  });

  test("a group of only invisible children has no bounds", () => {
    expect(f.visible("hid")).toBe(false);
    expect(f.visible("hc")).toBe(false);
    expect(f.bounds("hid")).toBeUndefined();
  });

  test("accessors accept refs and ids, unknown ids throw", () => {
    expect(f.layer({ ref: "layer", id: "bg", kind: "rect" }).id).toBe("bg");
    expect(() => f.layer("nope")).toThrow();
    expect(() => f.bounds("nope")).toThrow();
    expect(() => f.opacity("nope")).toThrow();
    expect(() => f.value("nope", "opacity")).toThrow();
    expect(() => f.clock("nope")).toThrow();
    expect(() => f.param("nope")).toThrow();
  });

  test("defaults and layer state shape", () => {
    const s = f.layer("a");
    expect(s.kind).toBe("rect");
    expect(s.fill).toEqual(solid([0, 0, 0, 0]));
    expect(s.radius).toBe(0);
    expect(s.stroke).toEqual({ width: 0, color: [0, 0, 0, 0] });
    expect(s.content).toBeUndefined();
    expect(f.value("a", "visible")).toBe(true);
  });

  test("results are cached per frame", () => {
    expect(f.layer("gr")).toBe(f.layer("gr"));
  });
});

describe("text, paths, clips and gradients", () => {
  test("size and bounds follow the metrics box of the current content", () => {
    const en = at(ir, 0);
    expect(en.layer("label").content).toBe("hi");
    expect(en.value("label", "size")).toEqual([11, 12]);
    near(en.bounds("label"), [100, 4], [111, 16]);
    const fr = at(ir, { params: { lang: "fr" } });
    expect(fr.layer("label").content).toBe("bonjour");
    expect(fr.value("label", "size")).toEqual([42, 13]);
    near(fr.bounds("label"), [98, 4], [140, 17]);
  });

  test("CJK characters use wide metrics and custom measureText overrides estimates", () => {
    const cjk = scene({ size: [200, 100] }, (s) => {
      const jp = s.text("jp", {
        content: "分析",
        fontSize: 20,
        offset: [100, 50],
      });
      return { jp };
    });
    expect(at(cjk, 0).value(cjk.refs.jp, "size")[0]).toBeCloseTo(40, 9);
    const custom = scene(
      { size: [200, 100], measureText: (text) => [text.length * 15, 30] },
      (s) => {
        const t = s.text("t", {
          content: "hi",
          fontSize: 10,
          offset: [100, 50],
        });
        return { t };
      },
    );
    expect(at(custom, 0).value(custom.refs.t, "size")).toEqual([30, 30]);
  });

  test("a text layer rejects a size binding", () => {
    const sized: SceneIR = {
      ...ir,
      bindings: {
        ...ir.bindings,
        label: { ...ir.bindings.label, size: lit<Vec>([50, 20]) },
      },
    };
    expect(validateIR(sized)).toEqual([
      {
        path: "bindings.label.size",
        message: "a text layer's size comes from its metrics",
      },
    ]);
  });

  test("clip layer clips child bounds and hit testing", () => {
    const clipped = scene({ size: [200, 100] }, (s) => {
      const back = s.rect("back", { size: [200, 100], offset: [100, 50] });
      const win = s.clip(
        "win",
        { shape: "rect", size: [40, 40], offset: [100, 50] },
        (g) => {
          const wide = g.rect("wide", { size: [120, 20], offset: [0, 0] });
          return { wide };
        },
      );
      return { back, win };
    });
    const f = at(clipped, 0);
    near(f.bounds(clipped.refs.win.wide), [80, 40], [120, 60]);
    expect(f.hit([100, 50])).toBe("win/wide");
    expect(f.hit([130, 50])).toBe("back");
  });

  test("curved path computes tight cubic bezier bounds", () => {
    const curved = scene({ size: [100, 100] }, (s) => {
      const arc = s.path("arc", {
        segments: path().arc([0, 0], 10, -90, 90),
        offset: [50, 50],
      });
      return { arc };
    });
    const b = at(curved, 0).bounds(curved.refs.arc)!;
    expect(b.min[0]).toBeCloseTo(50, 2);
    expect(b.max[0]).toBeCloseTo(60, 2);
    expect(b.min[1]).toBeCloseTo(40, 2);
    expect(b.max[1]).toBeCloseTo(60, 2);
  });

  test("gradient paints interpolate smoothly between solid and linear", () => {
    const grad = scene({ size: [100, 100], duration: 1 }, (s) => {
      const box = s.rect("box", {
        size: [100, 100],
        fill: kf(
          time,
          [0, "#000000"],
          [
            1,
            linearPaint(
              [0, 0],
              [1, 0],
              [
                [0, "#ffffff"],
                [1, "#000000"],
              ],
            ),
          ],
        ),
      });
      return { box };
    });
    const mid = at(grad, 0.5).value(grad.refs.box, "fill");
    expect(mid.kind).toBe("linear");
    if (mid.kind === "linear") {
      expect(mid.stops[0]![1][0]).toBeCloseTo(0.5, 6);
      expect(mid.stops[1]![1][0]).toBeCloseTo(0, 6);
    }
  });
});

describe("overlaps, hit, holds", () => {
  const f = at(ir, 0);

  test("strict overlap, touching edges do not overlap", () => {
    expect(f.overlaps("a", "b")).toBe(true);
    expect(f.overlaps("a", "c")).toBe(false);
    expect(f.overlaps("a", "d")).toBe(false);
    expect(f.overlaps("b", "d")).toBe(true);
  });

  test("an invisible layer never overlaps", () => {
    expect(f.overlaps("g2", "grp")).toBe(false);
    expect(f.overlaps("hc", "bg")).toBe(false);
  });

  test("hit testing follows paint order and skips invisible layers", () => {
    expect(f.hit([135, 50])).toBe("p1");
    expect(f.hit([178, 50])).toBe("p2");
    expect(f.hit([165, 50])).toBe("p2");
    expect(f.hit([100, 30])).toBe("bg");
    expect(f.hit([405, 5])).toBeUndefined();
    expect(f.hit([90, 60])).toBe("bg");
  });

  test("frame.holds evaluates both Bool expressions and Rules", () => {
    expect(f.holds(onStage("bg"))).toBe(true);
    expect(f.holds(inside("gr", "bg"))).toBe(true);
    expect(f.holds(apart("a", "b"))).toBe(false);
    expect(f.holds(apart("a", "c"))).toBe(true);
    expect(at(ir, 0.75).holds(opacity("fade").ge(0.5))).toBe(true);
  });
});

describe("clocks", () => {
  test("span local time", () => {
    expect(at(ir, 0.5).clock("s")).toBe(0);
    expect(at(ir, 2).clock("s")).toBe(1);
    expect(at(ir, 4).clock("s")).toBe(2);
    expect(at(ir, 2).clock("time")).toBe(2);
    expect(
      at(ir, 2).clock({
        ref: "clock",
        id: "s",
        started: lit(true),
        active: lit(true),
      }),
    ).toBe(1);
  });

  test("nested spans and loops through parents", () => {
    expect(at(ir, 1.25).clock("inner")).toBe(0);
    expect(at(ir, 2).clock("inner")).toBeCloseTo(0.5, 12);
    expect(at(ir, 3).clock("inner")).toBe(1);
    expect(at(ir, 4).clock("l")).toBeCloseTo(1, 12);
    expect(at(ir, 2.5).clock("ls")).toBeCloseTo(0, 12);
    expect(at(ir, 2.2).clock("ls")).toBeCloseTo(0.45, 12);
  });

  test("range param drives clocks and keyframes", () => {
    expect(at(ir, 0).clock("rs")).toBe(0);
    expect(at(ir, { params: { pos: 5 } }).clock("rs")).toBe(3);
    expect(at(ir, { params: { pos: 10 } }).clock("rs")).toBe(4);
    expect(at(ir, { params: { pos: 5 } }).clock("pos")).toBe(5);
    expect(
      at(ir, { params: { pos: 5, mode: "on" } }).value("ghost", "opacity"),
    ).toBeCloseTo(0.5, 12);
  });

  test("track over a span", () => {
    const found = track(ir, "s", { until: 5 });
    expect(found.exact).toBe(true);
    expect(found.segments.map((p) => [p.from, p.to, p.start, p.end])).toEqual([
      [0, 1, 0, 0],
      [1, 3, 0, 2],
      [3, 5, 2, 2],
    ]);
    expect(found.at(2)).toBe(1);
  });

  test("track over a loop and nested clocks", () => {
    expect(
      track(ir, "l", { until: 3 }).segments.map((p) => [
        p.from,
        p.to,
        p.start,
        p.end,
      ]),
    ).toEqual([
      [0, 1.5, 0, 1.5],
      [1.5, 3, 0, 1.5],
    ]);
    const nested = track(ir, "inner", { until: 5 });
    expect(nested.segments.map((p) => [p.from, p.to, p.start, p.end])).toEqual([
      [0, 1, 0, 0],
      [1, 1.5, 0, 0],
      [1.5, 2.5, 0, 1],
      [2.5, 3, 1, 1],
      [3, 5, 1, 1],
    ]);
  });

  test("track for range-driven clocks splits at set events", () => {
    const events: ReadonlyArray<Event> = [
      { kind: "set", at: 2, param: "pos", value: 6 },
    ];
    expect(
      track(ir, "rs", { until: 4, events }).segments.map((p) => [
        p.from,
        p.to,
        p.start,
        p.end,
      ]),
    ).toEqual([
      [0, 2, 0, 0],
      [2, 4, 4, 4],
    ]);
  });

  test("track defaults to the horizon", () => {
    expect(track(ir, "time").segments.at(-1)!.to).toBe(5);
  });
});

describe("intervals", () => {
  test("opacity crossing 0.5 is found within 1e-3", () => {
    const found = intervals(ir, opacity("fade").gt(0.5)).during;
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.from - 0.5)).toBeLessThan(1e-3);
    expect(found[0]!.to).toBe(5);
  });

  test("a window that opens and closes", () => {
    const found = intervals(
      ir,
      and(clock("s").gt(0.5), clock("s").lt(1.5)),
    ).during;
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.from - 1.5)).toBeLessThan(1e-3);
    expect(Math.abs(found[0]!.to - 2.5)).toBeLessThan(1e-3);
  });

  test("holds from the start and honours until", () => {
    const found = intervals(ir, now.lt(2), { until: 3 }).during;
    expect(found).toHaveLength(1);
    expect(found[0]!.from).toBe(0);
    expect(Math.abs(found[0]!.to - 2)).toBeLessThan(1e-3);
    expect(intervals(ir, now.lt(-1)).during).toEqual([]);
    expect(intervals(ir, onStage("bg"), { until: 3 }).during).toEqual([
      { from: 0, to: 3 },
    ]);
  });

  test("events and params shape the sweep", () => {
    const events: ReadonlyArray<Event> = [
      { kind: "choose", at: 1.25, param: "lang", value: "fr" },
    ];
    const found = intervals(ir, says("label", "bonjour"), { events }).during;
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.from - 1.25)).toBeLessThan(1e-3);
    const seeded = intervals(ir, says("label", "bonjour"), {
      params: { lang: "fr" },
      until: 1,
    }).during;
    expect(seeded).toEqual([{ from: 0, to: 1 }]);
  });

  test("range-driven keyframes sweep with set events", () => {
    const events: ReadonlyArray<Event> = [
      { kind: "set", at: 2, param: "pos", value: 8 },
    ];
    const found = intervals(ir, prop("ghost", "opacity").gt(0.5), {
      events,
      params: { mode: "on" },
    }).during;
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.from - 2)).toBeLessThan(1e-3);
  });
});
