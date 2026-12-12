import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import {
  add,
  easing,
  format,
  hex,
  keyframes,
  match,
  path,
  scene,
  SceneError,
  time,
  type SceneIR,
} from "motionir";
import { decodeIR } from "@motionir/effect/schema";
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import { validateIR } from "motionir/ir";
import { at, track } from "motionir/query";

describe("per-channel and additive bindings", () => {
  test("a held axis preserves the opposite axis's cubic curve across targets", () => {
    const target = scene({ size: [200, 200], duration: 1 }, (s) => {
      const slide = keyframes(time, [0, 20, easing.out], [1, 180]);
      s.rect("x", { size: [10, 10], offset: [slide, 80] });
      s.rect("y", { size: [10, 10], offset: [90, slide] });
      s.rect("reference", {
        size: [10, 10],
        offset: keyframes(time, [0, [20, 20], easing.out], [1, [180, 180]]),
      });
    });
    for (const id of ["x", "y"]) {
      expect(track(target, id, "offset").segments).toMatchObject([
        { exact: true, ease: easing.out },
      ]);
    }
    const frame = at(target, 0.37);
    const [x, y] = frame.value("reference", "offset");
    expect(frame.value("x", "offset")).toEqual([x, 80]);
    expect(frame.value("y", "offset")).toEqual([90, y]);
    for (const { report } of [emitSvg(target), emitLottie(target)]) {
      expect(report.counts.baked).toBe(0);
      expect(report.ok).toBe(true);
    }
  });

  test("per-channel offset combines independent range params", () => {
    const s = scene({ size: [400, 300], duration: 1 }, (sc) => {
      const lookX = sc.range("lookX", { min: -1, max: 1, initial: 0 });
      const lookY = sc.range("lookY", { min: -1, max: 1, initial: 0 });
      const eye = sc.ellipse("eye", {
        size: [20, 20],
        fill: hex("#111"),
        offset: [
          keyframes(lookX, [-1, 180], [1, 220]),
          keyframes(lookY, [-1, 130], [1, 170]),
        ],
      });
      return { eye };
    });

    expect(s.ir.bindings.eye?.offset?.kind).toBe("vec");
    expect(
      at(s, { time: 0, params: { lookX: 0, lookY: 0 } }).value("eye", "offset"),
    ).toEqual([200, 150]);
    expect(
      at(s, { time: 0, params: { lookX: 1, lookY: -1 } }).value(
        "eye",
        "offset",
      ),
    ).toEqual([220, 130]);
    expect(
      at(s, { time: 0, params: { lookX: -0.5, lookY: 0.5 } }).value(
        "eye",
        "offset",
      ),
    ).toEqual([190, 160]);
  });

  test("per-channel tuple with constant channel folds pure constants", () => {
    const s = scene({ size: [200, 200], duration: 1 }, (sc) => {
      const a = sc.rect("a", { offset: [10, 20], size: [40, 40] });
      const b = sc.rect("b", {
        offset: [keyframes(time, [0, 0], [1, 100]), 50],
        size: [40, 40],
      });
      return { a, b };
    });

    expect(s.ir.bindings.a?.offset).toEqual({ kind: "const", value: [10, 20] });
    expect(s.ir.bindings.b?.offset?.kind).toBe("vec");
    expect(at(s, 0.5).value("b", "offset")).toEqual([50, 50]);
  });

  test("add combines Vec bindings from different clocks and easings", () => {
    const s = scene({ size: [400, 300], duration: 2 }, (sc) => {
      const hop = sc.loop("hop", { period: 1 });
      const glance = sc.span("glance", { start: 0, duration: 2 });
      const box = sc.rect("box", {
        size: [40, 40],
        fill: hex("#3b82f6"),
        offset: add(
          [200, 150],
          keyframes(
            hop,
            [0, [0, 0], easing.out],
            [0.5, [0, -40], easing.in],
            [1, [0, 0]],
          ),
          keyframes(glance, [0, [-30, 0]], [2, [30, 0]]),
        ),
      });
      return { box };
    });

    expect(s.ir.bindings.box?.offset?.kind).toBe("add");
    const t0 = at(s, 0).value("box", "offset");
    const t05 = at(s, 0.5).value("box", "offset");
    const t1 = at(s, 1).value("box", "offset");
    const t15 = at(s, 1.5).value("box", "offset");
    expect(t0[0]).toBeCloseTo(170, 6);
    expect(t0[1]).toBeCloseTo(150, 6);
    expect(t05[0]).toBeCloseTo(185, 6);
    expect(t05[1]).toBeCloseTo(110, 6);
    expect(t1[0]).toBeCloseTo(200, 6);
    expect(t1[1]).toBeCloseTo(150, 6);
    expect(t15[0]).toBeCloseTo(215, 6);
    expect(t15[1]).toBeCloseTo(110, 6);

    const curve = track(s, "box", "offset");
    expect(curve.at(0.25)[0]).toBeCloseTo(177.5, 6);
    expect(curve.at(0.25)[1]).toBeLessThan(130);

    const svg = emitSvg(s);
    expect(svg.output).toContain("<animateTransform");
    const lottie = emitLottie(s);
    expect(lottie.output.layers.length).toBeGreaterThan(0);
  });

  test("synchronized sums retain cubic timing while independent easings require sampling", () => {
    for (const vertical of [easing.inOut, easing.out]) {
      const shot = scene({ size: [320, 240], duration: 1 }, (s) => {
        s.ellipse("ball", {
          size: [30, 30],
          offset: add(
            [30, 40],
            keyframes(time, [0, [0, 0], easing.inOut], [1, [220, 0]]),
            keyframes(time, [0, [0, 0], { ...vertical }], [1, [0, 130]]),
          ),
          rotate: add(20, keyframes(time, [0, 0, easing.inOut], [1, 60])),
        });
      });
      const reference = scene({ size: [320, 240], duration: 1 }, (s) => {
        s.ellipse("reference", {
          size: [30, 30],
          offset: [
            keyframes(time, [0, 30, easing.inOut], [1, 250]),
            keyframes(time, [0, 40, vertical], [1, 170]),
          ],
        });
      });
      const aligned = vertical === easing.inOut;
      const offset = track(shot, "ball", "offset");
      expect(offset.exact).toBe(aligned);
      expect(track(shot, "ball", "rotate").segments).toMatchObject([
        { exact: true, start: 20, end: 80, ease: easing.inOut },
      ]);
      for (const t of [0, 0.12, 0.375, 0.58, 0.93, 1]) {
        const [x, y] = at(reference, t).value("reference", "offset");
        expect(offset.at(t)[0]).toBeCloseTo(x, 8);
        expect(offset.at(t)[1]).toBeCloseTo(y, 8);
      }
      for (const { report } of [emitSvg(shot), emitLottie(shot)]) {
        expect(report.counts.baked).toBe(aligned ? 0 : 1);
        if (!aligned)
          expect(report.notes).toContainEqual(
            expect.objectContaining({
              layer: "ball",
              property: "offset",
              handling: "baked",
            }),
          );
      }
    }
  });

  test("add combines scalar bindings and folds constants", () => {
    const s = scene({ size: [200, 200], duration: 1 }, (sc) => {
      const wobble = sc.loop("wobble", { period: 0.5 });
      const r = sc.rect("r", {
        size: [40, 40],
        offset: [100, 100],
        rotate: add(
          10,
          5,
          keyframes(wobble, [0, -5], [0.25, 5], [0.5, -5]),
          keyframes(time, [0, 0], [1, 20]),
        ),
      });
      const folded = sc.rect("folded", {
        size: [20, 20],
        rotate: add(10, 20, 15),
      });
      return { r, folded };
    });

    expect(s.ir.bindings.folded?.rotate).toEqual({ kind: "const", value: 45 });
    expect(at(s, 0).value("r", "rotate")).toBeCloseTo(10, 6);
    expect(at(s, 0.25).value("r", "rotate")).toBeCloseTo(25, 6);
    expect(at(s, 0.5).value("r", "rotate")).toBeCloseTo(20, 6);
  });

  test("works inside stack layout and round-trips through effect schema", async () => {
    const s = scene({ size: [400, 200], duration: 1 }, (sc) => {
      const x = sc.range("x", { min: 0, max: 20, initial: 0 });
      sc.stack(
        "row",
        { direction: "row", gap: 10, offset: [200, 100] },
        (g) => {
          g.rect("a", {
            size: [40, 40],
            offset: [keyframes(x, [0, 0], [20, 20]), 0],
          });
          g.rect("b", {
            size: [40, 40],
            offset: add([0, 0], keyframes(time, [0, [0, 0]], [1, [0, 10]])),
          });
        },
      );
      return {};
    });

    const a0 = at(s, { time: 0, params: { x: 0 } }).value("row/a", "offset");
    const a20 = at(s, { time: 0, params: { x: 20 } }).value("row/a", "offset");
    expect(a20[0] - a0[0]).toBeCloseTo(20, 6);

    const decoded = await Effect.runPromise(
      decodeIR(JSON.parse(JSON.stringify(s.ir))),
    );
    expect(decoded).toEqual(s.ir);
  });

  test("validateIR rejects empty add and invalid vec/add targets", () => {
    const bad: SceneIR = {
      size: [100, 100],
      duration: 1,
      root: "root",
      layers: {
        root: { kind: "group", children: ["r"] },
        r: { kind: "rect" },
      },
      bindings: {
        r: {
          rotate: { kind: "add", terms: [] },
        },
      },
      clocks: {},
      params: {},
    };
    const issues = validateIR(bad);
    expect(issues.some((i) => i.message.includes("at least one term"))).toBe(
      true,
    );
  });
});

