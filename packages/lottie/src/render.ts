import type { Color, Layer, Paint, SceneIR, Vec } from "motionir";
import { track, type Curve, type QueryOptions } from "motionir/query";
import { paintMaxAlpha, pathBounds, type EmitOptions, type FeatureNote } from "motionir/target";
import {
  composeOpacityCurve,
  ellipseToBezier,
  encodeGradientStops,
  lowerArray,
  lowerColor,
  lowerScalar,
  lowerVec2,
  lowerVec3,
  mapCurve,
  rectToBezier,
  round,
  samplePaintColor,
  segmentsToBeziers,
  unifiedGradientOffsets,
  type LottieLowerContext,
} from "./lower.ts";
import type {
  LottieAnimation,
  LottieAsset,
  LottieBezier,
  LottieFillShape,
  LottieFont,
  LottieGradientFillShape,
  LottieKeyframe,
  LottieLayer,
  LottieMask,
  LottieNullLayer,
  LottieShapeItem,
  LottieShapeProp,
  LottieShapeTransform,
  LottieStrokeShape,
  LottieTextDocument,
  LottieTransform,
} from "./types.ts";

export interface LottieOptions extends EmitOptions {
  readonly name?: string;
}

interface BuildContext extends LottieLowerContext {
  readonly ir: SceneIR;
  readonly queryOptions: QueryOptions;
  readonly opFrames: number;
  readonly assets: LottieAsset[];
  readonly fonts: Map<string, LottieFont>;
  nextAssetId: number;
}

interface CompScope {
  nextInd: number;
  readonly layers: LottieLayer[];
}

const staticZeroVec2 = { a: 0, k: [0, 0] } as const;
const staticHundredVec2 = { a: 0, k: [100, 100] } as const;
const staticZeroScalar = { a: 0, k: 0 } as const;
const staticHundredScalar = { a: 0, k: 100 } as const;

const identityShapeTransform: LottieShapeTransform = {
  ty: "tr",
  p: staticZeroVec2,
  a: staticZeroVec2,
  s: staticHundredVec2,
  r: staticZeroScalar,
  o: staticHundredScalar,
  sk: staticZeroScalar,
  sa: staticZeroScalar,
  nm: "Transform",
};

const weightStyle = (weight: number): string => {
  if (weight >= 700) return "Bold";
  if (weight >= 600) return "SemiBold";
  if (weight >= 500) return "Medium";
  return "Regular";
};

function registerFont(ctx: BuildContext, family: string, weight: number): string {
  const style = weightStyle(weight);
  const fName = `${family}-${style}`;
  if (!ctx.fonts.has(fName)) {
    ctx.fonts.set(fName, { fName, fFamily: family, fStyle: style, ascent: 75 });
  }
  return fName;
}

function buildTransform(
  layerId: string,
  effectiveOpacity: Curve<number>,
  anchor: readonly [number, number, number],
  ctx: BuildContext,
  scaleOverride?: Curve<readonly [number, number, number]>,
): LottieTransform {
  const offsetCurve = track(ctx.ir, layerId, "offset", ctx.queryOptions);
  const rotateCurve = track(ctx.ir, layerId, "rotate", ctx.queryOptions);
  const scaleCurve =
    scaleOverride ??
    mapCurve(track(ctx.ir, layerId, "scale", ctx.queryOptions), ([sx, sy]): readonly [number, number, number] => [sx * 100, sy * 100, 100]);

  const p = lowerVec3(
    mapCurve(offsetCurve, ([x, y]): readonly [number, number, number] => [x, y, 0]),
    layerId,
    "offset",
    ctx,
    true,
    true,
  );
  const r = lowerScalar(rotateCurve, layerId, "rotate", ctx, true);
  const s = lowerVec3(scaleCurve, layerId, "scale", ctx, false, true);
  const o = lowerScalar(effectiveOpacity, layerId, "opacity", ctx, true);
  return {
    o,
    r,
    p,
    a: { a: 0, k: [round(anchor[0], ctx.precision), round(anchor[1], ctx.precision), round(anchor[2], ctx.precision)] },
    s,
  };
}

