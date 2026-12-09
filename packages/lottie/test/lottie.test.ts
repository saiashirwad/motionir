import { describe, expect, test } from "bun:test";
import {
  conic,
  easing,
  keyframes,
  linear,
  path,
  radial,
  scene,
  time,
} from "motionir";
import { at } from "motionir/query";
import {
  emit,
  supports,
  target,
  type LottieAnimation,
  type LottieKeyframe,
  type LottieLayer,
  type LottiePrecompAsset,
  type LottieScalar,
  type LottieShapeGroup,
  type LottieShapeLayer,
  type LottieTextLayer,
  type LottieVec2,
  type LottieVec3,
} from "@motionir/lottie";
import { checkout } from "../../../test/fixtures/checkout.ts";
import { deploy } from "../../../test/fixtures/deploy.ts";
import { launch } from "../../../test/fixtures/launch.ts";

function assertFiniteJson(value: unknown, pathLabel = "root"): void {
  if (typeof value === "number") {
    expect(Number.isFinite(value), `${pathLabel} must be finite`).toBe(true);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertFiniteJson(item, `${pathLabel}[${i}]`));
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value))
      assertFiniteJson(v, `${pathLabel}.${k}`);
  }
}

function validateKeyframes(
  kfs: ReadonlyArray<LottieKeyframe<ReadonlyArray<number>>>,
  label: string,
): void {
  expect(kfs.length, `${label} keyframes non-empty`).toBeGreaterThan(0);
  const dim = kfs[0]!.s.length;
  for (let idx = 0; idx < kfs.length; idx++) {
    const kf = kfs[idx]!;
    expect(kf.s.length, `${label}[${idx}] dim`).toBe(dim);
    if (idx > 0) {
      expect(kf.t, `${label}[${idx}] strictly increasing`).toBeGreaterThan(
        kfs[idx - 1]!.t,
      );
    }
    if (kf.o !== undefined) {
      for (const x of kf.o.x) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
      }
    }
    if (kf.i !== undefined) {
      for (const x of kf.i.x) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
      }
    }
  }
}

function validateCompLayers(
  layers: ReadonlyArray<LottieLayer>,
  assetIds: ReadonlySet<string>,
  label: string,
): void {
  const inds = new Set<number>();
  for (const layer of layers) {
    expect(
      Number.isInteger(layer.ind) && layer.ind >= 1,
      `${label}/${layer.nm} ind`,
    ).toBe(true);
    expect(inds.has(layer.ind), `${label}/${layer.nm} unique ind`).toBe(false);
    inds.add(layer.ind);
  }
  for (const layer of layers) {
    if (layer.parent !== undefined) {
      expect(
        inds.has(layer.parent),
        `${label}/${layer.nm} parent ${layer.parent}`,
      ).toBe(true);
    }
    if (layer.ks.o.a === 1) validateKeyframes(layer.ks.o.k, `${layer.nm}.o`);
    if (layer.ks.r.a === 1) validateKeyframes(layer.ks.r.k, `${layer.nm}.r`);
    if (layer.ks.p.a === 1) validateKeyframes(layer.ks.p.k, `${layer.nm}.p`);
    if (layer.ks.s.a === 1) validateKeyframes(layer.ks.s.k, `${layer.nm}.s`);
    if (layer.ty === 0 || layer.ty === 2) {
      expect(
        assetIds.has(layer.refId),
        `${layer.nm} refId ${layer.refId}`,
      ).toBe(true);
    }
    if (layer.ty === 4) {
      for (const item of layer.shapes) {
        if (item.ty === "gr") {
          for (const sub of item.it) {
            if (sub.ty === "gf") {
              const p = sub.g.p;
              if (sub.g.k.a === 0) {
                expect(
                  sub.g.k.k.length === p * 4 || sub.g.k.k.length === p * 6,
                ).toBe(true);
              } else {
                validateKeyframes(sub.g.k.k, `${layer.nm}.gf`);
                for (const kf of sub.g.k.k) {
                  expect(kf.s.length === p * 4 || kf.s.length === p * 6).toBe(
                    true,
                  );
                }
              }
            }
          }
        }
      }
    }
  }
}

