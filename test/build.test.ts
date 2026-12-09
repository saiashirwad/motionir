import { describe, expect, test } from "bun:test";
import {
  conic,
  easing,
  hex,
  keyframes,
  linear,
  path,
  radial,
  scene,
  SceneError,
  solid,
  type ChoiceRef,
  type ClockRef,
  type Scope,
} from "motionir";

const demo = scene({ size: [480, 420], duration: 4 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.4 });
  const rows = s.stagger("rows", {
    count: 3,
    after: intro,
    duration: 0.35,
    step: 0.1,
  });
  const spin = s.loop("spin", { period: 0.9 });
  const screen = s.choice("screen", ["bag", "paying", "done"]);
  const theme = s.choice("theme", ["light", "dark"]);
  const tip = s.range("tip", { min: 0, max: 20, initial: 10 });
  const sheet = s.group(
    "sheet",
    {
      offset: keyframes(intro, [0, [16, 0], easing.out], [0.4, [0, 0]]),
      opacity: keyframes(intro, [0, 0], [0.4, 1]),
    },
    (g) => {
      const card = g.rect("bg", {
        size: [212, 48],
        radius: 10,
        fill: theme.match({ light: "#ffffff", dark: "#18181b" }),
        stroke: { width: 1, color: "#e4e4e7" },
      });
      const label = g.text("title", {
        content: screen.match({ done: "Paid" }, { default: "Pay" }),
        fontSize: 14,
      });
      g.ellipse("spinner", {
        size: [18, 18],
        rotate: keyframes(spin, [0, 0], [0.9, 360]),
        visible: screen.is("paying"),
      });
      g.rect("bar", { size: keyframes(tip, [0, [10, 4]], [20, [200, 4]]) });
      return { card, label, row: rows[0]! };
    },
  );
  const plain = s.group("plain", (g) => {
    g.rect("x", { size: [4, 4] });
  });
  return { sheet, plain, screen, theme, tip, intro, rows };
});

describe("ids and prefixing", () => {
  test("layers, clocks and params inside groups are prefixed", () => {
    expect(Object.keys(demo.ir.layers)).toEqual([
      "root",
      "sheet",
      "sheet/bg",
      "sheet/title",
      "sheet/spinner",
      "sheet/bar",
      "plain",
      "plain/x",
    ]);
    expect(Object.keys(demo.ir.clocks)).toEqual([
      "intro",
      "rows/0",
      "rows/1",
      "rows/2",
      "spin",
    ]);
    expect(Object.keys(demo.ir.params)).toEqual(["screen", "theme", "tip"]);
  });

  test("nested groups and group-scoped clocks and params", () => {
    const s = scene({ size: [10, 10] }, (r) =>
      r.group("a", (a) => {
        const c = a.span("c", { duration: 1 });
        const i = a.choice("i", ["x", "y"]);
        a.group("b", (b) => {
          b.rect("r", {
            opacity: keyframes(c, [0, 0], [1, 1]),
            visible: i.is("x"),
          });
        });
      }),
    );
    expect(Object.keys(s.ir.layers)).toEqual(["root", "a", "a/b", "a/b/r"]);
    expect(s.ir.clocks["a/c"]).toBeDefined();
    expect(s.ir.params["a/i"]).toBeDefined();
    expect(s.ir.bindings["a/b/r"]?.opacity).toEqual({
      kind: "keyframes",
      clock: "a/c",
      keyframes: [
        { at: 0, value: 0, ease: easing.linear },
        { at: 1, value: 1, ease: easing.linear },
      ],
    });
  });

  test("children follow declaration order under their groups", () => {
    expect(demo.ir.layers.root).toEqual({
      kind: "group",
      children: ["sheet", "plain"],
    });
    expect(demo.ir.layers.sheet).toEqual({
      kind: "group",
      children: ["sheet/bg", "sheet/title", "sheet/spinner", "sheet/bar"],
    });
  });
});