function paintKindsOf(curve: Curve<Paint>, duration: number): ReadonlySet<Paint["kind"]> {
  const kinds = new Set<Paint["kind"]>([curve.at(0).kind]);
  for (const seg of curve.segments) {
    kinds.add(seg.start.kind);
    kinds.add(seg.end.kind);
  }
  if (duration > 0) kinds.add(curve.at(duration).kind);
  return kinds;
}

function paintIsTransparent(curve: Curve<Paint>, duration: number): boolean {
  if (paintMaxAlpha(curve.at(0)) > 0) return false;
  if (duration > 0 && paintMaxAlpha(curve.at(duration)) > 0) return false;
  return curve.segments.every((seg) => paintMaxAlpha(seg.start) === 0 && paintMaxAlpha(seg.end) === 0);
}

function buildFillShape(
  layerId: string,
  layer: Layer,
  sizeCurve: Curve<Vec>,
  ctx: BuildContext,
): LottieFillShape | LottieGradientFillShape | undefined {
  const fillCurve = track(ctx.ir, layerId, "fill", ctx.queryOptions);
  if (paintIsTransparent(fillCurve, ctx.duration)) return undefined;

  const kinds = paintKindsOf(fillCurve, ctx.duration);
  const nonSolid = [...kinds].filter((k) => k !== "solid");

  if (nonSolid.length === 0) {
    const colorCurve = mapCurve(fillCurve, (p): Color => (p.kind === "solid" ? p.color : [0, 0, 0, 0]));
    return {
      ty: "fl",
      c: lowerColor(colorCurve, layerId, "fill", ctx, true),
      o: lowerScalar(mapCurve(colorCurve, (c) => Math.min(1, Math.max(0, c[3])) * 100), layerId, "fill", ctx, false),
      r: 1,
      nm: "Fill",
    };
  }

  const hasConic = nonSolid.includes("conic");
  const hasRadial = nonSolid.includes("radial");
  const hasLinear = nonSolid.includes("linear");

  if (hasConic) {
    ctx.notes.push({
      feature: "paint.conic",
      handling: "approximated",
      layer: layerId,
      property: "fill",
      detail: "Lottie has no native conic gradient; approximated with an angled linear gradient fill",
    });
  }
  if (nonSolid.length > 1) {
    ctx.notes.push({
      feature: "paint.kindSwitch",
      handling: "approximated",
      layer: layerId,
      property: "fill",
      detail: `multiple gradient kinds (${nonSolid.join(", ")}) in one fill track; lowered to a single gradient fill`,
    });
  }

  const gradType: 1 | 2 = hasRadial && !hasLinear && !hasConic ? 2 : 1;
  const offsets = unifiedGradientOffsets(fillCurve, ctx.duration);

  const hasAnyAlpha = (paint: Paint): boolean => offsets.some((off) => samplePaintColor(paint, off)[3] < 1 - 1e-6);
  const includeAlpha =
    hasAnyAlpha(fillCurve.at(0)) ||
    (ctx.duration > 0 && hasAnyAlpha(fillCurve.at(ctx.duration))) ||
    fillCurve.segments.some((s) => hasAnyAlpha(s.start) || hasAnyAlpha(s.end));

  const box = layer.kind === "path" ? pathBounds(layer.segments) : undefined;
  const boundsAt = (t: number): readonly [number, number, number, number] => {
    if (box !== undefined) return [box.min[0], box.min[1], box.max[0] - box.min[0], box.max[1] - box.min[1]];
    const [w, h] = sizeCurve.at(t);
    return [-w / 2, -h / 2, w, h];
  };

  const firstTemplate =
    fillCurve.segments.find((s) => s.start.kind !== "solid")?.start ??
    fillCurve.segments.find((s) => s.end.kind !== "solid")?.end ??
    fillCurve.at(0);

  const endpointsAt = (paint: Paint, t: number): readonly [Vec, Vec] => {
    const [minX, minY, bw, bh] = boundsAt(t);
    const ref = paint.kind === "solid" ? firstTemplate : paint;
    if (gradType === 2 && ref.kind === "radial") {
      const cx = minX + ref.center[0] * bw;
      const cy = minY + ref.center[1] * bh;
      const r = ref.radius * Math.max(bw, bh);
      return [[cx, cy], [cx + r, cy]];
    }
    if (ref.kind === "linear") {
      return [
        [minX + ref.from[0] * bw, minY + ref.from[1] * bh],
        [minX + ref.to[0] * bw, minY + ref.to[1] * bh],
      ];
    }
    if (ref.kind === "conic") {
      const rad = (ref.angle * Math.PI) / 180;
      const cx = minX + ref.center[0] * bw;
      const cy = minY + ref.center[1] * bh;
      const half = Math.max(bw, bh) * 0.5;
      return [
        [cx - half * Math.cos(rad), cy - half * Math.sin(rad)],
        [cx + half * Math.cos(rad), cy + half * Math.sin(rad)],
      ];
    }
    return [[minX, minY], [minX + bw, minY]];
  };

  const startCurve: Curve<Vec> = {
    exact: fillCurve.exact && sizeCurve.exact,
    segments: fillCurve.segments.map((seg) => ({
      from: seg.from,
      to: seg.to,
      start: endpointsAt(seg.start, seg.from)[0],
      end: endpointsAt(seg.end, seg.to)[0],
      ease: seg.ease,
      exact: seg.exact && sizeCurve.exact,
    })),
    at: (t) => endpointsAt(fillCurve.at(t), t)[0],
  };

  const endCurve: Curve<Vec> = {
    exact: fillCurve.exact && sizeCurve.exact,
    segments: fillCurve.segments.map((seg) => ({
      from: seg.from,
      to: seg.to,
      start: endpointsAt(seg.start, seg.from)[1],
      end: endpointsAt(seg.end, seg.to)[1],
      ease: seg.ease,
      exact: seg.exact && sizeCurve.exact,
    })),
    at: (t) => endpointsAt(fillCurve.at(t), t)[1],
  };

  const stopsCurve = mapCurve(fillCurve, (paint) => encodeGradientStops(paint, offsets, includeAlpha, ctx.precision));
  const loweredStops = lowerArray(stopsCurve, layerId, "fill", ctx, false, true);

  const grad: LottieGradientFillShape = {
    ty: "gf",
    t: gradType,
    s: lowerVec2(startCurve, layerId, "fill", ctx, false, false),
    e: lowerVec2(endCurve, layerId, "fill", ctx, false, false),
    g: {
      p: offsets.length,
      k: loweredStops.animated ? { a: 1, k: loweredStops.keyframes } : { a: 0, k: loweredStops.value },
    },
    o: staticHundredScalar,
    r: 1,
    ...(gradType === 2 ? { h: staticZeroScalar, a: staticZeroScalar } : {}),
    nm: "Gradient Fill",
  };
  return grad;
}

