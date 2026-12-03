import { describe, expect, test } from "bun:test";
import type { Binding, Event, Node, SceneIR, Scene, Vec } from "motionir";
import { at, clockPieces, intervals } from "motionir/query";
import { and, bool, clock, gt, lt, now, opacity, prop, says } from "motionir/prove";

const lit = <T>(value: T): Binding<T> => ({ kind: "const", value });
const linear = { kind: "linear" } as const;
const keys = <T>(clock: string, ...points: ReadonlyArray<readonly [number, T]>): Binding<T> => ({
  kind: "keys",
  clock,
  keys: points.map(([time, value]) => ({ at: time, value, ease: linear })),
});

const wrap = (ir: SceneIR): Scene => ({ ir, refs: {}, sources: {}, checks: [] });

const nodes: Readonly<Record<string, Node>> = {
  root: { kind: "group", children: ["bg", "g", "r", "grp", "hid", "label", "a", "b", "c", "d", "p1", "p2", "fade", "ghost"] },
  bg: { kind: "rect" },
  g: { kind: "group", children: ["gr"] },
  gr: { kind: "rect" },
  r: { kind: "rect" },
  grp: { kind: "group", children: ["g1", "g2"] },
  g1: { kind: "rect" },
  g2: { kind: "rect" },
  hid: { kind: "group", children: ["hc"] },
  hc: { kind: "rect" },
  label: { kind: "text", font: "sans", fontSize: 10, weight: 400 },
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
  nodes,
  bindings: {
    bg: { size: lit<Vec>([200, 100]), offset: lit<Vec>([100, 50]) },
    g: { offset: lit<Vec>([10, 20]), scale: lit<Vec>([2, 2]), opacity: lit(0.5) },
    gr: { offset: lit<Vec>([5, 0]), size: lit<Vec>([10, 10]), opacity: lit(0.5) },
    r: { offset: lit<Vec>([50, 50]), rotate: lit(90), size: lit<Vec>([20, 10]) },
    grp: { offset: lit<Vec>([60, 60]) },
    g1: { size: lit<Vec>([10, 10]), offset: lit<Vec>([-20, 0]) },
    g2: { size: lit<Vec>([10, 10]), offset: lit<Vec>([30, 0]), visible: lit(false) },
    hid: { visible: lit(false) },
    hc: { size: lit<Vec>([10, 10]) },
    label: {
      offset: lit<Vec>([100, 10]),
      content: { kind: "match", input: "lang", cases: { en: lit("hi"), fr: lit("bonjour") } },
    },
    a: { offset: lit<Vec>([20, 80]), size: lit<Vec>([20, 20]) },
    b: { offset: lit<Vec>([30, 80]), size: lit<Vec>([20, 20]) },
    c: { offset: lit<Vec>([100, 80]), size: lit<Vec>([20, 20]) },
    d: { offset: lit<Vec>([40, 80]), size: lit<Vec>([20, 20]) },
    p1: { offset: lit<Vec>([150, 50]), size: lit<Vec>([40, 40]) },
    p2: { offset: lit<Vec>([160, 50]), size: lit<Vec>([40, 40]) },
    fade: { size: lit<Vec>([10, 10]), opacity: keys("time", [0, 0], [1, 1]) },
    ghost: { size: lit<Vec>([4, 4]), opacity: keys("pos", [0, 0], [10, 1]), visible: { kind: "match", input: "mode", cases: { on: lit(true) }, default: lit(false) } },
  },
  clocks: {
    s: { kind: "span", parent: "time", start: 1, duration: 2 },
    inner: { kind: "span", parent: "s", start: 0.5, duration: 1 },
    l: { kind: "loop", parent: "time", period: 1.5 },
    ls: { kind: "loop", parent: "s", period: 0.75 },
    rs: { kind: "span", parent: "pos", start: 2, duration: 4 },
  },
  inputs: {
    lang: { kind: "choice", values: ["en", "fr"], initial: "en", transition: 0, ease: linear },
    mode: { kind: "choice", values: ["on", "off"], initial: "off", transition: 0, ease: linear },
    pos: { kind: "range", min: 0, max: 10, initial: 0 },
  },
};

const scene = wrap(ir);
const near = (box: { readonly min: Vec; readonly max: Vec } | undefined, min: Vec, max: Vec) => {
  expect(box).toBeDefined();
  expect(box!.min[0]).toBeCloseTo(min[0], 9);
  expect(box!.min[1]).toBeCloseTo(min[1], 9);
  expect(box!.max[0]).toBeCloseTo(max[0], 9);
  expect(box!.max[1]).toBeCloseTo(max[1], 9);
};