describe("multi-param match", () => {
  test("lowers multi-param match to nested IR match bindings with typed values", () => {
    const s = scene({ size: [400, 300], duration: 1 }, (sc) => {
      const theme = sc.choice("theme", ["light", "dark"] as const);
      const mood = sc.choice("mood", ["calm", "alert", "idle"] as const);
      const pill = sc.rect("pill", {
        size: [120, 40],
        offset: match([theme, mood], (t, m) => {
          const x = t === "light" ? 100 : 300;
          let y: number;
          if (m === "calm") y = 80;
          else if (m === "alert") y = 150;
          else y = 220;
          return [x, y] as const;
        }),
        fill: match([theme, mood], (t, m) => {
          if (m === "alert") return "#ef4444";
          return t === "dark" ? "#1e293b" : "#f8fafc";
        }),
      });
      return { pill };
    });

    const offsetBinding = s.ir.bindings.pill?.offset;
    expect(offsetBinding?.kind).toBe("match");
    if (offsetBinding?.kind === "match") {
      expect(offsetBinding.param).toBe("theme");
      expect(offsetBinding.cases.light?.kind).toBe("match");
    }

    expect(
      at(s, { time: 0, params: { theme: "light", mood: "calm" } }).value(
        "pill",
        "offset",
      ),
    ).toEqual([100, 80]);
    expect(
      at(s, { time: 0, params: { theme: "dark", mood: "idle" } }).value(
        "pill",
        "offset",
      ),
    ).toEqual([300, 220]);
    expect(
      at(s, { time: 0, params: { theme: "dark", mood: "alert" } }).value(
        "pill",
        "fill",
      ),
    ).toEqual({ kind: "solid", color: hex("#ef4444") });
  });

  test("supports animated bindings and 3+ choice params", () => {
    const s = scene({ size: [300, 200], duration: 1 }, (sc) => {
      const a = sc.choice("a", ["x", "y"] as const);
      const b = sc.choice("b", ["on", "off"] as const);
      const c = sc.choice("c", ["hi", "lo"] as const);
      const dot = sc.ellipse("dot", {
        size: [20, 20],
        offset: [150, 100],
        opacity: match([a, b, c], (va, vb, vc) => {
          if (vb === "off") return 0;
          const target = va === "x" && vc === "hi" ? 1 : 0.5;
          return keyframes(time, [0, 0.2], [1, target]);
        }),
      });
      return { dot };
    });

    expect(
      at(s, { time: 1, params: { a: "x", b: "on", c: "hi" } }).value(
        "dot",
        "opacity",
      ),
    ).toBeCloseTo(1, 6);
    expect(
      at(s, { time: 1, params: { a: "y", b: "on", c: "hi" } }).value(
        "dot",
        "opacity",
      ),
    ).toBeCloseTo(0.5, 6);
    expect(
      at(s, { time: 1, params: { a: "x", b: "off", c: "hi" } }).value(
        "dot",
        "opacity",
      ),
    ).toBe(0);
  });
});