describe("group return rules", () => {
  test("a group returning nothing yields its layer ref", () => {
    expect(demo.refs.plain).toEqual({
      ref: "layer",
      id: "plain",
      kind: "group",
    });
  });

  test("a group returning members merges them onto its layer ref", () => {
    expect({
      ref: demo.refs.sheet.ref,
      id: demo.refs.sheet.id,
      kind: demo.refs.sheet.kind,
    }).toEqual({ ref: "layer", id: "sheet", kind: "group" });
    expect(demo.refs.sheet.card).toEqual({
      ref: "layer",
      id: "sheet/bg",
      kind: "rect",
    });
    expect(demo.refs.sheet.label.kind).toBe("text");
    expect(demo.refs.sheet.row.id).toBe("rows/0");
  });

  test("refs are typed", () => {
    const screen: ChoiceRef<"bag" | "paying" | "done"> = demo.refs.screen;
    const clock: ClockRef = demo.refs.sheet.row;
    const scope: ((s: Scope) => void) | undefined = undefined;
    expect([screen.id, clock.id, scope]).toEqual([
      "screen",
      "rows/0",
      undefined,
    ]);
  });
});

describe("sources", () => {
  const line = (needle: string) =>
    (Bun.file(import.meta.path).text() as Promise<string>).then(
      (t) => t.split("\n").findIndex((l) => l.includes(needle)) + 1,
    );

  test("point at the declaring call in this file", async () => {
    for (const [id, needle] of [
      ["intro", 's.span("intro"'],
      ["spin", 's.loop("spin"'],
      ["screen", 's.choice("screen"'],
      ["tip", 's.range("tip"'],
      ["sheet", "s.group("],
      ["sheet/bg", 'g.rect("bg"'],
      ["sheet/spinner", 'g.ellipse("spinner"'],
      ["plain/x", 'g.rect("x"'],
    ] as const) {
      const source = demo.sources[id]!;
      expect(source.file).toBe(import.meta.path);
      expect(source.line).toBe(await line(needle));
    }
  });

  test("every declaration has a source", () => {
    const ids = [
      ...Object.keys(demo.ir.layers),
      ...Object.keys(demo.ir.clocks),
      ...Object.keys(demo.ir.params),
    ];
    for (const id of ids)
      if (id !== "root") expect(demo.sources[id]).toBeDefined();
  });
});

describe("clock math", () => {
  test("after and stagger resolve to seconds", () => {
    expect(demo.ir.clocks.intro).toEqual({
      kind: "span",
      parent: "time",
      start: 0,
      duration: 0.4,
    });
    const starts = ["rows/0", "rows/1", "rows/2"].map(
      (id) => (demo.ir.clocks[id] as { start: number }).start,
    );
    expect(starts[0]).toBeCloseTo(0.4);
    expect(starts[1]).toBeCloseTo(0.5);
    expect(starts[2]).toBeCloseTo(0.6);
  });

  test("flat after with gap", () => {
    const s = scene({ size: [10, 10], duration: 3 }, (r) => {
      const a = r.span("a", { start: 1, duration: 2 });
      r.span("b", { after: a, gap: 0.5, duration: 1 });
      r.loop("l", { period: 1, parent: a });
    });
    expect(s.ir.clocks.b).toEqual({
      kind: "span",
      parent: "time",
      start: 3.5,
      duration: 1,
    });
    expect(s.ir.clocks.l).toEqual({ kind: "loop", parent: "a", period: 1 });
  });

  test("clock.started and clock.active produce exact step bindings", () => {
    expect(demo.refs.intro.started).toEqual({ kind: "const", value: true });
    expect(demo.refs.intro.active).toEqual({
      kind: "keyframes",
      clock: "time",
      keyframes: [
        { at: 0, value: true, ease: easing.step },
        { at: 0.4, value: false, ease: easing.linear },
      ],
    });
    expect(demo.refs.rows[0]!.started).toEqual({
      kind: "keyframes",
      clock: "time",
      keyframes: [
        { at: 0, value: false, ease: easing.step },
        { at: 0.4, value: true, ease: easing.linear },
      ],
    });
  });

  test("range drives keyframes directly", () => {
    expect(demo.ir.bindings["sheet/bar"]?.size).toMatchObject({
      kind: "keyframes",
      clock: "tip",
    });
  });
});