function validateLottie(anim: LottieAnimation): void {
  assertFiniteJson(anim);
  expect(anim.v).toBe("5.7.4");
  expect(anim.fr).toBeGreaterThan(0);
  expect(anim.op).toBeGreaterThan(anim.ip);
  const assetIds = new Set(anim.assets.map((a) => a.id));
  validateCompLayers(anim.layers, assetIds, "main");
  for (const asset of anim.assets) {
    if ("layers" in asset) {
      validateCompLayers(asset.layers, assetIds, asset.id);
    }
  }
}

function cubicBezierY(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  p: number,
): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const bez = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (bez(x1, x2, mid) < p) lo = mid;
    else hi = mid;
  }
  return bez(y1, y2, (lo + hi) / 2);
}

function evalKeyframes(
  kfs: ReadonlyArray<LottieKeyframe<ReadonlyArray<number>>>,
  frame: number,
): ReadonlyArray<number> {
  if (frame <= kfs[0]!.t) return kfs[0]!.s;
  const last = kfs[kfs.length - 1]!;
  if (frame >= last.t) return last.s;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i]!;
    const b = kfs[i + 1]!;
    if (frame >= a.t && frame < b.t) {
      if (a.h === 1) return a.s;
      const p = (frame - a.t) / (b.t - a.t);
      return a.s.map((v0, d) => {
        const x1 = a.o?.x[d] ?? a.o?.x[0] ?? 0.333;
        const y1 = a.o?.y[d] ?? a.o?.y[0] ?? 0.333;
        const x2 = a.i?.x[d] ?? a.i?.x[0] ?? 0.667;
        const y2 = a.i?.y[d] ?? a.i?.y[0] ?? 0.667;
        const u = cubicBezierY(x1, y1, x2, y2, p);
        return v0 + (b.s[d]! - v0) * u;
      });
    }
  }
  return last.s;
}

const evalScalar = (prop: LottieScalar, frame: number): number =>
  prop.a === 0 ? prop.k : evalKeyframes(prop.k, frame)[0]!;
const evalVec2 = (
  prop: LottieVec2,
  frame: number,
): readonly [number, number] => {
  if (prop.a === 0) return prop.k;
  const v = evalKeyframes(prop.k, frame);
  return [v[0]!, v[1]!];
};
const evalVec3 = (
  prop: LottieVec3,
  frame: number,
): readonly [number, number, number] => {
  if (prop.a === 0) return prop.k;
  const v = evalKeyframes(prop.k, frame);
  return [v[0]!, v[1]!, v[2]!];
};

const findLayer = (anim: LottieAnimation, name: string): LottieLayer => {
  const found =
    anim.layers.find((l) => l.nm === name) ??
    anim.assets
      .flatMap((a) => ("layers" in a ? a.layers : []))
      .find((l) => l.nm === name);
  expect(found, `layer ${name}`).toBeDefined();
  return found!;
};