describe("pivot transform origin", () => {
  test("rotates and scales around local pivot without shifting rest position", async () => {
    const s = scene({ size: [400, 300], duration: 1 }, (sc) => {
      const arm = sc.rect("arm", {
        size: [100, 20],
        offset: [200, 150],
        pivot: [-50, 0],
        rotate: keyframes(time, [0, 0], [1, 90]),
        fill: hex("#3b82f6"),
      });
      const bar = sc.rect("bar", {
        size: [40, 80],
        offset: [100, 200],
        pivot: [0, 40],
        scale: keyframes(time, [0, [1, 1]], [1, [1, 2]]),
        fill: hex("#22c55e"),
      });
      return { arm, bar };
    });

    const b0 = at(s, 0).bounds("arm")!;
    expect(b0.min[0]).toBeCloseTo(150, 6);
    expect(b0.max[0]).toBeCloseTo(250, 6);
    expect(b0.min[1]).toBeCloseTo(140, 6);
    expect(b0.max[1]).toBeCloseTo(160, 6);

    const b1 = at(s, 1).bounds("arm")!;
    expect(b1.min[0]).toBeCloseTo(140, 6);
    expect(b1.max[0]).toBeCloseTo(160, 6);
    expect(b1.min[1]).toBeCloseTo(150, 6);
    expect(b1.max[1]).toBeCloseTo(250, 6);

    const bar0 = at(s, 0).bounds("bar")!;
    const bar1 = at(s, 1).bounds("bar")!;
    expect(bar0.max[1]).toBeCloseTo(240, 6);
    expect(bar1.max[1]).toBeCloseTo(240, 6);
    expect(bar1.min[1]).toBeCloseTo(80, 6);

    const decoded = await Effect.runPromise(
      decodeIR(JSON.parse(JSON.stringify(s.ir))),
    );
    expect(decoded).toEqual(s.ir);
  });
});