describe("match and is", () => {
  test("match builds nested const bindings", () => {
    expect(demo.ir.bindings["sheet/title"]?.content).toEqual({
      kind: "match",
      param: "screen",
      cases: { done: { kind: "const", value: "Paid" } },
      default: { kind: "const", value: "Pay" },
    });
    expect(demo.ir.bindings["sheet/bg"]?.fill).toMatchObject({
      kind: "match",
      param: "theme",
    });
  });

  test("is lists true cases and a false default", () => {
    expect(demo.ir.bindings["sheet/spinner"]?.visible).toEqual({
      kind: "match",
      param: "screen",
      cases: { paying: { kind: "const", value: true } },
      default: { kind: "const", value: false },
    });
  });

  test("match without default omits it", () => {
    const s = scene({ size: [10, 10] }, (r) => {
      const c = r.choice("c", ["a", "b"]);
      r.rect("x", { opacity: c.match({ a: 1, b: 0 }) });
    });
    expect(s.ir.bindings.x?.opacity).toEqual({
      kind: "match",
      param: "c",
      cases: { a: { kind: "const", value: 1 }, b: { kind: "const", value: 0 } },
    });
  });

  test("choice options land in the IR", () => {
    expect(demo.ir.params.screen).toEqual({
      kind: "choice",
      values: ["bag", "paying", "done"],
      initial: "bag",
    });
    expect(demo.ir.params.tip).toEqual({
      kind: "range",
      min: 0,
      max: 20,
      initial: 10,
    });
  });
});