describe("@motionir/lottie", () => {
  test("target metadata exposes contract", () => {
    expect(target.name).toBe("lottie");
    expect(supports["easing.overshoot"]).toBe("native");
    expect(supports["text.animated"]).toBe("native");
    expect(supports["paint.conic"]).toBe("dropped");
    expect(supports["paint.textGradient"]).toBe("dropped");
    expect(supports["layer.hole"]).toBe("dropped");
  });

  test("emits valid Lottie JSON with reverse z-order, clip precomp+mask, curved path, gradients, and text", () => {
    const s = scene({ size: [320, 200] }, (b) => {
      b.rect("back", { size: [320, 200], offset: [160, 100], fill: "#111827" });
      b.clip(
        "window",
        { offset: [160, 100], size: [200, 120], radius: 12 },
        (g) => {
          g.rect("bg", {
            size: [200, 120],
            radius: 12,
            fill: linear(
              [0, 0],
              [1, 1],
              [
                [0, "#1e1b4b"],
                [1, "#312e81"],
              ],
            ),
          });
          g.ellipse("orb", {
            size: [40, 40],
            offset: [-50, 0],
            fill: radial([0.5, 0.5], 0.5, [
              [0, "#ffffff"],
              [1, "#38bdf8"],
            ]),
            stroke: { color: "#0ea5e9", width: 2 },
          });
          g.path("arc", {
            segments: path().arc([0, 0], 18, -90, 90),
            offset: [50, 0],
            stroke: { color: "#f8fafc", width: 2 },
          });
          g.text("label", {
            content: "Pulse",
            fontSize: 16,
            weight: 600,
            fill: "#ffffff",
          });
        },
      );
    });

    const { output, report } = emit(s, { name: "Card" });
    expect(report.ok).toBe(true);
    expect(report.counts.dropped).toBe(0);
    expect(report.counts.approximated).toBe(0);
    validateLottie(output);

    expect(output.nm).toBe("Card");
    expect(output.layers.map((l) => l.nm)).toEqual(["window", "back"]);
    const clipLayer = findLayer(output, "window");
    expect(clipLayer.ty).toBe(0);
    if (clipLayer.ty === 0) {
      expect(clipLayer.hasMask).toBe(true);
      expect(clipLayer.masksProperties?.length).toBe(1);
      const comp = output.assets.find(
        (a): a is LottiePrecompAsset => a.id === clipLayer.refId,
      )!;
      expect(comp.layers.map((l) => l.nm)).toEqual([
        "window/label",
        "window/arc",
        "window/orb",
        "window/bg",
        "window/origin",
      ]);
      const arcLayer = comp.layers.find(
        (l) => l.nm === "window/arc",
      ) as LottieShapeLayer;
      const group = arcLayer.shapes[0] as LottieShapeGroup;
      const sh = group.it.find((item) => item.ty === "sh")!;
      expect(sh.ty).toBe("sh");
      if (sh.ty === "sh" && sh.ks.a === 0) {
        expect(sh.ks.k.v.length).toBe(3);
        expect(sh.ks.k.c).toBe(false);
      }
    }
  });

  test("preserves overshoot easing natively without baking and matches at()", () => {
    const s = scene({ size: [200, 200], duration: 1 }, (b) => {
      b.rect("box", {
        size: [40, 40],
        offset: [100, 100],
        scale: keyframes(time, [0, [0.5, 0.5], easing.back], [1, [1, 1]]),
      });
    });

    const { output, report } = emit(s, { fps: 60 });
    expect(report.ok).toBe(true);
    expect(report.notes.some((n) => n.feature === "easing.overshoot")).toBe(
      false,
    );
    validateLottie(output);

    const box = findLayer(output, "box");
    expect(box.ks.s.a).toBe(1);
    if (box.ks.s.a === 1) {
      expect(box.ks.s.k.length).toBe(2);
      expect(box.ks.s.k[0]!.o!.y[0]!).toBeGreaterThan(1);
    }

    for (const t of [0, 0.1, 0.25, 0.4, 0.6, 0.85, 1]) {
      const [sx, sy] = evalVec3(box.ks.s, t * 60);
      const expected = at(s, t).value("box", "scale");
      expect(sx / 100).toBeCloseTo(expected[0], 3);
      expect(sy / 100).toBeCloseTo(expected[1], 3);
    }
  });

  test("propagates ancestor group opacity and visibility into leaf layers", () => {
    const s = scene({ size: [200, 200], duration: 2 }, (b) => {
      b.group(
        "panel",
        {
          offset: [100, 100],
          opacity: keyframes(time, [0, 0], [1, 0.8]),
        },
        (g) => {
          g.rect("card", {
            size: [80, 40],
            fill: "#3b82f6",
            visible: keyframes(time, [0, false, easing.step], [0.5, true]),
          });
        },
      );
    });

    const { output, report } = emit(s, { fps: 60 });
    expect(report.ok).toBe(true);
    validateLottie(output);

    const card = findLayer(output, "panel/card");
    for (const t of [0, 0.25, 0.49, 0.51, 0.75, 1, 1.5, 2]) {
      const o = evalScalar(card.ks.o, t * 60) / 100;
      const frame = at(s, t);
      const expected = frame.visible("panel/card")
        ? frame.opacity("panel/card")
        : 0;
      expect(o).toBeCloseTo(expected, 1);
    }
  });

  test("lowers animated text natively via text document keyframes", () => {
    const s = scene({ size: [300, 80], duration: 3 }, (b) => {
      b.text("caption", {
        offset: [150, 40],
        fontSize: 16,
        fill: "#ffffff",
        content: keyframes(
          time,
          [0, "One", easing.step],
          [1, "Two", easing.step],
          [2, "Three"],
        ),
      });
    });

    const { output, report } = emit(s, { fps: 60 });
    expect(report.ok).toBe(true);
    validateLottie(output);

    const caption = findLayer(output, "caption") as LottieTextLayer;
    expect(caption.ty).toBe(5);
    expect(caption.t.d.k.map((k) => [k.t, k.s.t])).toEqual([
      [0, "One"],
      [60, "Two"],
      [120, "Three"],
    ]);
  });

  test("bakes interrupted choice blends and matches at()", () => {
    const s = scene({ size: [200, 100], duration: 2 }, (b) => {
      const mode = b.choice("mode", ["a", "b", "c"], {
        transition: 0.6,
        ease: easing.inOut,
      });
      b.rect("dot", {
        size: [20, 20],
        offset: mode.match({ a: [20, 50], b: [180, 50], c: [100, 50] }),
      });
    });

    const events = [
      { kind: "choose", at: 0.2, param: "mode", value: "b" },
      { kind: "choose", at: 0.45, param: "mode", value: "c" },
    ] as const;

    const { output, report } = emit(s, { events, fps: 60 });
    expect(report.ok).toBe(true);
    validateLottie(output);

    const dot = findLayer(output, "dot");
    for (const t of [0, 0.2, 0.35, 0.45, 0.65, 0.9, 1.2, 2]) {
      const [x, y] = evalVec3(dot.ks.p, t * 60);
      const expected = at(s, { time: t, events }).value("dot", "offset");
      expect(x).toBeCloseTo(expected[0], 1);
      expect(y).toBeCloseTo(expected[1], 1);
    }
  });

  test("reports dropped conic/text gradients and dropped holes", () => {
    const s = scene({ size: [200, 200] }, (b) => {
      b.rect("wheel", {
        size: [80, 80],
        offset: [60, 100],
        fill: conic([0.5, 0.5], 45, [
          [0, "#ef4444"],
          [1, "#3b82f6"],
        ]),
      });
      b.text("gradText", {
        content: "Hi",
        offset: [100, 40],
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, "#ffffff"],
            [1, "#94a3b8"],
          ],
        ),
      });
      b.hole("slot", { size: [60, 60], offset: [150, 100] });
    });

    const { output, report } = emit(s);
    validateLottie(output);
    expect(report.ok).toBe(false);
    expect(report.counts.approximated).toBe(0);
    expect(report.counts.dropped).toBe(3);
    expect(
      report.notes.some(
        (n) => n.feature === "paint.conic" && n.handling === "dropped",
      ),
    ).toBe(true);
    expect(
      report.notes.some(
        (n) => n.feature === "paint.textGradient" && n.handling === "dropped",
      ),
    ).toBe(true);
    expect(
      report.notes.some(
        (n) => n.feature === "layer.hole" && n.handling === "dropped",
      ),
    ).toBe(true);
  });

  test("compiles all three real demos, passes structural validation, and agrees with at()", () => {
    const launchRes = emit(launch, {
      params: { locale: "ja", theme: "dark" },
      fps: 60,
    });
    expect(launchRes.report.ok).toBe(true);
    validateLottie(launchRes.output);

    const hero = findLayer(launchRes.output, "hero");
    expect(hero.ty).toBe(0);
    if (hero.ty === 0) {
      const comp = launchRes.output.assets.find(
        (a): a is LottiePrecompAsset => a.id === hero.refId,
      )!;
      const heroCard = comp.layers.find((l) => l.nm === "hero/card")!;
      expect(evalScalar(heroCard.ks.o, 0)).toBe(100);
    }
    for (const t of [0, 0.1, 0.25, 0.5, 5, 10]) {
      const [hx, hy] = evalVec3(hero.ks.p, t * 60);
      const ho = evalScalar(hero.ks.o, t * 60) / 100;
      const frame = at(launch, {
        time: t,
        params: { locale: "ja", theme: "dark" },
      });
      expect(hx).toBeCloseTo(frame.value("hero", "offset")[0], 2);
      expect(hy).toBeCloseTo(frame.value("hero", "offset")[1], 2);
      expect(ho).toBeCloseTo(frame.opacity("hero"), 2);
    }

    const checkoutRes = emit(checkout, {
      params: { screen: "paying", theme: "light", promo: "applied" },
      fps: 60,
    });
    expect(checkoutRes.report.ok).toBe(true);
    validateLottie(checkoutRes.output);

    const paySpinner = findLayer(checkoutRes.output, "phone/pay/spinner");
    for (const t of [0, 0.45, 0.89, 1.35, 3.0, 5.5]) {
      const deg = evalScalar(paySpinner.ks.r, t * 60);
      const expected = at(checkout, {
        time: t,
        params: { screen: "paying", theme: "light", promo: "applied" },
      }).value("phone/pay/spinner", "rotate");
      expect(deg).toBeCloseTo(expected, 0);
    }

    const deployRes = emit(deploy, {
      params: { outcome: "failure", env: "production", zoom: 1.1 },
      fps: 60,
    });
    expect(deployRes.report.ok).toBe(false);
    expect(deployRes.report.counts.dropped).toBe(1);
    expect(
      deployRes.report.notes.some(
        (n) => n.feature === "layer.hole" && n.layer === "logs",
      ),
    ).toBe(true);
    expect(
      deployRes.report.notes.some((n) => n.feature === "easing.overshoot"),
    ).toBe(false);
    validateLottie(deployRes.output);

    const bar = findLayer(deployRes.output, "pipeline/bar") as LottieShapeLayer;
    const barGroup = bar.shapes[0] as LottieShapeGroup;
    const rc = barGroup.it.find((item) => item.ty === "rc")!;
    if (rc.ty === "rc") {
      for (const t of [0, 0.6, 1.8, 3.0, 5.4, 8]) {
        const [w] = evalVec2(rc.s, t * 60);
        const expected = at(deploy, {
          time: t,
          params: { outcome: "failure", env: "production", zoom: 1.1 },
        }).value("pipeline/bar", "size")[0];
        expect(w).toBeCloseTo(expected, 1);
      }
    }
    expect(
      deployRes.output.assets.some(
        (a) => !("layers" in a) && a.p.startsWith("data:image/svg+xml"),
      ),
    ).toBe(true);
  });
});

