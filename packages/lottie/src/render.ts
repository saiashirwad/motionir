import type {
  ClipShape,
  Color,
  Layer,
  Paint,
  Property,
  SceneIR,
  Vec,
} from "motionir";
import { track, type Curve } from "motionir/query";
import {
  atomizeCurve,
  clamp,
  combineCurves,
  firstPaintOf,
  initTargetContext,
  isContainer,
  isOvershoot,
  isStaticCurve,
  mapCurve,
  own,
  paintIsTransparent,
  paintKindsOf,
  pathBounds,
  samplePaintColor,
  unifiedOffsets,
  type EmitOptions,
  type FeatureNote,
  type TargetContext,
} from "motionir/target";
import {
  composeOpacityCurve,
  ellipseToBezier,
  encodeGradientStops,
  handlesFor,
  lowerArray,
  lowerColor,
  lowerScalar,
  lowerVec2,
  lowerVec3,
  rectToBezier,
  round,
  segmentsToBeziers,
} from "./lower.ts";
import type {
  LottieAnimation,
  LottieAsset,
  LottieBezier,
  LottieColor,
  LottieFillShape,
  LottieFont,
  LottieGradientFillShape,
  LottieKeyframe,
  LottieLayer,
  LottieMask,
  LottieNullLayer,
  LottieScalar,
  LottieShapeItem,
  LottieShapeProp,
  LottieShapeTransform,
  LottieStrokeDash,
  LottieStrokeShape,
  LottieTextDocument,
  LottieTrimPath,
  LottieTransform,
} from "./types.ts";

export interface LottieOptions extends EmitOptions {
  readonly name?: string;
}