describe("same-topology path morphing", () => {
  test("interpolates matching path segments and updates bounds", async () => {
    const pA = path()
      .move([-40, -20])
      .cubic([-10, -40], [10, -40], [40, -20])
      .line([40, 20])
      .line([-40, 20])
      .close();
    const pB = path()
      .move([-20, -40])
      .cubic([-10, 0], [10, 0], [20, -40])
      .line([60, 40])
      .line([-60, 40])
      .close();

    const s = scene({ size: [300, 200], duration: 1 }, (sc) => {
      const morph = sc.path("morph", {
        offset: [150, 100],
        segments: keyframes(time, [0, pA], [1, pB]),
        fill: hex("#38bdf8"),
      });
      return { morph };
    });

    const mid = at(s, 0.5).value("morph", "segments");
    expect(mid[0]).toEqual({ kind: "move", to: [-30, -30] });
    expect(mid[2]).toEqual({ kind: "line", to: [50, 30] });

    const b0 = at(s, 0).bounds("morph")!;
    const b1 = at(s, 1).bounds("morph")!;
    expect(b0.max[0] - b0.min[0]).toBeCloseTo(80, 6);
    expect(b1.max[0] - b1.min[0]).toBeCloseTo(120, 6);

    const svg = emitSvg(s);
    expect(svg.output).toContain('attributeName="d"');
    const lottie = emitLottie(s);
    expect(lottie.output.layers.length).toBeGreaterThan(0);

    const decoded = await Effect.runPromise(
      decodeIR(JSON.parse(JSON.stringify(s.ir))),
    );
    expect(decoded).toEqual(s.ir);
  });

  test("rejects mismatched path topologies with SceneError", () => {
    const tri = path().move([0, -20]).line([20, 20]).line([-20, 20]).close();
    const quad = path()
      .move([-20, -20])
      .line([20, -20])
      .line([20, 20])
      .line([-20, 20])
      .close();
    const curved = path()
      .move([0, -20])
      .cubic([10, -20], [20, 0], [20, 20])
      .line([-20, 20])
      .close();

    expect(() =>
      scene({ size: [200, 200], duration: 1 }, (sc) => {
        sc.path("badLen", {
          offset: [100, 100],
          segments: keyframes(time, [0, tri], [1, quad]),
        });
      }),
    ).toThrow(SceneError);

    expect(() =>
      scene({ size: [200, 200], duration: 1 }, (sc) => {
        sc.path("badKind", {
          offset: [100, 100],
          segments: keyframes(time, [0, tri], [1, curved]),
        });
      }),
    ).toThrow(SceneError);
  });
});