test("text is justified at its anchor on its baseline and names its faces", () => {
  const s = scene({ size: [200, 100] }, (g) => {
    g.text("total", { content: "12 €", weight: 600, anchor: "end" });
  });
  const { output } = emit(s);
  expect(output.fonts?.list).toEqual([
    {
      fName: "Inter-600",
      fFamily: "Inter",
      fStyle: "SemiBold",
      fWeight: "600",
      ascent: 75,
    },
  ]);
  const layer = findLayer(output, "total");
  if (layer.ty !== 5) throw new Error("total is not a text layer");
  expect(layer.ks.a).toEqual({ a: 0, k: [0, -5.8203, 0] });
  expect(layer.t.d.k[0]!.s).toMatchObject({ f: "Inter-600", j: 1 });
});

test("since triggers extend horizon and animate on events in Lottie", () => {
  const s = scene({ size: [200, 200], duration: 1 }, (g) => {
    const state = g.choice("state", ["off", "on"]);
    const pop = g.since("pop", state, {
      edge: "enter",
      value: "on",
      duration: 0.6,
    });
    g.rect("box", {
      size: [20, 20],
      offset: keyframes(pop, [0, [60, 100]], [0.6, [140, 100]]),
      fill: "#f43f5e",
    });
  });
  const idle = emit(s, { fps: 60 });
  expect(idle.report.ok).toBe(true);
  expect(idle.report.capabilities.triggers).toBe(true);
  expect(findLayer(idle.output, "box").ks.p.a).toBe(0);
  const fired = emit(s, {
    fps: 60,
    events: [{ kind: "choose", at: 1, param: "state", value: "on" }],
  });
  validateLottie(fired.output);
  expect(fired.report.duration).toBeCloseTo(1.6, 9);
  const pos = findLayer(fired.output, "box").ks.p;
  expect(pos.a).toBe(1);
  if (pos.a !== 1) throw new Error("box position is not animated");
  expect(evalKeyframes(pos.k, 0.5 * 60)[0]).toBeCloseTo(140, 1);
  expect(evalKeyframes(pos.k, 1.3 * 60)[0]).toBeCloseTo(100, 1);
  expect(evalKeyframes(pos.k, 1.6 * 60)[0]).toBeCloseTo(140, 1);
});

