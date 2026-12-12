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
import { architecture } from "../../../test/fixtures/architecture.ts";
import { protocol } from "../../../test/fixtures/protocol.ts";
import { telemetry } from "../../../test/fixtures/telemetry.ts";

function assertFiniteJson(value: unknown, pathLabel = "root"): void {
  if (typeof value === "number") {
    expect(Number.isFinite(value), `${pathLabel} must be finite`).toBe(true);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertFiniteJson(item, `${pathLabel}[${i}]`));
    return;
  }
  if (value instanceof Object) {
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
  });

  test("emits valid Lottie JSON with reverse z-order, clip precomp+mask, curved path, gradients, and text", () => {
    const s = scene({ size: [320, 200] }, (b) => {
      b.rect("back", { size: [320, 200], offset: [160, 100], fill: "#111827" });
      b.group(
        "window",
        { offset: [160, 100], clip: { size: [200, 120], radius: 12 } },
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

  test("keeps the shared position spline when offset and pivot move together", () => {
    const s = scene({ size: [280, 140], duration: 1 }, (b) => {
      b.rect("box", {
        size: [56, 30],
        rotate: 30,
        fill: "#00b066",
        offset: keyframes(time, [0, [36, 50], easing.inOut], [1, [216, 85]]),
        pivot: keyframes(
          time,
          [0, [-10, 6], { ...easing.inOut }],
          [1, [40, -12]],
        ),
      });
    });

    const { output, report } = emit(s, { fps: 4 });
    expect(report.counts.baked).toBe(0);
    const { p, a } = findLayer(output, "box").ks;
    expect(p.a).toBe(1);
    expect(p.k).toHaveLength(2);
    for (const t of [0.125, 0.375, 0.625, 0.875]) {
      const [x, y] = evalVec3(p, t * 4);
      const [px, py] = evalVec3(a, t * 4);
      const expected = at(s, t).value("box", "offset");
      expect(x - px).toBeCloseTo(expected[0], 3);
      expect(y - py).toBeCloseTo(expected[1], 3);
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

  test("reports dropped conic/text gradients", () => {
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
    });

    const { output, report } = emit(s);
    validateLottie(output);
    expect(report.ok).toBe(false);
    expect(report.counts.approximated).toBe(0);
    expect(report.counts.dropped).toBe(2);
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
  });

  test("compiles all three real demos, passes structural validation, and agrees with at()", () => {
    const architectureRes = emit(architecture, {
      params: { locale: "ja", theme: "dark" },
      fps: 60,
    });
    expect(architectureRes.report.ok).toBe(true);
    validateLottie(architectureRes.output);

    const ingress = findLayer(architectureRes.output, "ingress");
    expect(ingress.ty).toBe(0);
    if (ingress.ty === 0) {
      const comp = architectureRes.output.assets.find(
        (a): a is LottiePrecompAsset => a.id === ingress.refId,
      )!;
      const ingressBox = comp.layers.find((l) => l.nm === "ingress/box")!;
      expect(evalScalar(ingressBox.ks.o, 0)).toBe(100);
    }
    for (const t of [0, 0.1, 0.25, 0.5, 2.5, 5]) {
      const [ix, iy] = evalVec3(ingress.ks.p, t * 60);
      const io = evalScalar(ingress.ks.o, t * 60) / 100;
      const frame = at(architecture, {
        time: t,
        params: { locale: "ja", theme: "dark" },
      });
      expect(ix).toBeCloseTo(frame.value("ingress", "offset")[0], 2);
      expect(iy).toBeCloseTo(frame.value("ingress", "offset")[1], 2);
      expect(io).toBeCloseTo(frame.opacity("ingress"), 2);
    }

    const telemetryRes = emit(telemetry, {
      params: { view: "overview", theme: "light", threshold: 50 },
      fps: 60,
    });
    expect(telemetryRes.report.ok).toBe(true);
    validateLottie(telemetryRes.output);

    const spinner = findLayer(telemetryRes.output, "cluster/spinner");
    for (const t of [0, 0.25, 0.5, 0.9, 2.5, 5.5]) {
      const deg = evalScalar(spinner.ks.r, t * 60);
      const expected = at(telemetry, {
        time: t,
        params: { view: "overview", theme: "light", threshold: 50 },
      }).value("cluster/spinner", "rotate");
      expect(deg).toBeCloseTo(expected, 0);
    }

    const protocolRes = emit(protocol, {
      params: { mode: "async", theme: "dark", zoom: 1.1 },
      fps: 60,
    });
    expect(protocolRes.report.ok).toBe(true);
    validateLottie(protocolRes.output);

    const bar = findLayer(protocolRes.output, "lanes/bar") as LottieShapeLayer;
    const barGroup = bar.shapes[0] as LottieShapeGroup;
    const rc = barGroup.it.find((item) => item.ty === "rc")!;
    if (rc.ty === "rc") {
      for (const t of [0, 0.5, 0.75, 1.0, 3.0, 6]) {
        const [w] = evalVec2(rc.s, t * 60);
        const expected = at(protocol, {
          time: t,
          params: { mode: "async", theme: "dark", zoom: 1.1 },
        }).value("lanes/bar", "size")[0];
        expect(w).toBeCloseTo(expected, 1);
      }
    }
    expect(
      protocolRes.output.assets.some(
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

test("bakes the product of image size and scale even with matching easing", () => {
  const s = scene({ size: [200, 200], duration: 1 }, (b) => {
    b.image("pic", {
      src: "data:image/svg+xml,<svg/>",
      size: keyframes(time, [0, [80, 40]], [1, [160, 40]]),
      scale: keyframes(time, [0, [1, 1]], [1, [2, 1]]),
    });
  });
  const { output, report } = emit(s, { fps: 4 });
  expect(report.counts.baked).toBe(1);
  expect(evalVec3(findLayer(output, "pic").ks.s, 2)[0]).toBeCloseTo(225, 3);
});

test("solid fills and strokes retain all byte values in lottie-web", () => {
  const palette = scene(
    { size: [256, 2], duration: 1 },
    (s) => {
      for (let byte = 0; byte < 256; byte++) {
        const color =
          `#${byte.toString(16).padStart(2, "0").repeat(3)}` as const;
        s.rect(String(byte), {
          offset: [byte + 0.5, 1],
          size: [1, 2],
          fill: color,
          stroke: { color, width: 1 },
        });
      }
    },
    [],
  );
  const layers = emit(palette).output.layers;
  for (const ty of ["fl", "st"]) {
    const values = layers.flatMap((layer) => {
      const group = layer.ty === 4 ? layer.shapes[0] : undefined;
      if (group?.ty !== "gr") return [];
      return group.it.flatMap((item) =>
        (item.ty === "fl" || item.ty === "st") &&
        item.ty === ty &&
        item.c.a === 0
          ? [Math.floor(Math.fround(item.c.k[0] * 255))]
          : [],
      );
    });
    expect(values.sort((a, b) => a - b)).toEqual(
      Array.from({ length: 256 }, (_, i) => i),
    );
  }
});