describe("matrices and bounds", () => {
  const f = at(scene, 0);

  test("local and world matrices", () => {
    expect(f.node("g").local.map((x) => x + 0)).toEqual([2, 0, 0, 2, 10, 20]);
    expect(f.node("gr").local.map((x) => x + 0)).toEqual([1, 0, 0, 1, 5, 0]);
    expect(f.node("gr").world.map((x) => x + 0)).toEqual([2, 0, 0, 2, 20, 20]);
    const r = f.node("r").local;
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
    expect(f.node("gr").localOpacity).toBe(0.5);
    expect(f.node("gr").opacity).toBe(0.25);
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
    expect(f.node({ ref: "node", id: "bg", kind: "rect" }).id).toBe("bg");
    expect(() => f.node("nope")).toThrow();
    expect(() => f.bounds("nope")).toThrow();
    expect(() => f.opacity("nope")).toThrow();
    expect(() => f.value("nope", "opacity")).toThrow();
    expect(() => f.clock("nope")).toThrow();
    expect(() => f.input("nope")).toThrow();
  });

  test("defaults and node state shape", () => {
    const s = f.node("a");
    expect(s.kind).toBe("rect");
    expect(s.fill).toEqual([0, 0, 0, 0]);
    expect(s.radius).toBe(0);
    expect(s.stroke).toEqual({ width: 0, color: [0, 0, 0, 0] });
    expect(s.content).toBeUndefined();
    expect(f.value("a", "visible")).toBe(true);
  });

  test("results are cached per frame", () => {
    expect(f.node("gr")).toBe(f.node("gr"));
  });
});

describe("text", () => {
  test("size is estimated from the current content", () => {
    const en = at(scene, 0);
    expect(en.node("label").content).toBe("hi");
    expect(en.value("label", "size")[0]).toBeCloseTo(2 * 10 * 0.56, 9);
    expect(en.value("label", "size")[1]).toBeCloseTo(12.5, 9);
    const fr = at(scene, { inputs: { lang: "fr" } });
    expect(fr.node("label").content).toBe("bonjour");
    expect(fr.value("label", "size")[0]).toBeCloseTo(7 * 10 * 0.56, 9);
    near(fr.bounds("label"), [100 - 19.6, 10 - 6.25], [100 + 19.6, 10 + 6.25]);
  });

  test("a size binding overrides the estimate", () => {
    const sized = wrap({ ...ir, bindings: { ...ir.bindings, label: { ...ir.bindings.label, size: lit<Vec>([50, 20]) } } });
    expect(at(sized, 0).value("label", "size")).toEqual([50, 20]);
  });
});

describe("overlaps, hit, shift", () => {
  const f = at(scene, 0);

  test("strict overlap, touching edges do not overlap", () => {
    expect(f.overlaps("a", "b")).toBe(true);
    expect(f.overlaps("a", "c")).toBe(false);
    expect(f.overlaps("a", "d")).toBe(false);
    expect(f.overlaps("b", "d")).toBe(true);
  });

  test("an invisible node never overlaps", () => {
    expect(f.overlaps("g2", "grp")).toBe(false);
    expect(f.overlaps("hc", "bg")).toBe(false);
  });

  test("hit testing follows paint order and skips invisible nodes", () => {
    expect(f.hit([135, 50])).toBe("p1");
    expect(f.hit([178, 50])).toBe("p2");
    expect(f.hit([165, 50])).toBe("p2");
    expect(f.hit([100, 30])).toBe("bg");
    expect(f.hit([405, 5])).toBeUndefined();
    expect(f.hit([90, 60])).toBe("bg");
  });

  test("shift moves the same trace in time", () => {
    const shifted = at(scene, 0.25).shift(0.5);
    expect(shifted.time).toBe(0.75);
    expect(shifted.value("fade", "opacity")).toBeCloseTo(0.75, 12);
    expect(shifted.trace.inputs).toEqual({});
  });
});