test("isolates translucent multi-child groups in precomps", () => {
  const s = scene({ size: [200, 120], duration: 1 }, (b) => {
    b.group("card", { offset: [100, 60], opacity: 0.5 }, (g) => {
      g.rect("bg", { size: [160, 80], fill: "#000000" });
      g.rect("fg", { size: [120, 40], fill: "#ffffff" });
    });
  });
  const { output, report } = emit(s);
  expect(report.ok).toBe(true);
  validateLottie(output);
  const card = findLayer(output, "card");
  expect(card.ty).toBe(0);
  expect(evalScalar(card.ks.o, 0)).toBeCloseTo(50, 2);
  if (card.ty === 0) {
    const comp = output.assets.find(
      (a): a is LottiePrecompAsset => a.id === card.refId,
    )!;
    const bg = comp.layers.find((l) => l.nm === "card/bg")!;
    const fg = comp.layers.find((l) => l.nm === "card/fg")!;
    expect(evalScalar(bg.ks.o, 0)).toBe(100);
    expect(evalScalar(fg.ks.o, 0)).toBe(100);
  }
});

test("animates gradient endpoints when shape size animates and fill is static", () => {
  const s = scene({ size: [300, 120], duration: 1 }, (b) => {
    b.rect("r", {
      size: keyframes(time, [0, [100, 80]], [1, [280, 80]]),
      offset: [150, 60],
      fill: radial([0.5, 0.5], 0.5, [
        [0, "#ffffff"],
        [1, "#0000ff"],
      ]),
    });
  });
  const { output, report } = emit(s, { fps: 60 });
  expect(report.ok).toBe(true);
  validateLottie(output);
  const rLayer = findLayer(output, "r") as LottieShapeLayer;
  const grp = rLayer.shapes[0] as LottieShapeGroup;
  const gf = grp.it.find((item) => item.ty === "gf")!;
  expect(gf.ty).toBe("gf");
  if (gf.ty === "gf") {
    expect(evalVec2(gf.e, 0)[0]).toBeCloseTo(50, 2);
    expect(evalVec2(gf.e, 48)[0]).toBeCloseTo(122, 1);
    expect(evalVec2(gf.e, 60)[0]).toBeCloseTo(140, 2);
  }
});