describe("loop phase and format()", () => {
  test("loop phase shifts wrap phase and round-trips through effect schema", async () => {
    const s = scene({ size: [200, 200], duration: 4 }, (sc) => {
      const wave = sc.loop("wave", { period: 2, phase: 0.5 });
      const neg = sc.loop("neg", { period: 2, phase: -0.5 });
      const dot = sc.ellipse("dot", {
        size: [20, 20],
        offset: [keyframes(wave, [0, 0], [2, 200]), 100],
      });
      const dot2 = sc.ellipse("dot2", {
        size: [20, 20],
        offset: [keyframes(neg, [0, 0], [2, 200]), 140],
      });
      return { wave, neg, dot, dot2 };
    });

    expect(at(s, 0).clock("wave")).toBeCloseTo(0.5, 6);
    expect(at(s, 1).clock("wave")).toBeCloseTo(1.5, 6);
    expect(at(s, 1.5).clock("wave")).toBeCloseTo(0, 6);
    expect(at(s, 2).clock("wave")).toBeCloseTo(0.5, 6);
    expect(at(s, 0).value("dot", "offset")[0]).toBeCloseTo(50, 6);
    expect(at(s, 1.49).value("dot", "offset")[0]).toBeCloseTo(199, 6);
    expect(at(s, 1.5).value("dot", "offset")[0]).toBeCloseTo(0, 6);

    expect(at(s, 0).clock("neg")).toBeCloseTo(1.5, 6);
    expect(at(s, 0.5).clock("neg")).toBeCloseTo(0, 6);

    const decoded = await Effect.runPromise(
      decodeIR(JSON.parse(JSON.stringify(s.ir))),
    );
    expect(decoded).toEqual(s.ir);
  });

  test("format() lowers counters on span, loop, range, and time to deduplicated step keyframes", () => {
    const s = scene({ size: [400, 200], duration: 2 }, (sc) => {
      const intro = sc.span("intro", { start: 0, duration: 2 });
      const pct = sc.range("pct", { min: 0, max: 100, initial: 0 });
      const timer = sc.text("timer", {
        offset: [100, 60],
        fill: hex("#ffffff"),
        content: format(intro, (v) => `${Math.round(v * 50)}%`, { step: 0.5 }),
      });
      const gauge = sc.text("gauge", {
        offset: [100, 110],
        fill: hex("#ffffff"),
        content: format(pct, (v) => `${Math.floor(v / 25) * 25}%`, { step: 5 }),
      });
      const clockLabel = sc.text("clockLabel", {
        offset: [100, 160],
        fill: hex("#ffffff"),
        content: format(time, (v) => `${v.toFixed(1)}s`, { step: 1, to: 2 }),
      });
      return { timer, gauge, clockLabel };
    });

    expect(at(s, 0).value("timer", "content")).toBe("0%");
    expect(at(s, 0.49).value("timer", "content")).toBe("0%");
    expect(at(s, 0.5).value("timer", "content")).toBe("25%");
    expect(at(s, 1.0).value("timer", "content")).toBe("50%");
    expect(at(s, 2.0).value("timer", "content")).toBe("100%");

    const gaugeBinding = s.ir.bindings.gauge?.content;
    expect(gaugeBinding?.kind).toBe("keyframes");
    if (gaugeBinding?.kind === "keyframes") {
      expect(gaugeBinding.keyframes.map((k) => k.value)).toEqual([
        "0%",
        "25%",
        "50%",
        "75%",
        "100%",
      ]);
    }
    expect(
      at(s, { time: 0, params: { pct: 60 } }).value("gauge", "content"),
    ).toBe("50%");
    expect(at(s, 1.2).value("clockLabel", "content")).toBe("1.0s");
  });

  test("format() rejects invalid step or missing to on time", () => {
    expect(() => format(time, (v) => String(v), { step: 1 })).toThrow(
      SceneError,
    );
    expect(() => format(time, (v) => String(v), { step: 0, to: 1 })).toThrow(
      SceneError,
    );
  });
});