function buildStrokeShape(layerId: string, ctx: BuildContext): LottieStrokeShape | undefined {
  const widthCurve = track(ctx.ir, layerId, "strokeWidth", ctx.queryOptions);
  const wProp = lowerScalar(widthCurve, layerId, "strokeWidth", ctx, true);
  if (wProp.a === 0 && wProp.k === 0) return undefined;
  const colorCurve = track(ctx.ir, layerId, "strokeColor", ctx.queryOptions);
  return {
    ty: "st",
    c: lowerColor(colorCurve, layerId, "strokeColor", ctx, true),
    o: lowerScalar(mapCurve(colorCurve, (c) => Math.min(1, Math.max(0, c[3])) * 100), layerId, "strokeColor", ctx, false),
    w: wProp,
    lc: 1,
    lj: 1,
    ml: 10,
    nm: "Stroke",
  };
}

function buildMaskShape(
  layerId: string,
  shape: Extract<Layer, { readonly kind: "clip" }>["shape"],
  shift: Vec,
  ctx: BuildContext,
): ReadonlyArray<LottieMask> {
  if (shape.kind === "path") {
    const beziers = segmentsToBeziers(shape.segments, shift, ctx.precision);
    return beziers.map((bez, index): LottieMask => ({
      inv: false,
      mode: "a",
      pt: { a: 0, k: bez },
      o: staticHundredScalar,
      x: staticZeroScalar,
      nm: `clip-${index}`,
    }));
  }

  const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
  const radiusCurve = track(ctx.ir, layerId, "radius", ctx.queryOptions);
  const sizeStatic =
    sizeCurve.exact &&
    sizeCurve.segments.every(
      (s) =>
        s.start[0] === sizeCurve.at(0)[0] &&
        s.start[1] === sizeCurve.at(0)[1] &&
        s.end[0] === sizeCurve.at(0)[0] &&
        s.end[1] === sizeCurve.at(0)[1],
    );
  const radiusStatic =
    shape.kind === "ellipse" ||
    (radiusCurve.exact && radiusCurve.segments.every((s) => s.start === radiusCurve.at(0) && s.end === radiusCurve.at(0)));

  const shapeAt = (t: number): LottieBezier => {
    const [w, h] = sizeCurve.at(t);
    return shape.kind === "rect"
      ? rectToBezier(w, h, radiusCurve.at(t), shift, ctx.precision)
      : ellipseToBezier(w, h, shift, ctx.precision);
  };

  let pt: LottieShapeProp;
  if (ctx.duration <= 0 || (sizeStatic && radiusStatic)) {
    pt = { a: 0, k: shapeAt(0) };
  } else {
    const steps = Math.max(2, Math.ceil(ctx.duration * ctx.fps));
    const keyframes: LottieKeyframe<readonly [LottieBezier]>[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = (ctx.duration * i) / steps;
      const f = round(t * ctx.fps, ctx.precision);
      const bez = shapeAt(t);
      if (i < steps) {
        keyframes.push({
          t: f,
          s: [bez],
          o: { x: [0.333], y: [0.333] },
          i: { x: [0.667], y: [0.667] },
        });
      } else {
        keyframes.push({ t: f, s: [bez] });
      }
    }
    ctx.notes.push({
      feature: `layer.clip.${shape.kind}`,
      handling: "baked",
      layer: layerId,
      property: "size",
      detail: `animated clip mask shape baked at ${ctx.fps} fps`,
    });
    pt = { a: 1, k: keyframes };
  }

  return [
    {
      inv: false,
      mode: "a",
      pt,
      o: staticHundredScalar,
      x: staticZeroScalar,
      nm: "clip",
    },
  ];
}