interface BuildContext extends TargetContext {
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

const sameVec = (a: Vec, b: Vec): boolean => a[0] === b[0] && a[1] === b[1];

const justification = { start: 0, end: 1, middle: 2 } as const;

const weightStyle = (weight: number): string => {
  if (weight >= 700) return "Bold";
  if (weight >= 600) return "SemiBold";
  if (weight >= 500) return "Medium";
  return "Regular";
};

function registerFont(
  ctx: BuildContext,
  family: string,
  weight: number,
): string {
  const fName = `${family}-${weight}`;
  if (!ctx.fonts.has(fName))
    ctx.fonts.set(fName, {
      fName,
      fFamily: family,
      fStyle: weightStyle(weight),
      fWeight: String(weight),
      ascent: 75,
    });
  return fName;
}

function layerBase(
  ind: number,
  nm: string,
  ks: LottieTransform,
  ctx: BuildContext,
  parentInd?: number,
) {
  return {
    ddd: 0 as const,
    ind,
    nm,
    sr: 1 as const,
    ks,
    ao: 0 as const,
    ip: 0,
    op: ctx.opFrames,
    st: 0 as const,
    bm: 0 as const,
    ...(parentInd === undefined ? {} : { parent: parentInd }),
  };
}

function lowerColorAndOpacity(
  colorCurve: Curve<Color>,
  layerId: string,
  property: Property,
  ctx: BuildContext,
): { readonly c: LottieColor; readonly o: LottieScalar } {
  return {
    c: lowerColor(colorCurve, layerId, property, ctx, true),
    o: lowerScalar(
      mapCurve(colorCurve, (c) => clamp(c[3], 0, 1) * 100),
      layerId,
      property,
      ctx,
      false,
    ),
  };
}

function buildTransform(
  layerId: string,
  effectiveOpacity: Curve<number>,
  anchor: readonly [number, number, number],
  ctx: BuildContext,
  scaleOverride?: Curve<readonly [number, number, number]>,
): LottieTransform {
  const offsetCurve = track(ctx.ir, layerId, "offset", ctx.queryOptions);
  const pivotCurve = track(ctx.ir, layerId, "pivot", ctx.queryOptions);
  const rotateCurve = track(ctx.ir, layerId, "rotate", ctx.queryOptions);
  const scaleCurve =
    scaleOverride ??
    mapCurve(
      track(ctx.ir, layerId, "scale", ctx.queryOptions),
      ([sx, sy]): readonly [number, number, number] => [
        sx * 100,
        sy * 100,
        100,
      ],
    );

  const hasPivot =
    !isStaticCurve(pivotCurve, sameVec) ||
    Math.abs(pivotCurve.at(0)[0]) >= 1e-9 ||
    Math.abs(pivotCurve.at(0)[1]) >= 1e-9;
  const positionCurve = hasPivot
    ? combineCurves(
        offsetCurve,
        pivotCurve,
        ctx.duration,
        sameVec,
        sameVec,
        ([ox, oy], [px, py]): readonly [number, number, number] => [
          ox + px,
          oy + py,
          0,
        ],
        () => true,
      )
    : mapCurve(offsetCurve, ([x, y]): readonly [number, number, number] => [
        x,
        y,
        0,
      ]);
  const anchorProp = hasPivot
    ? lowerVec3(
        mapCurve(pivotCurve, ([px, py]): readonly [number, number, number] => [
          anchor[0] + px,
          anchor[1] + py,
          anchor[2],
        ]),
        layerId,
        "pivot",
        ctx,
        false,
        true,
      )
    : {
        a: 0 as const,
        k: [
          round(anchor[0], ctx.precision),
          round(anchor[1], ctx.precision),
          round(anchor[2], ctx.precision),
        ] as readonly [number, number, number],
      };

  return {
    o: lowerScalar(effectiveOpacity, layerId, "opacity", ctx, true),
    r: lowerScalar(rotateCurve, layerId, "rotate", ctx, true),
    p: lowerVec3(positionCurve, layerId, "offset", ctx, true, true),
    a: anchorProp,
    s: lowerVec3(scaleCurve, layerId, "scale", ctx, false, true),
  };
}

function buildFillShape(
  layerId: string,
  layer: Layer,
  sizeCurve: Curve<Vec>,
  ctx: BuildContext,
): LottieFillShape | LottieGradientFillShape | undefined {
  const fillCurve = track(ctx.ir, layerId, "fill", ctx.queryOptions);
  if (paintIsTransparent(fillCurve, ctx.duration)) return undefined;

  const nonSolid = [...paintKindsOf(fillCurve, ctx.duration)].filter(
    (k) => k !== "solid",
  );
  if (nonSolid.length === 0) {
    const colorCurve = mapCurve(fillCurve, (p): Color =>
      p.kind === "solid" ? p.color : [0, 0, 0, 0],
    );
    return {
      ty: "fl",
      ...lowerColorAndOpacity(colorCurve, layerId, "fill", ctx),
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
      handling: "dropped",
      layer: layerId,
      property: "fill",
      detail:
        "Lottie has no native conic gradient; fell back to an angled linear gradient fill",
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
  const offsets = unifiedOffsets(fillCurve, ctx.duration);
  const hasAnyAlpha = (paint: Paint): boolean =>
    offsets.some((off) => samplePaintColor(paint, off)[3] < 1 - 1e-6);
  const includeAlpha =
    hasAnyAlpha(fillCurve.at(0)) ||
    (ctx.duration > 0 && hasAnyAlpha(fillCurve.at(ctx.duration))) ||
    fillCurve.segments.some((s) => hasAnyAlpha(s.start) || hasAnyAlpha(s.end));

  const firstTemplate = firstPaintOf(fillCurve) ?? fillCurve.at(0);

  const pathBox =
    layer.kind === "path"
      ? pathBounds(track(ctx.ir, layerId, "segments", ctx.queryOptions).at(0))
      : undefined;

  const endpointsFor = (paint: Paint, size: Vec): readonly [Vec, Vec] => {
    const minX = pathBox !== undefined ? pathBox.min[0] : -size[0] / 2;
    const minY = pathBox !== undefined ? pathBox.min[1] : -size[1] / 2;
    const bw =
      pathBox !== undefined ? pathBox.max[0] - pathBox.min[0] : size[0];
    const bh =
      pathBox !== undefined ? pathBox.max[1] - pathBox.min[1] : size[1];
    const ref = paint.kind === "solid" ? firstTemplate : paint;
    if (gradType === 2 && ref.kind === "radial") {
      const cx = minX + ref.center[0] * bw;
      const cy = minY + ref.center[1] * bh;
      const r = ref.radius * Math.max(bw, bh);
      return [
        [cx, cy],
        [cx + r, cy],
      ];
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
    return [
      [minX, minY],
      [minX + bw, minY],
    ];
  };

  const samePaintGeom = (a: Paint, b: Paint): boolean => {
    const ra = a.kind === "solid" ? firstTemplate : a;
    const rb = b.kind === "solid" ? firstTemplate : b;
    if (ra.kind !== rb.kind) return false;
    if (ra.kind === "linear" && rb.kind === "linear")
      return sameVec(ra.from, rb.from) && sameVec(ra.to, rb.to);
    if (ra.kind === "radial" && rb.kind === "radial")
      return sameVec(ra.center, rb.center) && ra.radius === rb.radius;
    if (ra.kind === "conic" && rb.kind === "conic")
      return sameVec(ra.center, rb.center) && ra.angle === rb.angle;
    return true;
  };

  const endpointCurve = (which: 0 | 1): Curve<Vec> =>
    pathBox !== undefined
      ? mapCurve(fillCurve, (p) => endpointsFor(p, [0, 0])[which])
      : combineCurves(
          fillCurve,
          sizeCurve,
          ctx.duration,
          samePaintGeom,
          sameVec,
          (p, sz) => endpointsFor(p, sz)[which],
          (active, aSeg, bSeg, pVal) => {
            if (active === "a")
              return aSeg !== undefined && aSeg.start.kind === aSeg.end.kind;
            if (bSeg === undefined) return false;
            const ref = pVal.kind === "solid" ? firstTemplate : pVal;
            if (ref.kind === "linear") return true;
            if (gradType === 2 && which === 0) return true;
            if (isOvershoot(bSeg.ease)) return false;
            const [w0, h0] = bSeg.start;
            const [w1, h1] = bSeg.end;
            return (w0 >= h0 && w1 >= h1) || (h0 >= w0 && h1 >= w1);
          },
        );

  const stopsCurve = mapCurve(fillCurve, (paint) =>
    encodeGradientStops(paint, offsets, includeAlpha, ctx.precision),
  );
  const loweredStops = lowerArray(
    stopsCurve,
    layerId,
    "fill",
    ctx,
    false,
    true,
  );

  return {
    ty: "gf",
    t: gradType,
    s: lowerVec2(endpointCurve(0), layerId, "fill", ctx, false, false),
    e: lowerVec2(endpointCurve(1), layerId, "fill", ctx, false, false),
    g: {
      p: offsets.length,
      k: loweredStops.animated
        ? { a: 1, k: loweredStops.keyframes }
        : { a: 0, k: loweredStops.value },
    },
    o: staticHundredScalar,
    r: 1,
    ...(gradType === 2 ? { h: staticZeroScalar, a: staticZeroScalar } : {}),
    nm: "Gradient Fill",
  };
}

const capCode = { butt: 1, round: 2, square: 3 } as const;
const joinCode = { miter: 1, round: 2, bevel: 3 } as const;

function buildStrokeDashes(
  dash: ReadonlyArray<number> | undefined,
  precision: number,
): ReadonlyArray<LottieStrokeDash> | undefined {
  if (dash === undefined || dash.length === 0) return undefined;
  const values = dash.length % 2 === 1 ? [...dash, ...dash] : dash;
  return values.map((val, i) => ({
    n: i % 2 === 0 ? "d" : "g",
    v: { a: 0, k: round(val, precision) },
    nm: i % 2 === 0 ? `dash-${i}` : `gap-${i}`,
  }));
}

function trimMetaOf(layerId: string, ctx: BuildContext) {
  const trimCurve = track(ctx.ir, layerId, "strokeTrim", ctx.queryOptions);
  const isStatic = isStaticCurve(trimCurve, sameVec);
  const [s0, e0] = trimCurve.at(0);
  const active = !isStatic || s0 > 1e-6 || e0 < 1 - 1e-6;
  return { trimCurve, isStatic, active };
}

function buildTrimPath(
  layerId: string,
  ctx: BuildContext,
): LottieTrimPath | undefined {
  const { trimCurve, active } = trimMetaOf(layerId, ctx);
  if (!active) return undefined;
  return {
    ty: "tm",
    s: lowerScalar(
      mapCurve(trimCurve, ([s]) => clamp(s, 0, 1) * 100),
      layerId,
      "strokeTrim",
      ctx,
      true,
    ),
    e: lowerScalar(
      mapCurve(trimCurve, ([, e]) => clamp(e, 0, 1) * 100),
      layerId,
      "strokeTrim",
      ctx,
      false,
    ),
    o: staticZeroScalar,
    m: 2,
    nm: "Trim Paths",
  };
}

function buildStrokeShape(
  layerId: string,
  layer: Layer,
  ctx: BuildContext,
): LottieStrokeShape | undefined {
  const wProp = lowerScalar(
    track(ctx.ir, layerId, "strokeWidth", ctx.queryOptions),
    layerId,
    "strokeWidth",
    ctx,
    true,
  );
  if (wProp.a === 0 && wProp.k === 0) return undefined;
  const style =
    layer.kind === "rect" || layer.kind === "ellipse" || layer.kind === "path"
      ? layer.stroke
      : undefined;
  const d = buildStrokeDashes(style?.dash, ctx.precision);
  return {
    ty: "st",
    ...lowerColorAndOpacity(
      track(ctx.ir, layerId, "strokeColor", ctx.queryOptions),
      layerId,
      "strokeColor",
      ctx,
    ),
    w: wProp,
    lc: capCode[style?.cap ?? "butt"],
    lj: joinCode[style?.join ?? "miter"],
    ml: 10,
    ...(d !== undefined ? { d } : {}),
    nm: "Stroke",
  };
}

function buildMaskShape(
  layerId: string,
  shape: ClipShape,
  shift: Vec,
  ctx: BuildContext,
): ReadonlyArray<LottieMask> {
  if (shape.kind === "path") {
    return segmentsToBeziers(shape.segments, shift, ctx.precision).map(
      (bez, index): LottieMask => ({
        inv: false,
        mode: "a",
        pt: { a: 0, k: bez },
        o: staticHundredScalar,
        x: staticZeroScalar,
        nm: `clip-${index}`,
      }),
    );
  }

  const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
  const radiusCurve = track(ctx.ir, layerId, "radius", ctx.queryOptions);
  const sizeStatic = isStaticCurve(sizeCurve, sameVec);
  const radiusStatic =
    shape.kind === "ellipse" || isStaticCurve(radiusCurve, (a, b) => a === b);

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
    const linearHandles = handlesFor({ kind: "linear" }, 1, ctx.precision);
    const keyframes: LottieKeyframe<readonly [LottieBezier]>[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = (ctx.duration * i) / steps;
      const f = round(t * ctx.fps, ctx.precision);
      const bez = shapeAt(t);
      keyframes.push(
        i < steps ? { t: f, s: [bez], ...linearHandles } : { t: f, s: [bez] },
      );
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
): {
  readonly docs: ReadonlyArray<{
    readonly t: number;
    readonly s: LottieTextDocument;
  }>;
  readonly fillAlpha: Curve<number>;
} {
  const contentCurve = track(ctx.ir, layerId, "content", ctx.queryOptions);
  const fillCurve = track(ctx.ir, layerId, "fill", ctx.queryOptions);
  const fontName = registerFont(ctx, layer.font, layer.weight);

  if ([...paintKindsOf(fillCurve, ctx.duration)].some((k) => k !== "solid")) {
    ctx.notes.push({
      feature: "paint.textGradient",
      handling: "dropped",
      layer: layerId,
      property: "fill",
      detail:
        "Lottie text documents only support solid RGB fill; fell back to stop 0 color",
    });
  }

  const contentAt = (t: number): string => {
    for (const seg of contentCurve.segments) {
      if (seg.to > seg.from && seg.from <= t + 1e-12 && t < seg.to - 1e-12)
        return seg.start;
    }
    return contentCurve.at(t);
  };
  const colorAt = (t: number): Color => samplePaintColor(fillCurve.at(t), 0);
  const docAt = (t: number): LottieTextDocument => {
    const c = colorAt(t);
    return {
      s: round(layer.fontSize, ctx.precision),
      f: fontName,
      t: contentAt(t),
      j: justification[layer.anchor],
      tr: 0,
      lh: round(layer.fontSize * 1.25, ctx.precision),
      ls: 0,
      fc: [
        round(c[0], ctx.precision),
        round(c[1], ctx.precision),
        round(c[2], ctx.precision),
      ],
    };
  };

  const fillStatic = isStaticCurve(fillCurve, (a, b) => {
    const ca = samplePaintColor(a, 0);
    const cb = samplePaintColor(b, 0);
    return (
      Math.abs(ca[0] - cb[0]) <= 1e-6 &&
      Math.abs(ca[1] - cb[1]) <= 1e-6 &&
      Math.abs(ca[2] - cb[2]) <= 1e-6
    );
  });

  const times: number[] = [0];
  for (const seg of contentCurve.segments)
    if (seg.from > 0 && seg.from <= ctx.duration) times.push(seg.from);
  if (ctx.duration > 0) times.push(ctx.duration);
  if (!fillStatic && ctx.duration > 0) {
    const steps = Math.max(2, Math.ceil(ctx.duration * ctx.fps));
    for (let i = 1; i <= steps; i++) times.push((ctx.duration * i) / steps);
  }
  const uniqueTimes = times
    .toSorted((a, b) => a - b)
    .filter((t, i, arr) => i === 0 || t - arr[i - 1]! > 1e-9);

  const docs: Array<{ readonly t: number; readonly s: LottieTextDocument }> =
    [];
  for (const t of uniqueTimes) {
    const next = docAt(t);
    const prev = docs[docs.length - 1]?.s;
    if (
      prev !== undefined &&
      prev.t === next.t &&
      prev.fc[0] === next.fc[0] &&
      prev.fc[1] === next.fc[1] &&
      prev.fc[2] === next.fc[2]
    )
      continue;
    docs.push({ t: round(t * ctx.fps, ctx.precision), s: next });
  }

  return {
    docs,
    fillAlpha: mapCurve(fillCurve, (paint) => samplePaintColor(paint, 0)[3]),
  };
}

function buildBezierGeomProp(
  layerId: string,
  kind: "rect" | "ellipse",
  sizeCurve: Curve<Vec>,
  radiusCurve: Curve<number>,
  ctx: BuildContext,
): LottieShapeProp {
  const shapeAt = (t: number): LottieBezier => {
    const [w, h] = sizeCurve.at(t);
    return kind === "rect"
      ? rectToBezier(w, h, radiusCurve.at(t), [0, 0], ctx.precision)
      : ellipseToBezier(w, h, [0, 0], ctx.precision);
  };
  const isStatic =
    ctx.duration <= 0 ||
    (isStaticCurve(sizeCurve, sameVec) &&
      (kind === "ellipse" || isStaticCurve(radiusCurve, (a, b) => a === b)));
  if (isStatic) return { a: 0, k: shapeAt(0) };
  const steps = Math.max(2, Math.ceil(ctx.duration * ctx.fps));
  const linearHandles = handlesFor({ kind: "linear" }, 1, ctx.precision);
  const keyframes: LottieKeyframe<readonly [LottieBezier]>[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (ctx.duration * i) / steps;
    const f = round(t * ctx.fps, ctx.precision);
    const bez = shapeAt(t);
    keyframes.push(
      i < steps ? { t: f, s: [bez], ...linearHandles } : { t: f, s: [bez] },
    );
  }
  return { a: 1, k: keyframes };
}

function pushShapeLayer(
  layerId: string,
  layer: Layer,
  geom: ReadonlyArray<LottieShapeItem>,
  sizeCurve: Curve<Vec>,
  effectiveOpacity: Curve<number>,
  parentInd: number | undefined,
  scope: CompScope,
  ctx: BuildContext,
): void {
  const stroke = buildStrokeShape(layerId, layer, ctx);
  const fill = buildFillShape(layerId, layer, sizeCurve, ctx);
  const trim = stroke !== undefined ? buildTrimPath(layerId, ctx) : undefined;

  let shapes: ReadonlyArray<LottieShapeItem>;
  if (trim !== undefined && stroke !== undefined && fill !== undefined) {
    const strokeItems: LottieShapeItem[] = [
      ...geom,
      stroke,
      trim,
      identityShapeTransform,
    ];
    const fillItems: LottieShapeItem[] = [
      ...geom,
      fill,
      identityShapeTransform,
    ];
    shapes = [
      {
        ty: "gr",
        it: strokeItems,
        nm: `${layerId}-stroke`,
        np: strokeItems.length,
        cix: 2,
      },
      {
        ty: "gr",
        it: fillItems,
        nm: `${layerId}-fill`,
        np: fillItems.length,
        cix: 2,
      },
    ];
  } else {
    const items: LottieShapeItem[] = [...geom];
    if (stroke !== undefined) items.push(stroke);
    if (fill !== undefined) items.push(fill);
    if (trim !== undefined) items.push(trim);
    items.push(identityShapeTransform);
    shapes = [{ ty: "gr", it: items, nm: layerId, np: items.length, cix: 2 }];
  }

  scope.layers.push({
    ...layerBase(
      scope.nextInd++,
      layerId,
      buildTransform(layerId, effectiveOpacity, [0, 0, 0], ctx),
      ctx,
      parentInd,
    ),
    ty: 4,
    shapes,
  });
}

function hasTranslucentOpacity(
  curve: Curve<number>,
  duration: number,
): boolean {
  const mid = (v: number) => v > 1e-6 && v < 1 - 1e-6;
  if (mid(curve.at(0))) return true;
  if (duration > 0 && mid(curve.at(duration))) return true;
  for (const seg of curve.segments) {
    if (seg.to <= seg.from) continue;
    if (!seg.exact) return true;
    if (mid(seg.start) || mid(seg.end)) return true;
    if (seg.ease.kind !== "step" && Math.abs(seg.start - seg.end) > 1e-6)
      return true;
  }
  return false;
}

function groupNeedsIsolation(
  layer: Extract<Layer, { readonly kind: "group" }>,
  localOpacity: Curve<number>,
  ctx: BuildContext,
): boolean {
  if (layer.children.length === 0) return false;
  if (!hasTranslucentOpacity(localOpacity, ctx.duration)) return false;
  if (layer.children.length > 1) return true;
  const only = own(ctx.ir.layers, layer.children[0]!);
  return only !== undefined && isContainer(only);
}

function emitPrecomp(
  layerId: string,
  children: ReadonlyArray<string>,
  effectiveOpacity: Curve<number>,
  parentInd: number | undefined,
  scope: CompScope,
  ctx: BuildContext,
  clipShape?: ClipShape,
): void {
  const compId = `comp-${ctx.nextAssetId++}`;
  const [stageW, stageH] = ctx.ir.size;
  const extent = Math.max(stageW, stageH);
  const shift: Vec = [extent, extent];

  const innerScope: CompScope = { nextInd: 1, layers: [] };
  const anchorInd = innerScope.nextInd++;
  const innerAnchor: LottieNullLayer = {
    ...layerBase(
      anchorInd,
      `${layerId}/origin`,
      {
        o: staticHundredScalar,
        r: staticZeroScalar,
        p: {
          a: 0,
          k: [
            round(shift[0], ctx.precision),
            round(shift[1], ctx.precision),
            0,
          ],
        },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ctx,
    ),
    ty: 3,
  };

  for (let i = children.length - 1; i >= 0; i--) {
    emitSubtree(children[i]!, anchorInd, [], [], innerScope, ctx);
  }
  innerScope.layers.push(innerAnchor);
  ctx.assets.push({
    id: compId,
    nm: layerId,
    fr: ctx.fps,
    layers: innerScope.layers,
  });

  const masks =
    clipShape === undefined
      ? []
      : buildMaskShape(layerId, clipShape, shift, ctx);
  scope.layers.push({
    ...layerBase(
      scope.nextInd++,
      layerId,
      buildTransform(layerId, effectiveOpacity, [shift[0], shift[1], 0], ctx),
      ctx,
      parentInd,
    ),
    ty: 0,
    refId: compId,
    w: round(extent * 2, ctx.precision),
    h: round(extent * 2, ctx.precision),
    ...(masks.length > 0 ? { hasMask: true, masksProperties: masks } : {}),
  });
}

function emitSubtree(
  layerId: string,
  parentInd: number | undefined,
  ancestorOpacity: ReadonlyArray<Curve<number>>,
  ancestorVisible: ReadonlyArray<Curve<boolean>>,
  scope: CompScope,
  ctx: BuildContext,
): void {
  const layer = own(ctx.ir.layers, layerId);
  if (layer === undefined) return;

  const localOpacity = track(ctx.ir, layerId, "opacity", ctx.queryOptions);
  const chainOpacity = [...ancestorOpacity, localOpacity];
  const chainVisible = [
    ...ancestorVisible,
    track(ctx.ir, layerId, "visible", ctx.queryOptions),
  ];
  const effectiveOpacity = composeOpacityCurve(
    chainOpacity,
    chainVisible,
    ctx.duration,
  );

  switch (layer.kind) {
    case "group": {
      if (
        layer.clip !== undefined ||
        groupNeedsIsolation(layer, localOpacity, ctx)
      ) {
        emitPrecomp(
          layerId,
          layer.children,
          effectiveOpacity,
          parentInd,
          scope,
          ctx,
          layer.clip,
        );
        return;
      }
      const ind = scope.nextInd++;
      const fullOpacity: Curve<number> = {
        exact: true,
        segments: [
          {
            from: 0,
            to: ctx.duration,
            start: 100,
            end: 100,
            ease: { kind: "step" },
            exact: true,
          },
        ],
        at: () => 100,
      };
      const nullLayer: LottieNullLayer = {
        ...layerBase(
          ind,
          layerId,
          buildTransform(layerId, fullOpacity, [0, 0, 0], ctx),
          ctx,
          parentInd,
        ),
        ty: 3,
      };
      for (let i = layer.children.length - 1; i >= 0; i--) {
        emitSubtree(
          layer.children[i]!,
          ind,
          chainOpacity,
          chainVisible,
          scope,
          ctx,
        );
      }
      scope.layers.push(nullLayer);
      return;
    }

    case "rect": {
      const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
      const radiusCurve = track(ctx.ir, layerId, "radius", ctx.queryOptions);
      const needsPath =
        trimMetaOf(layerId, ctx).active ||
        (layer.stroke?.dash?.length ?? 0) > 0;
      const geom: LottieShapeItem = needsPath
        ? {
            ty: "sh",
            d: 1,
            ks: buildBezierGeomProp(
              layerId,
              "rect",
              sizeCurve,
              radiusCurve,
              ctx,
            ),
            nm: "Rect",
          }
        : {
            ty: "rc",
            d: 1,
            s: lowerVec2(sizeCurve, layerId, "size", ctx, false, true),
            p: staticZeroVec2,
            r: lowerScalar(radiusCurve, layerId, "radius", ctx, true),
            nm: "Rect",
          };
      pushShapeLayer(
        layerId,
        layer,
        [geom],
        sizeCurve,
        effectiveOpacity,
        parentInd,
        scope,
        ctx,
      );
      return;
    }

    case "ellipse": {
      const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
      const needsPath =
        trimMetaOf(layerId, ctx).active ||
        (layer.stroke?.dash?.length ?? 0) > 0;
      const geom: LottieShapeItem = needsPath
        ? {
            ty: "sh",
            d: 1,
            ks: buildBezierGeomProp(
              layerId,
              "ellipse",
              sizeCurve,
              track(ctx.ir, layerId, "radius", ctx.queryOptions),
              ctx,
            ),
            nm: "Ellipse",
          }
        : {
            ty: "el",
            d: 1,
            s: lowerVec2(sizeCurve, layerId, "size", ctx, false, true),
            p: staticZeroVec2,
            nm: "Ellipse",
          };
      pushShapeLayer(
        layerId,
        layer,
        [geom],
        sizeCurve,
        effectiveOpacity,
        parentInd,
        scope,
        ctx,
      );
      return;
    }

    case "path": {
      const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
      const segmentsCurve = track(
        ctx.ir,
        layerId,
        "segments",
        ctx.queryOptions,
      );
      const initialBeziers = segmentsToBeziers(
        segmentsCurve.at(0),
        [0, 0],
        ctx.precision,
      );
      const lowered =
        ctx.duration <= 0
          ? undefined
          : atomizeCurve(segmentsCurve, {
              layer: layerId,
              property: "segments",
              ctx,
              transform: (segs) =>
                segmentsToBeziers(segs, [0, 0], ctx.precision),
              same: sameBezierLists,
              trackNote: false,
            });
      const geom: LottieShapeItem[] = initialBeziers.map((bez, i) => {
        if (lowered === undefined || !lowered.animated) {
          return {
            ty: "sh",
            d: 1,
            ks: { a: 0, k: bez },
            nm: `Path ${i + 1}`,
          };
        }
        const keyframes: LottieKeyframe<readonly [LottieBezier]>[] = [];
        for (const atom of lowered.atoms) {
          const t = round(atom.t0 * ctx.fps, ctx.precision);
          const handles = handlesFor(atom.ease, 1, ctx.precision);
          keyframes.push({ t, s: [atom.v0[i]!], ...handles });
        }
        keyframes.push({
          t: round(ctx.duration * ctx.fps, ctx.precision),
          s: [lowered.endValue[i]!],
        });
        return {
          ty: "sh",
          d: 1,
          ks: { a: 1, k: keyframes },
          nm: `Path ${i + 1}`,
        };
      });
      pushShapeLayer(
        layerId,
        layer,
        geom,
        sizeCurve,
        effectiveOpacity,
        parentInd,
        scope,
        ctx,
      );
      return;
    }

    case "text": {
      const { docs, fillAlpha } = buildTextDocuments(layerId, layer, ctx);
      const textOpacity = composeOpacityCurve(
        [...chainOpacity, fillAlpha],
        chainVisible,
        ctx.duration,
      );
      scope.layers.push({
        ...layerBase(
          scope.nextInd++,
          layerId,
          buildTransform(layerId, textOpacity, [0, -layer.baseline, 0], ctx),
          ctx,
          parentInd,
        ),
        ty: 5,
        t: { d: { k: docs }, p: {}, m: { g: 1, a: staticZeroVec2 }, a: [] },
      });
      return;
    }

    case "image": {
      const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
      const [baseW, baseH] = sizeCurve.at(0);
      const safeW = baseW > 0 ? baseW : 1;
      const safeH = baseH > 0 ? baseH : 1;
      const assetId = `img-${ctx.nextAssetId++}`;
      ctx.assets.push({
        id: assetId,
        w: round(safeW, ctx.precision),
        h: round(safeH, ctx.precision),
        u: "",
        p: layer.src,
        e: layer.src.startsWith("data:") ? 1 : 0,
      });
      const rawScale = track(ctx.ir, layerId, "scale", ctx.queryOptions);
      const combinedScale = combineCurves(
        sizeCurve,
        rawScale,
        ctx.duration,
        sameVec,
        sameVec,
        ([w, h], [sx, sy]): readonly [number, number, number] => [
          (w / safeW) * sx * 100,
          (h / safeH) * sy * 100,
          100,
        ],
        () => true,
      );
      scope.layers.push({
        ...layerBase(
          scope.nextInd++,
          layerId,
          buildTransform(
            layerId,
            effectiveOpacity,
            [safeW / 2, safeH / 2, 0],
            ctx,
            combinedScale,
          ),
          ctx,
          parentInd,
        ),
        ty: 2,
        refId: assetId,
      });
      return;
    }
  }
}

export function renderLottie(
  ir: SceneIR,
  duration: number,
  options: LottieOptions = {},
): {
  readonly output: LottieAnimation;
  readonly notes: ReadonlyArray<FeatureNote>;
} {
  const base = initTargetContext(ir, duration, options);
  const opFrames = round(Math.max(1, duration * base.fps), base.precision);
  const ctx: BuildContext = {
    ...base,
    opFrames,
    assets: [],
    fonts: new Map(),
    nextAssetId: 0,
  };

  const scope: CompScope = { nextInd: 1, layers: [] };
  const rootLayer = own(ir.layers, ir.root);
  if (rootLayer?.kind === "group") {
    const rootOpacity = track(ir, ir.root, "opacity", ctx.queryOptions);
    const rootVisible = track(ir, ir.root, "visible", ctx.queryOptions);
    const rootOffset = track(ir, ir.root, "offset", ctx.queryOptions);
    const rootPivot = track(ir, ir.root, "pivot", ctx.queryOptions);
    const rootRotate = track(ir, ir.root, "rotate", ctx.queryOptions);
    const rootScale = track(ir, ir.root, "scale", ctx.queryOptions);
    const rootIdentity =
      !groupNeedsIsolation(rootLayer, rootOpacity, ctx) &&
      isStaticCurve(rootOffset, sameVec) &&
      rootOffset.at(0)[0] === 0 &&
      rootOffset.at(0)[1] === 0 &&
      isStaticCurve(rootPivot, sameVec) &&
      rootPivot.at(0)[0] === 0 &&
      rootPivot.at(0)[1] === 0 &&
      isStaticCurve(rootRotate, (a, b) => a === b) &&
      rootRotate.at(0) === 0 &&
      isStaticCurve(rootScale, sameVec) &&
      rootScale.at(0)[0] === 1 &&
      rootScale.at(0)[1] === 1;

    if (rootIdentity) {
      for (let i = rootLayer.children.length - 1; i >= 0; i--) {
        emitSubtree(
          rootLayer.children[i]!,
          undefined,
          [rootOpacity],
          [rootVisible],
          scope,
          ctx,
        );
      }
    } else {
      emitSubtree(ir.root, undefined, [], [], scope, ctx);
    }
  } else {
    emitSubtree(ir.root, undefined, [], [], scope, ctx);
  }

  return {
    output: {
      v: "5.7.4",
      fr: ctx.fps,
      ip: 0,
      op: opFrames,
      w: round(ir.size[0], ctx.precision),
      h: round(ir.size[1], ctx.precision),
      nm: options.name ?? "motionir",
      ddd: 0,
      assets: ctx.assets,
      layers: scope.layers,
      ...(ctx.fonts.size > 0
        ? { fonts: { list: [...ctx.fonts.values()] } }
        : {}),
    },
    notes: ctx.notes,
  };
}

function samePointList(
  a: ReadonlyArray<readonly [number, number]>,
  b: ReadonlyArray<readonly [number, number]>,
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i];
    const pb = b[i];
    if (
      pa === undefined ||
      pb === undefined ||
      pa[0] !== pb[0] ||
      pa[1] !== pb[1]
    )
      return false;
  }
  return true;
}

function sameBezier(a: LottieBezier, b: LottieBezier): boolean {
  return (
    a.c === b.c &&
    samePointList(a.v, b.v) &&
    samePointList(a.i, b.i) &&
    samePointList(a.o, b.o)
  );
}

function sameBezierLists(
  a: ReadonlyArray<LottieBezier>,
  b: ReadonlyArray<LottieBezier>,
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ba = a[i];
    const bb = b[i];
    if (ba === undefined || bb === undefined || !sameBezier(ba, bb))
      return false;
  }
  return true;
}