describe("props", () => {
  test("stroke maps to strokeWidth and strokeColor, fill normalizes to Paint", () => {
    const b = demo.ir.bindings["sheet/bg"]!;
    expect(b.strokeWidth).toEqual({ kind: "const", value: 1 });
    expect(b.strokeColor).toEqual({ kind: "const", value: hex("#e4e4e7") });
    expect(b.fill).toEqual({
      kind: "match",
      param: "theme",
      cases: {
        light: { kind: "const", value: solid("#ffffff") },
        dark: { kind: "const", value: solid("#18181b") },
      },
    });
    expect(b.size).toEqual({ kind: "const", value: [212, 48] });
    expect(b.radius).toEqual({ kind: "const", value: 10 });
    expect("stroke" in b).toBe(false);
  });

  test("layer specific fields stay on the layer and text bakes metrics", () => {
    const s = scene({ size: [10, 10] }, (r) => {
      r.text("t", { content: "A A" });
      r.path("p", {
        points: [
          [0, 0],
          [1, 1],
        ],
        closed: true,
      });
      r.image("i", { src: "a.png" });
    });
    expect(s.ir.layers.t).toEqual({
      kind: "text",
      font: "Inter",
      fontSize: 16,
      weight: 400,
      anchor: "middle",
      baseline: 5.8203125,
      metrics: {
        "A A": { min: [-13.2890625, -9.6796875], max: [13.2890625, 9.6796875] },
      },
    });
    expect(s.ir.layers.p).toEqual({ kind: "path" });
    expect(s.ir.bindings.p).toEqual({
      segments: {
        kind: "const",
        value: [
          { kind: "move", to: [0, 0] },
          { kind: "line", to: [1, 1] },
          { kind: "close" },
        ],
      },
    });
    expect(s.ir.layers.i).toEqual({ kind: "image", src: "a.png" });
    expect(s.ir.bindings.t).toEqual({
      content: { kind: "const", value: "A A" },
    });
  });

  test("path builder compiles quad and arc to exact cubics", () => {
    const curved = path().move([0, 0]).quad([5, 10], [10, 0]).close();
    expect(curved.segments).toHaveLength(3);
    expect(curved.segments[0]).toEqual({ kind: "move", to: [0, 0] });
    expect(curved.segments[1]?.kind).toBe("cubic");
    if (curved.segments[1]?.kind === "cubic") {
      expect(curved.segments[1].c1[0]).toBeCloseTo(10 / 3, 12);
      expect(curved.segments[1].c1[1]).toBeCloseTo(20 / 3, 12);
      expect(curved.segments[1].c2[0]).toBeCloseTo(20 / 3, 12);
      expect(curved.segments[1].c2[1]).toBeCloseTo(20 / 3, 12);
      expect(curved.segments[1].to).toEqual([10, 0]);
    }
    expect(curved.segments[2]).toEqual({ kind: "close" });
    const arc = path().arc([0, 0], 10, -90, 180);
    expect(arc.segments[0]?.kind).toBe("move");
    if (arc.segments[0]?.kind === "move") {
      expect(arc.segments[0].to[0]).toBeCloseTo(0, 12);
      expect(arc.segments[0].to[1]).toBeCloseTo(-10, 12);
    }
    expect(arc.segments.filter((seg) => seg.kind === "cubic")).toHaveLength(3);
  });

  test("clip container and gradient paints compile cleanly", () => {
    const s = scene({ size: [100, 100] }, (r) => {
      const card = r.group(
        "card",
        { clip: { shape: "rect", size: [80, 60], radius: 8 } },
        (g) => {
          const bg = g.rect("bg", {
            size: [80, 60],
            fill: linear(
              [0, 0],
              [1, 1],
              [
                [0, "#111"],
                [1, "#333"],
              ],
            ),
          });
          const halo = g.ellipse("halo", {
            size: [40, 40],
            fill: radial([0.5, 0.5], 0.5, [
              [0, "#fff"],
              [1, "#0000"],
            ]),
          });
          const dial = g.ellipse("dial", {
            size: [20, 20],
            fill: conic([0.5, 0.5], 0, [
              [0, "#f00"],
              [1, "#00f"],
            ]),
          });
          return { bg, halo, dial };
        },
      );
      return { card };
    });
    expect(s.ir.layers.card).toEqual({
      kind: "group",
      clip: { kind: "rect" },
      children: ["card/bg", "card/halo", "card/dial"],
    });
    expect(s.refs.card.ref).toBe("layer");
    expect(s.refs.card.kind).toBe("group");
    expect(s.refs.card.bg.id).toBe("card/bg");
    expect(s.ir.bindings["card/bg"]?.fill).toMatchObject({
      kind: "const",
      value: { kind: "linear" },
    });
    expect(s.ir.bindings["card/halo"]?.fill).toMatchObject({
      kind: "const",
      value: { kind: "radial" },
    });
    expect(s.ir.bindings["card/dial"]?.fill).toMatchObject({
      kind: "const",
      value: { kind: "conic" },
    });
  });

  test("hex parses short and long forms", () => {
    expect(hex("#fff")).toEqual([1, 1, 1, 1]);
    expect(hex("#00000080")[3]).toBeCloseTo(128 / 255);
  });
});