function buildTextDocuments(
  layerId: string,
  layer: Extract<Layer, { readonly kind: "text" }>,
  ctx: BuildContext,
): { readonly docs: ReadonlyArray<{ readonly t: number; readonly s: LottieTextDocument }>; readonly fillAlpha: Curve<number> } {
  const contentCurve = track(ctx.ir, layerId, "content", ctx.queryOptions);
  const fillCurve = track(ctx.ir, layerId, "fill", ctx.queryOptions);
  const fontName = registerFont(ctx, layer.font, layer.weight);

  const kinds = paintKindsOf(fillCurve, ctx.duration);
  if ([...kinds].some((k) => k !== "solid")) {
    ctx.notes.push({
      feature: "paint.textGradient",
      handling: "approximated",
      layer: layerId,
      property: "fill",
      detail: "Lottie text documents only support solid RGB fill; sampled stop 0 color",
    });
  }

  const colorAt = (t: number): Color => samplePaintColor(fillCurve.at(t), 0);
  const docAt = (t: number): LottieTextDocument => {
    const c = colorAt(t);
    return {
      s: round(layer.fontSize, ctx.precision),
      f: fontName,
      t: contentCurve.at(t),
      j: 2,
      tr: 0,
      lh: round(layer.fontSize * 1.25, ctx.precision),
      ls: 0,
      fc: [round(c[0], ctx.precision), round(c[1], ctx.precision), round(c[2], ctx.precision)],
    };
  };

  const fillStatic =
    fillCurve.exact &&
    fillCurve.segments.every((seg) => {
      const a = samplePaintColor(seg.start, 0);
      const b = samplePaintColor(seg.end, 0);
      const c0 = colorAt(0);
      return (
        Math.abs(a[0] - c0[0]) <= 1e-6 &&
        Math.abs(a[1] - c0[1]) <= 1e-6 &&
        Math.abs(a[2] - c0[2]) <= 1e-6 &&
        Math.abs(b[0] - c0[0]) <= 1e-6 &&
        Math.abs(b[1] - c0[1]) <= 1e-6 &&
        Math.abs(b[2] - c0[2]) <= 1e-6
      );
    });

  const times: number[] = [0];
  for (const seg of contentCurve.segments) if (seg.from > 0 && seg.from <= ctx.duration) times.push(seg.from);
  if (!fillStatic && ctx.duration > 0) {
    const steps = Math.max(2, Math.ceil(ctx.duration * ctx.fps));
    for (let i = 1; i <= steps; i++) times.push((ctx.duration * i) / steps);
  }
  const uniqueTimes = times.toSorted((a, b) => a - b).filter((t, i, arr) => i === 0 || t - arr[i - 1]! > 1e-9);

  const docs: Array<{ readonly t: number; readonly s: LottieTextDocument }> = [];
  for (const t of uniqueTimes) {
    const next = docAt(t);
    const prev = docs[docs.length - 1]?.s;
    if (
      prev !== undefined &&
      prev.t === next.t &&
      prev.fc[0] === next.fc[0] &&
      prev.fc[1] === next.fc[1] &&
      prev.fc[2] === next.fc[2]
    ) {
      continue;
    }
    docs.push({ t: round(t * ctx.fps, ctx.precision), s: next });
  }

  return {
    docs,
    fillAlpha: mapCurve(fillCurve, (paint) => samplePaintColor(paint, 0)[3]),
  };
}