test("animates image scale when image size is static", () => {
  const s = scene({ size: [200, 200], duration: 1 }, (b) => {
    b.image("pic", {
      src: "data:image/svg+xml,<svg/>",
      size: [80, 40],
      offset: [100, 100],
      scale: keyframes(time, [0, [1, 1]], [1, [2, 0.5]]),
    });
  });
  const { output, report } = emit(s, { fps: 60 });
  expect(report.ok).toBe(true);
  validateLottie(output);
  const pic = findLayer(output, "pic");
  expect(evalVec3(pic.ks.s, 0)).toEqual([100, 100, 100]);
  expect(evalVec3(pic.ks.s, 30)[0]).toBeCloseTo(150, 1);
  expect(evalVec3(pic.ks.s, 30)[1]).toBeCloseTo(75, 1);
  expect(evalVec3(pic.ks.s, 60)[0]).toBeCloseTo(200, 1);
  expect(evalVec3(pic.ks.s, 60)[1]).toBeCloseTo(50, 1);
});

test("updates choice-driven text document at transition event time", () => {
  const s = scene({ size: [200, 80], duration: 2 }, (b) => {
    const mode = b.choice("mode", ["a", "b"], { transition: 0.4 });
    b.text("label", {
      content: mode.match({ a: "Alpha", b: "Beta" }),
      offset: [100, 40],
      fill: "#ffffff",
    });
  });
  const { output } = emit(s, {
    fps: 60,
    events: [{ kind: "choose", at: 1, param: "mode", value: "b" }],
  });
  const label = findLayer(output, "label") as LottieTextLayer;
  expect(label.t.d.k.map((k) => [k.t, k.s.t])).toEqual([
    [0, "Alpha"],
    [60, "Beta"],
  ]);
});