describe("errors", () => {
  const issues = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      expect(e).toBeInstanceOf(SceneError);
      return (e as SceneError).issues;
    }
    throw new Error("did not throw");
  };

  test("redeclared id", () => {
    expect(
      issues(() =>
        scene({ size: [1, 1] }, (s) => {
          s.rect("a");
          s.ellipse("a");
        }),
      ),
    ).toEqual([{ path: "layers.a", message: "a is declared twice" }]);
  });

  test("id shared across tables", () => {
    expect(
      issues(() =>
        scene({ size: [1, 1] }, (s) => {
          s.rect("a");
          s.loop("a", { period: 1 });
        }),
      )[0]?.path,
    ).toBe("clocks.a");
  });

  test("root id is taken", () => {
    expect(
      issues(() =>
        scene({ size: [1, 1] }, (s) => {
          s.rect("root");
        }),
      )[0]?.path,
    ).toBe("layers.root");
  });

  test("group return key collision with LayerRef", () => {
    expect(
      issues(() =>
        scene({ size: [1, 1] }, (s) => s.group("g", () => ({ id: "oops" }))),
      )[0]?.path,
    ).toBe("layers.g");
  });

  test("span specifying both start and after", () => {
    const out = issues(() =>
      scene({ size: [1, 1] }, (s) => {
        const a = s.span("a", { duration: 1 });
        s.span("b", { start: 1, after: a, duration: 1 });
      }),
    );
    expect(out[0]?.path).toBe("clocks.b");
  });

  test("after referencing a clock with another parent", () => {
    const out = issues(() =>
      scene({ size: [1, 1] }, (s) => {
        const l = s.loop("l", { period: 1 });
        const a = s.span("a", { duration: 1, parent: l });
        s.span("b", { after: a, duration: 1 });
      }),
    );
    expect(out[0]?.path).toBe("clocks.b");
  });

  test("after referencing a loop or unknown clock", () => {
    const out = issues(() =>
      scene({ size: [1, 1] }, (s) => {
        const l = s.loop("l", { period: 1 });
        s.span("b", { after: l, duration: 1 });
      }),
    );
    expect(out[0]?.path).toBe("clocks.b");
  });

  test("validation issues surface", () => {
    expect(issues(() => scene({ size: [0, 5] }, () => undefined))[0]).toEqual({
      path: "size",
      message: "size must be two positive finite numbers",
    });
    expect(
      issues(() =>
        scene({ size: [1, 1] }, (s) => {
          s.loop("l", { period: 0 });
        }),
      )[0]?.path,
    ).toBe("clocks.l");
    expect(
      issues(() =>
        scene({ size: [1, 1] }, (s) => {
          const c = s.span("c", { duration: 1 });
          s.rect("r", { opacity: keyframes(c, [1, 1], [0, 0]) });
        }),
      )[0]?.message,
    ).toBe("keyframes must be sorted by at");
    expect(
      issues(() =>
        scene({ size: [1, 1] }, (s) => {
          s.choice("c", ["a", "a"]);
        }),
      )[0]?.path,
    ).toBe("params.c");
  });

  test("hex rejects malformed inputs with SceneError", () => {
    for (const bad of [
      "",
      "#",
      "#12",
      "#12345",
      "#1234567",
      "#123456789",
      "red",
      "fff",
      "##fff",
      "#gggggg",
    ]) {
      expect(issues(() => hex(bad))[0]?.path).toBe("color");
    }
    expect(hex("#0f8f")).toEqual([0, 1, 0x88 / 255, 1]);
  });

  test("empty fonts with text throws SceneError", () => {
    expect(
      issues(() =>
        scene({ size: [200, 100], fonts: [] }, (s) => {
          s.text("t", { content: "" });
        }),
      )[0]?.path,
    ).toBe("layers.t");
  });
});

describe("result", () => {
  test("scene and ir are frozen", () => {
    expect(Object.isFrozen(demo)).toBe(true);
    expect(Object.isFrozen(demo.ir)).toBe(true);
    expect(Object.isFrozen(demo.ir.layers.root)).toBe(true);
  });

  test("ir survives a JSON round trip unchanged", () => {
    expect(JSON.parse(JSON.stringify(demo.ir))).toEqual(demo.ir);
  });

  test("scene.layer looks up nested layers by slash path and throws on unknown ids", () => {
    const s = scene({ size: [200, 100] }, (r) => {
      r.group("a", (g) => {
        g.group("b", (inner) => {
          inner.rect("c", { size: [20, 10], offset: [50, 50] });
        });
      });
    });
    expect(s.layer("a")).toEqual({ ref: "layer", id: "a", kind: "group" });
    expect(s.layer("a/b/c")).toEqual({
      ref: "layer",
      id: "a/b/c",
      kind: "rect",
    });
    expect(Object.isFrozen(s.layer("a/b/c"))).toBe(true);
    let caught: unknown;
    try {
      s.layer("a/b/missing");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SceneError);
    expect((caught as SceneError).issues).toEqual([
      { path: "layers.a/b/missing", message: "unknown layer a/b/missing" },
    ]);
  });
});