function emitSubtree(
  layerId: string,
  parentInd: number | undefined,
  ancestorOpacity: ReadonlyArray<Curve<number>>,
  ancestorVisible: ReadonlyArray<Curve<boolean>>,
  scope: CompScope,
  ctx: BuildContext,
): void {
  const layer = ctx.ir.layers[layerId];
  if (layer === undefined) return;

  const ownOpacity = track(ctx.ir, layerId, "opacity", ctx.queryOptions);
  const ownVisible = track(ctx.ir, layerId, "visible", ctx.queryOptions);
  const chainOpacity = [...ancestorOpacity, ownOpacity];
  const chainVisible = [...ancestorVisible, ownVisible];
  const effectiveOpacity = composeOpacityCurve(chainOpacity, chainVisible, ctx.duration);
  const parentField = parentInd === undefined ? {} : { parent: parentInd };

  switch (layer.kind) {
    case "group": {
      const ind = scope.nextInd++;
      const nullLayer: LottieNullLayer = {
        ddd: 0,
        ind,
        ty: 3,
        nm: layerId,
        sr: 1,
        ks: buildTransform(layerId, { exact: true, segments: [{ from: 0, to: ctx.duration, start: 100, end: 100, ease: { kind: "step" }, exact: true }], at: () => 100 }, [0, 0, 0], ctx),
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
        ...parentField,
      };
      for (let i = layer.children.length - 1; i >= 0; i--) {
        emitSubtree(layer.children[i]!, ind, chainOpacity, chainVisible, scope, ctx);
      }
      scope.layers.push(nullLayer);
      return;
    }

    case "clip": {
      const compId = `comp-${ctx.nextAssetId++}`;
      const [stageW, stageH] = ctx.ir.size;
      const compW = stageW * 2;
      const compH = stageH * 2;
      const shift: Vec = [stageW, stageH];

      const innerScope: CompScope = { nextInd: 1, layers: [] };
      const anchorInd = innerScope.nextInd++;
      const innerAnchor: LottieNullLayer = {
        ddd: 0,
        ind: anchorInd,
        ty: 3,
        nm: `${layerId}/origin`,
        sr: 1,
        ks: {
          o: staticHundredScalar,
          r: staticZeroScalar,
          p: { a: 0, k: [round(shift[0], ctx.precision), round(shift[1], ctx.precision), 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 0, k: [100, 100, 100] },
        },
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
      };

      for (let i = layer.children.length - 1; i >= 0; i--) {
        emitSubtree(layer.children[i]!, anchorInd, [], [], innerScope, ctx);
      }
      innerScope.layers.push(innerAnchor);

      ctx.assets.push({
        id: compId,
        nm: layerId,
        fr: ctx.fps,
        layers: innerScope.layers,
      });

      const masks = buildMaskShape(layerId, layer.shape, shift, ctx);
      const ind = scope.nextInd++;
      scope.layers.push({
        ddd: 0,
        ind,
        ty: 0,
        nm: layerId,
        refId: compId,
        w: round(compW, ctx.precision),
        h: round(compH, ctx.precision),
        sr: 1,
        ks: buildTransform(layerId, effectiveOpacity, [shift[0], shift[1], 0], ctx),
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
        hasMask: masks.length > 0,
        ...(masks.length > 0 ? { masksProperties: masks } : {}),
        ...parentField,
      });
      return;
    }

    case "rect": {
      const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
      const radiusCurve = track(ctx.ir, layerId, "radius", ctx.queryOptions);
      const geom: LottieShapeItem = {
        ty: "rc",
        d: 1,
        s: lowerVec2(sizeCurve, layerId, "size", ctx, false, true),
        p: staticZeroVec2,
        r: lowerScalar(radiusCurve, layerId, "radius", ctx, true),
        nm: "Rect",
      };
      const items: LottieShapeItem[] = [geom];
      const stroke = buildStrokeShape(layerId, ctx);
      if (stroke !== undefined) items.push(stroke);
      const fill = buildFillShape(layerId, layer, sizeCurve, ctx);
      if (fill !== undefined) items.push(fill);
      items.push(identityShapeTransform);

      const ind = scope.nextInd++;
      scope.layers.push({
        ddd: 0,
        ind,
        ty: 4,
        nm: layerId,
        sr: 1,
        ks: buildTransform(layerId, effectiveOpacity, [0, 0, 0], ctx),
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
        shapes: [{ ty: "gr", it: items, nm: layerId, np: items.length, cix: 2 }],
        ...parentField,
      });
      return;
    }

    case "ellipse": {
      const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
      const geom: LottieShapeItem = {
        ty: "el",
        d: 1,
        s: lowerVec2(sizeCurve, layerId, "size", ctx, false, true),
        p: staticZeroVec2,
        nm: "Ellipse",
      };
      const items: LottieShapeItem[] = [geom];
      const stroke = buildStrokeShape(layerId, ctx);
      if (stroke !== undefined) items.push(stroke);
      const fill = buildFillShape(layerId, layer, sizeCurve, ctx);
      if (fill !== undefined) items.push(fill);
      items.push(identityShapeTransform);

      const ind = scope.nextInd++;
      scope.layers.push({
        ddd: 0,
        ind,
        ty: 4,
        nm: layerId,
        sr: 1,
        ks: buildTransform(layerId, effectiveOpacity, [0, 0, 0], ctx),
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
        shapes: [{ ty: "gr", it: items, nm: layerId, np: items.length, cix: 2 }],
        ...parentField,
      });
      return;
    }

    case "path": {
      const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
      const beziers = segmentsToBeziers(layer.segments, [0, 0], ctx.precision);
      const items: LottieShapeItem[] = beziers.map((bez, i) => ({
        ty: "sh",
        d: 1,
        ks: { a: 0, k: bez },
        nm: `Path ${i + 1}`,
      }));
      const stroke = buildStrokeShape(layerId, ctx);
      if (stroke !== undefined) items.push(stroke);
      const fill = buildFillShape(layerId, layer, sizeCurve, ctx);
      if (fill !== undefined) items.push(fill);
      items.push(identityShapeTransform);

      const ind = scope.nextInd++;
      scope.layers.push({
        ddd: 0,
        ind,
        ty: 4,
        nm: layerId,
        sr: 1,
        ks: buildTransform(layerId, effectiveOpacity, [0, 0, 0], ctx),
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
        shapes: [{ ty: "gr", it: items, nm: layerId, np: items.length, cix: 2 }],
        ...parentField,
      });
      return;
    }

    case "text": {
      const { docs, fillAlpha } = buildTextDocuments(layerId, layer, ctx);
      const textOpacity = composeOpacityCurve([...chainOpacity, fillAlpha], chainVisible, ctx.duration);
      const ind = scope.nextInd++;
      scope.layers.push({
        ddd: 0,
        ind,
        ty: 5,
        nm: layerId,
        sr: 1,
        ks: buildTransform(layerId, textOpacity, [0, -layer.fontSize * 0.35, 0], ctx),
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
        t: {
          d: { k: docs },
          p: {},
          m: { g: 1, a: staticZeroVec2 },
          a: [],
        },
        ...parentField,
      });
      return;
    }

    case "image": {
      const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
      const [baseW, baseH] = sizeCurve.at(0);
      const safeW = baseW > 0 ? baseW : 1;
      const safeH = baseH > 0 ? baseH : 1;
      const assetId = `img-${ctx.nextAssetId++}`;
      const embedded: 0 | 1 = layer.src.startsWith("data:") ? 1 : 0;
      ctx.assets.push({
        id: assetId,
        w: round(safeW, ctx.precision),
        h: round(safeH, ctx.precision),
        u: "",
        p: layer.src,
        e: embedded,
      });
      const rawScale = track(ctx.ir, layerId, "scale", ctx.queryOptions);
      const combinedScale: Curve<readonly [number, number, number]> = {
        exact: rawScale.exact && sizeCurve.exact,
        segments: sizeCurve.segments.map((seg) => ({
          from: seg.from,
          to: seg.to,
          start: [(seg.start[0] / safeW) * rawScale.at(seg.from)[0] * 100, (seg.start[1] / safeH) * rawScale.at(seg.from)[1] * 100, 100],
          end: [(seg.end[0] / safeW) * rawScale.at(seg.to)[0] * 100, (seg.end[1] / safeH) * rawScale.at(seg.to)[1] * 100, 100],
          ease: seg.ease,
          exact: seg.exact && rawScale.exact,
        })),
        at: (t) => {
          const [w, h] = sizeCurve.at(t);
          const [sx, sy] = rawScale.at(t);
          return [(w / safeW) * sx * 100, (h / safeH) * sy * 100, 100];
        },
      };

      const ind = scope.nextInd++;
      scope.layers.push({
        ddd: 0,
        ind,
        ty: 2,
        nm: layerId,
        refId: assetId,
        sr: 1,
        ks: buildTransform(layerId, effectiveOpacity, [safeW / 2, safeH / 2, 0], ctx, combinedScale),
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
        ...parentField,
      });
      return;
    }

    case "hole": {
      const [w, h] = track(ctx.ir, layerId, "size", ctx.queryOptions).at(0);
      ctx.notes.push({
        feature: "layer.hole",
        handling: "dropped",
        layer: layerId,
        detail: `host hole (${round(w, ctx.precision)}x${round(h, ctx.precision)}) has no standalone Lottie content; emitted empty null placeholder`,
      });
      const ind = scope.nextInd++;
      scope.layers.push({
        ddd: 0,
        ind,
        ty: 3,
        nm: layerId,
        sr: 1,
        ks: buildTransform(layerId, effectiveOpacity, [0, 0, 0], ctx),
        ao: 0,
        ip: 0,
        op: ctx.opFrames,
        st: 0,
        bm: 0,
        ...parentField,
      });
      return;
    }
  }
}

export function renderLottie(
  ir: SceneIR,
  duration: number,
  options: LottieOptions = {},
): { readonly animation: LottieAnimation; readonly notes: ReadonlyArray<FeatureNote> } {
  const notes: FeatureNote[] = [];
  if (Object.keys(ir.params).length > 0) {
    notes.push({
      feature: "interactive",
      handling: "baked",
      detail: `interactive params (${Object.keys(ir.params).join(", ")}) baked for the emitted trace`,
    });
  }

  const fps = options.fps ?? 60;
  const precision = options.precision ?? 4;
  const opFrames = round(Math.max(1, duration * fps), precision);

  const ctx: BuildContext = {
    ir,
    duration,
    fps,
    precision,
    notes,
    opFrames,
    queryOptions: {
      ...(options.params === undefined ? {} : { params: options.params }),
      ...(options.events === undefined ? {} : { events: options.events }),
      until: duration,
    },
    assets: [],
    fonts: new Map(),
    nextAssetId: 0,
  };

  const scope: CompScope = { nextInd: 1, layers: [] };
  const rootLayer = ir.layers[ir.root];
  if (rootLayer?.kind === "group") {
    const rootOpacity = track(ir, ir.root, "opacity", ctx.queryOptions);
    const rootVisible = track(ir, ir.root, "visible", ctx.queryOptions);
    const rootOffset = track(ir, ir.root, "offset", ctx.queryOptions);
    const rootRotate = track(ir, ir.root, "rotate", ctx.queryOptions);
    const rootScale = track(ir, ir.root, "scale", ctx.queryOptions);
    const rootIdentity =
      rootOffset.exact &&
      rootOffset.segments.every((s) => s.start[0] === 0 && s.start[1] === 0 && s.end[0] === 0 && s.end[1] === 0) &&
      rootRotate.exact &&
      rootRotate.segments.every((s) => s.start === 0 && s.end === 0) &&
      rootScale.exact &&
      rootScale.segments.every((s) => s.start[0] === 1 && s.start[1] === 1 && s.end[0] === 1 && s.end[1] === 1);

    if (rootIdentity) {
      for (let i = rootLayer.children.length - 1; i >= 0; i--) {
        emitSubtree(rootLayer.children[i]!, undefined, [rootOpacity], [rootVisible], scope, ctx);
      }
    } else {
      emitSubtree(ir.root, undefined, [], [], scope, ctx);
    }
  } else {
    emitSubtree(ir.root, undefined, [], [], scope, ctx);
  }

  const animation: LottieAnimation = {
    v: "5.7.4",
    fr: fps,
    ip: 0,
    op: opFrames,
    w: round(ir.size[0], precision),
    h: round(ir.size[1], precision),
    nm: options.name ?? "motionir",
    ddd: 0,
    assets: ctx.assets,
    layers: scope.layers,
    ...(ctx.fonts.size > 0 ? { fonts: { list: [...ctx.fonts.values()] } } : {}),
  };

  return { animation, notes };
}