describe("clocks", () => {
  test("span local time", () => {
    expect(at(scene, 0.5).clock("s")).toBe(0);
    expect(at(scene, 2).clock("s")).toBe(1);
    expect(at(scene, 4).clock("s")).toBe(2);
    expect(at(scene, 2).clock("time")).toBe(2);
    expect(at(scene, 2).clock({ ref: "clock", id: "s" })).toBe(1);
  });

  test("nested spans and loops through parents", () => {
    expect(at(scene, 1.25).clock("inner")).toBe(0);
    expect(at(scene, 2).clock("inner")).toBeCloseTo(0.5, 12);
    expect(at(scene, 3).clock("inner")).toBe(1);
    expect(at(scene, 4).clock("l")).toBeCloseTo(1, 12);
    expect(at(scene, 2.5).clock("ls")).toBeCloseTo(0, 12);
    expect(at(scene, 2.2).clock("ls")).toBeCloseTo(0.45, 12);
  });

  test("range input drives clocks and keys", () => {
    expect(at(scene, 0).clock("rs")).toBe(0);
    expect(at(scene, { inputs: { pos: 5 } }).clock("rs")).toBe(3);
    expect(at(scene, { inputs: { pos: 10 } }).clock("rs")).toBe(4);
    expect(at(scene, { inputs: { pos: 5 } }).clock("pos")).toBe(5);
    expect(at(scene, { inputs: { pos: 5, mode: "on" } }).value("ghost", "opacity")).toBeCloseTo(0.5, 12);
  });

  test("clock pieces over a span", () => {
    expect(clockPieces(scene, "s", { until: 5 })).toEqual([
      { from: 0, to: 1, start: 0, end: 0 },
      { from: 1, to: 3, start: 0, end: 2 },
      { from: 3, to: 5, start: 2, end: 2 },
    ]);
  });

  test("clock pieces over a loop and nested clocks", () => {
    expect(clockPieces(scene, "l", { until: 3 })).toEqual([
      { from: 0, to: 1.5, start: 0, end: 1.5 },
      { from: 1.5, to: 3, start: 0, end: 1.5 },
    ]);
    const nested = clockPieces(scene, "inner", { until: 5 });
    expect(nested.map((p) => [p.from, p.to, p.start, p.end])).toEqual([
      [0, 1, 0, 0],
      [1, 1.5, 0, 0],
      [1.5, 2.5, 0, 1],
      [2.5, 3, 1, 1],
      [3, 5, 1, 1],
    ]);
  });

  test("clock pieces for range-driven clocks are constant and split at set events", () => {
    const events: ReadonlyArray<Event> = [{ kind: "set", at: 2, input: "pos", value: 6 }];
    expect(clockPieces(scene, "rs", { until: 4, events })).toEqual([
      { from: 0, to: 2, start: 0, end: 0 },
      { from: 2, to: 4, start: 4, end: 4 },
    ]);
  });

  test("clock pieces default to the horizon", () => {
    expect(clockPieces(scene, "time").at(-1)!.to).toBe(5);
  });
});

describe("intervals", () => {
  test("opacity crossing 0.5 is found within 1e-3", () => {
    const found = intervals(scene, gt(opacity("fade"), 0.5)).during;
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.from - 0.5)).toBeLessThan(1e-3);
    expect(found[0]!.to).toBe(5);
  });

  test("a window that opens and closes", () => {
    const found = intervals(scene, and(gt(clock("s"), 0.5), lt(clock("s"), 1.5))).during;
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.from - 1.5)).toBeLessThan(1e-3);
    expect(Math.abs(found[0]!.to - 2.5)).toBeLessThan(1e-3);
  });

  test("holds from the start and honours until", () => {
    const found = intervals(scene, lt(now, 2), { until: 3 }).during;
    expect(found).toHaveLength(1);
    expect(found[0]!.from).toBe(0);
    expect(Math.abs(found[0]!.to - 2)).toBeLessThan(1e-3);
    expect(intervals(scene, bool(false)).during).toEqual([]);
    expect(intervals(scene, bool(true), { until: 3 }).during).toEqual([{ from: 0, to: 3 }]);
  });

  test("events and inputs shape the sweep", () => {
    const events: ReadonlyArray<Event> = [{ kind: "choose", at: 1.25, input: "lang", value: "fr" }];
    const found = intervals(scene, says("label", "bonjour"), { events }).during;
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.from - 1.25)).toBeLessThan(1e-3);
    const seeded = intervals(scene, says("label", "bonjour"), { inputs: { lang: "fr" }, until: 1 }).during;
    expect(seeded).toEqual([{ from: 0, to: 1 }]);
  });

  test("range-driven keys sweep with set events", () => {
    const events: ReadonlyArray<Event> = [{ kind: "set", at: 2, input: "pos", value: 8 }];
    const found = intervals(scene, gt(prop("ghost", "opacity"), 0.5), { events, inputs: { mode: "on" } }).during;
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.from - 2)).toBeLessThan(1e-3);
  });
});
