import type {
  Color,
  Layer,
  Paint,
  PathSeg,
  Property,
  SceneIR,
  StrokeStyle,
  Vec,
} from "motionir";
import { track, type Curve } from "motionir/query";
import {
  clamp,
  combineCurves,
  ellipseSegments,
  firstPaintOf,
  formatNumber,
  initTargetContext,
  isOvershoot,
  isStaticCurve,
  mapCurve,
  own,
  paintIsTransparent,
  paintKindsOf,
  pathBounds,
  rectSegments,
  samplePaintColor,
  trimSegments,
  unifiedOffsets,
  type EmitOptions,
  type FeatureNote,
  type TargetContext,
} from "motionir/target";
import {
  alphaOf,
  clampedRadiusCurve,
  conicEndpoints,
  lowerContinuous,
  lowerDiscrete,
  pathDataOf,
  rgbOf,
  type SmilTrack,
} from "./lower.ts";

export interface SvgFont {
  readonly family: string;
  readonly weight: number;
  readonly src: string;
}

export interface SvgOptions extends EmitOptions {
  readonly fonts?: ReadonlyArray<SvgFont>;
  readonly idPrefix?: string;
  readonly repeatCount?: number | "indefinite";
  readonly title?: string;
  readonly pretty?: boolean;
}

interface RenderContext extends TargetContext {
  readonly idPrefix: string;
  readonly repeatCount: number | "indefinite";
  readonly pretty: boolean;
  readonly defs: string[];
  nextId: number;
}

interface AttrBundle {
  readonly attrs: ReadonlyArray<string>;
  readonly anims: ReadonlyArray<string>;
}

const plainText =
  'font-kerning:none;font-variant-ligatures:none;font-feature-settings:"kern" 0,"liga" 0,"calt" 0;text-rendering:optimizeSpeed;white-space:pre';

const escapeXml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const attr = (name: string, value: string): string =>
  `${name}="${escapeXml(value)}"`;
const sanitizeFragmentId = (value: string): string =>
  value.replace(/[^A-Za-z0-9_-]/g, "-");
const sanitizeClipPath = (clipId: string): string =>
  `url(#${sanitizeFragmentId(clipId)})`;
const sanitizeImageSrc = (src: string): string => {
  const url = src
    .replace(/[\t\n\r]/g, "")
    .replace(/^[\x00-\x20]+/, "")
    .toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(url)?.[1];
  return scheme === undefined ||
    scheme === "http" ||
    scheme === "https" ||
    url.startsWith("data:image/")
    ? src
    : "";
};
const indent = (text: string, depth: number, pretty: boolean): string =>
  pretty ? `${"  ".repeat(depth)}${text}` : text;
const joinLines = (lines: ReadonlyArray<string>, pretty: boolean): string =>
  lines.filter((line) => line.length > 0).join(pretty ? "\n" : "");
const isZeroVec = (v: Vec): boolean =>
  Math.abs(v[0]) < 1e-9 && Math.abs(v[1]) < 1e-9;
const isUnitVec = (v: Vec): boolean =>
  Math.abs(v[0] - 1) < 1e-9 && Math.abs(v[1] - 1) < 1e-9;
const sameVec = (a: Vec, b: Vec): boolean => a[0] === b[0] && a[1] === b[1];

function renderAnimate(
  attributeName: string,
  smil: SmilTrack,
  ctx: RenderContext,
  kind: "animate" | "animateTransform" = "animate",
  transformType?: string,
): string {
  if (!smil.animated || ctx.duration <= 0) return "";
  const parts: string[] = [attr("attributeName", attributeName)];
  if (kind === "animateTransform" && transformType !== undefined)
    parts.push(attr("type", transformType));
  parts.push(
    attr("dur", `${formatNumber(ctx.duration, ctx.precision)}s`),
    attr("fill", "freeze"),
  );
  if (ctx.repeatCount !== 1)
    parts.push(attr("repeatCount", String(ctx.repeatCount)));
  parts.push(
    attr("calcMode", smil.mode),
    attr("keyTimes", smil.times.join(";")),
    attr("values", smil.values.join(";")),
  );
  if (smil.mode === "spline")
    parts.push(attr("keySplines", smil.splines.join(";")));
  return `<${kind} ${parts.join(" ")}/>`;
}

function element(
  tag: string,
  attrs: ReadonlyArray<string>,
  children: ReadonlyArray<string>,
  depth: number,
  pretty: boolean,
): string {
  const open = attrs.length > 0 ? `<${tag} ${attrs.join(" ")}` : `<${tag}`;
  const inner = children.filter((child) => child.length > 0);
  if (inner.length === 0) return indent(`${open}/>`, depth, pretty);
  if (!pretty) return `${open}>${inner.join("")}</${tag}>`;
  return `${indent(`${open}>`, depth, true)}\n${inner.join("\n")}\n${indent(`</${tag}>`, depth, true)}`;
}

function textElement(
  attrs: ReadonlyArray<string>,
  text: string,
  children: ReadonlyArray<string>,
  depth: number,
  pretty: boolean,
): string {
  const open = attrs.length > 0 ? `<text ${attrs.join(" ")}>` : "<text>";
  const escaped = escapeXml(text);
  const inner = children
    .map((child) => child.trim())
    .filter((child) => child.length > 0);
  return indent(`${open}${escaped}${inner.join("")}</text>`, depth, pretty);
}

function bindColor(
  colorCurve: Curve<Color>,
  layerId: string,
  property: Property,
  colorAttr: string,
  opacityAttr: string,
  ctx: RenderContext,
  trackNote: boolean,
): AttrBundle {
  const rgb = lowerContinuous(
    colorCurve,
    layerId,
    property,
    rgbOf,
    ctx,
    trackNote,
  );
  const alpha = lowerContinuous(
    colorCurve,
    layerId,
    property,
    (c) => formatNumber(alphaOf(c), ctx.precision),
    ctx,
    false,
  );
  const attrs = [attr(colorAttr, rgb.initial)];
  if (alpha.animated || alpha.initial !== "1")
    attrs.push(attr(opacityAttr, alpha.initial));
  const anims: string[] = [];
  if (rgb.animated) anims.push(renderAnimate(colorAttr, rgb, ctx));
  if (alpha.animated) anims.push(renderAnimate(opacityAttr, alpha, ctx));
  return { attrs, anims };
}

function lowerNumbers(
  entries: ReadonlyArray<readonly [name: string, curve: Curve<number>]>,
  layerId: string,
  property: Property,
  ctx: RenderContext,
  trackFirst = true,
): AttrBundle {
  const attrs: string[] = [];
  const anims: string[] = [];
  const fmtNum = (v: number) => formatNumber(v, ctx.precision);
  entries.forEach(([name, curve], index) => {
    const lowered = lowerContinuous(
      curve,
      layerId,
      property,
      fmtNum,
      ctx,
      trackFirst && index === 0,
    );
    attrs.push(attr(name, lowered.initial));
    if (lowered.animated) anims.push(renderAnimate(name, lowered, ctx));
  });
  return { attrs, anims };
}

function lowerFill(
  layerId: string,
  layer: Layer,
  sizeCurve: Curve<Vec>,
  ctx: RenderContext,
): AttrBundle {
  const fillCurve = track(ctx.ir, layerId, "fill", ctx.queryOptions);
  if (paintIsTransparent(fillCurve, ctx.duration))
    return { attrs: [attr("fill", "none")], anims: [] };

  const nonSolid = [...paintKindsOf(fillCurve, ctx.duration)].filter(
    (kind) => kind !== "solid",
  );
  if (nonSolid.length === 0) {
    const colorCurve = mapCurve(fillCurve, (p): Color =>
      p.kind === "solid" ? p.color : [0, 0, 0, 0],
    );
    return bindColor(
      colorCurve,
      layerId,
      "fill",
      "fill",
      "fill-opacity",
      ctx,
      true,
    );
  }

  const hasConic = nonSolid.includes("conic");
  const hasLinear = nonSolid.includes("linear");
  const hasRadial = nonSolid.includes("radial");

  if (hasConic) {
    ctx.notes.push({
      feature: "paint.conic",
      handling: "dropped",
      layer: layerId,
      property: "fill",
      detail:
        "SVG has no native conic gradient; fell back to an angled linearGradient",
    });
  }
  if (nonSolid.length > 1) {
    ctx.notes.push({
      feature: "paint.kindSwitch",
      handling: "approximated",
      layer: layerId,
      property: "fill",
      detail: `multiple gradient kinds (${nonSolid.join(", ")}) in one fill track; lowered to a single gradient element`,
    });
  }

  const gradId = `${ctx.idPrefix}-grad-${ctx.nextId++}`;
  const offsets = unifiedOffsets(fillCurve, ctx.duration);
  const stopLines = offsets.map((offset) => {
    const stopColorCurve = mapCurve(fillCurve, (p) =>
      samplePaintColor(p, offset),
    );
    const bound = bindColor(
      stopColorCurve,
      layerId,
      "fill",
      "stop-color",
      "stop-opacity",
      ctx,
      false,
    );
    return element(
      "stop",
      [attr("offset", formatNumber(offset, ctx.precision)), ...bound.attrs],
      bound.anims.map((a) => indent(a, 3, ctx.pretty)),
      2,
      ctx.pretty,
    );
  });

  if (!(hasRadial && !hasLinear && !hasConic)) {
    const firstLinear = firstPaintOf(fillCurve, "linear");
    const firstConic = firstPaintOf(fillCurve, "conic");
    let fallback: readonly [Vec, Vec];
    if (firstLinear?.kind === "linear")
      fallback = [firstLinear.from, firstLinear.to];
    else if (firstConic?.kind === "conic")
      fallback = conicEndpoints(firstConic.angle);
    else
      fallback = [
        [0, 0],
        [1, 0],
      ];
    const endpointsOf = (paint: Paint): readonly [Vec, Vec] => {
      if (paint.kind === "linear") return [paint.from, paint.to];
      if (paint.kind === "conic") return conicEndpoints(paint.angle);
      if (paint.kind === "radial")
        return [
          paint.center,
          [paint.center[0] + paint.radius, paint.center[1]],
        ];
      return fallback;
    };
    const geom = lowerNumbers(
      [
        ["x1", mapCurve(fillCurve, (p) => endpointsOf(p)[0][0])],
        ["y1", mapCurve(fillCurve, (p) => endpointsOf(p)[0][1])],
        ["x2", mapCurve(fillCurve, (p) => endpointsOf(p)[1][0])],
        ["y2", mapCurve(fillCurve, (p) => endpointsOf(p)[1][1])],
      ],
      layerId,
      "fill",
      ctx,
    );
    ctx.defs.push(
      element(
        "linearGradient",
        [
          attr("id", gradId),
          attr("gradientUnits", "objectBoundingBox"),
          ...geom.attrs,
        ],
        [...geom.anims.map((a) => indent(a, 2, ctx.pretty)), ...stopLines],
        1,
        ctx.pretty,
      ),
    );
    return { attrs: [attr("fill", `url(#${gradId})`)], anims: [] };
  }

  const radialTemplate = firstPaintOf(fillCurve, "radial");
  const fallbackCenter: Vec =
    radialTemplate?.kind === "radial" ? radialTemplate.center : [0.5, 0.5];
  const fallbackRadius =
    radialTemplate?.kind === "radial" ? radialTemplate.radius : 0.5;
  const radialOf = (paint: Paint): readonly [Vec, number] =>
    paint.kind === "radial"
      ? [paint.center, paint.radius]
      : [fallbackCenter, fallbackRadius];
  const sameRadialGeom = (a: Paint, b: Paint): boolean => {
    const [ca, ra] = radialOf(a);
    const [cb, rb] = radialOf(b);
    return ca[0] === cb[0] && ca[1] === cb[1] && ra === rb;
  };

  const box =
    layer.kind === "path"
      ? pathBounds(track(ctx.ir, layerId, "segments", ctx.queryOptions).at(0))
      : undefined;
  let units: string;
  let cxCurve: Curve<number>;
  let cyCurve: Curve<number>;
  let rCurve: Curve<number>;
  if (layer.kind === "path" && box !== undefined) {
    units = "userSpaceOnUse";
    const minX = box.min[0];
    const minY = box.min[1];
    const bw = box.max[0] - box.min[0];
    const bh = box.max[1] - box.min[1];
    const rScale = Math.max(bw, bh);
    cxCurve = mapCurve(fillCurve, (p) => minX + radialOf(p)[0][0] * bw);
    cyCurve = mapCurve(fillCurve, (p) => minY + radialOf(p)[0][1] * bh);
    rCurve = mapCurve(fillCurve, (p) => radialOf(p)[1] * rScale);
  } else if (layer.kind === "rect" || layer.kind === "ellipse") {
    units = "userSpaceOnUse";
    cxCurve = combineCurves(
      fillCurve,
      sizeCurve,
      ctx.duration,
      sameRadialGeom,
      sameVec,
      (p, [w]) => (radialOf(p)[0][0] - 0.5) * w,
      () => true,
    );
    cyCurve = combineCurves(
      fillCurve,
      sizeCurve,
      ctx.duration,
      sameRadialGeom,
      sameVec,
      (p, [, h]) => (radialOf(p)[0][1] - 0.5) * h,
      () => true,
    );
    rCurve = combineCurves(
      fillCurve,
      sizeCurve,
      ctx.duration,
      sameRadialGeom,
      sameVec,
      (p, [w, h]) => radialOf(p)[1] * Math.max(w, h),
      (active, _, sSeg) => {
        if (active === "a") return true;
        if (sSeg === undefined || isOvershoot(sSeg.ease)) return false;
        const [w0, h0] = sSeg.start;
        const [w1, h1] = sSeg.end;
        return (w0 >= h0 && w1 >= h1) || (h0 >= w0 && h1 >= w1);
      },
    );
  } else {
    units = "objectBoundingBox";
    ctx.notes.push({
      feature: "paint.radial",
      handling: "approximated",
      layer: layerId,
      property: "fill",
      detail: "radial gradient uses objectBoundingBox coordinates",
    });
    cxCurve = mapCurve(fillCurve, (p) => radialOf(p)[0][0]);
    cyCurve = mapCurve(fillCurve, (p) => radialOf(p)[0][1]);
    rCurve = mapCurve(fillCurve, (p) => radialOf(p)[1]);
  }

  const geom = lowerNumbers(
    [
      ["cx", cxCurve],
      ["cy", cyCurve],
      ["r", rCurve],
    ],
    layerId,
    "fill",
    ctx,
  );
  ctx.defs.push(
    element(
      "radialGradient",
      [attr("id", gradId), attr("gradientUnits", units), ...geom.attrs],
      [...geom.anims.map((a) => indent(a, 2, ctx.pretty)), ...stopLines],
      1,
      ctx.pretty,
    ),
  );
  return { attrs: [attr("fill", `url(#${gradId})`)], anims: [] };
}

function strokeStyleOf(layer: Layer): StrokeStyle | undefined {
  return layer.kind === "rect" ||
    layer.kind === "ellipse" ||
    layer.kind === "path"
    ? layer.stroke
    : undefined;
}

function strokeStyleAttrs(
  style: StrokeStyle | undefined,
  includeDash: boolean,
  precision: number,
): ReadonlyArray<string> {
  if (style === undefined) return [];
  const attrs: string[] = [];
  if (style.cap !== undefined && style.cap !== "butt")
    attrs.push(attr("stroke-linecap", style.cap));
  if (style.join !== undefined && style.join !== "miter")
    attrs.push(attr("stroke-linejoin", style.join));
  if (includeDash && style.dash !== undefined && style.dash.length > 0)
    attrs.push(
      attr(
        "stroke-dasharray",
        style.dash.map((v) => formatNumber(v, precision)).join(" "),
      ),
    );
  return attrs;
}

function trimMetaOf(layerId: string, ctx: RenderContext) {
  const trimCurve = track(ctx.ir, layerId, "strokeTrim", ctx.queryOptions);
  const isStatic = isStaticCurve(trimCurve, sameVec);
  const [s0, e0] = trimCurve.at(0);
  const active = !isStatic || s0 > 1e-6 || e0 < 1 - 1e-6;
  const emptyStatic = isStatic && e0 <= s0 + 1e-6;
  return { trimCurve, isStatic, active, emptyStatic };
}

function lowerStroke(
  layerId: string,
  layer: Layer,
  ctx: RenderContext,
  options: { readonly includeDash: boolean; readonly includeTrim: boolean },
): AttrBundle {
  const widthTrack = lowerContinuous(
    track(ctx.ir, layerId, "strokeWidth", ctx.queryOptions),
    layerId,
    "strokeWidth",
    (w) => formatNumber(w, ctx.precision),
    ctx,
    true,
  );
  if (!widthTrack.animated && widthTrack.initial === "0")
    return { attrs: [], anims: [] };

  const style = strokeStyleOf(layer);
  const trim = trimMetaOf(layerId, ctx);
  if (options.includeTrim && trim.emptyStatic) return { attrs: [], anims: [] };

  const colorCurve = track(ctx.ir, layerId, "strokeColor", ctx.queryOptions);
  const capNonButt = style?.cap === "round" || style?.cap === "square";
  const hasEmptyTrimMoment =
    options.includeTrim &&
    trim.active &&
    capNonButt &&
    (trim.trimCurve.at(0)[1] - trim.trimCurve.at(0)[0] <= 1e-6 ||
      (ctx.duration > 0 &&
        trim.trimCurve.at(ctx.duration)[1] -
          trim.trimCurve.at(ctx.duration)[0] <=
          1e-6) ||
      trim.trimCurve.segments.some(
        (seg) =>
          seg.start[1] - seg.start[0] <= 1e-6 ||
          seg.end[1] - seg.end[0] <= 1e-6,
      ));

  const effectiveColorCurve = hasEmptyTrimMoment
    ? combineCurves(
        colorCurve,
        trim.trimCurve,
        ctx.duration,
        (a, b) =>
          a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3],
        sameVec,
        (c, [s, e]): Color => (e - s <= 1e-6 ? [c[0], c[1], c[2], 0] : c),
        () => false,
      )
    : colorCurve;

  const color = bindColor(
    effectiveColorCurve,
    layerId,
    "strokeColor",
    "stroke",
    "stroke-opacity",
    ctx,
    true,
  );
  const attrs = [
    color.attrs[0]!,
    attr("stroke-width", widthTrack.initial),
    ...color.attrs.slice(1),
    ...strokeStyleAttrs(style, options.includeDash, ctx.precision),
  ];
  const anims: string[] = [...color.anims];
  if (widthTrack.animated)
    anims.push(renderAnimate("stroke-width", widthTrack, ctx));

  if (options.includeTrim && trim.active) {
    const lenCurve = mapCurve(trim.trimCurve, ([s, e]) =>
      Math.max(0, clamp(e, 0, 1) - clamp(s, 0, 1)),
    );
    const startCurve = mapCurve(trim.trimCurve, ([s]) => clamp(s, 0, 1));
    const dashTrack = lowerContinuous(
      lenCurve,
      layerId,
      "strokeTrim",
      (len) => `${formatNumber(len, ctx.precision)} 2`,
      ctx,
      true,
    );
    const offsetTrack = lowerContinuous(
      startCurve,
      layerId,
      "strokeTrim",
      (start) => formatNumber(-start, ctx.precision),
      ctx,
      false,
    );
    attrs.push(
      attr("pathLength", "1"),
      attr("stroke-dasharray", dashTrack.initial),
    );
    if (offsetTrack.animated || offsetTrack.initial !== "0")
      attrs.push(attr("stroke-dashoffset", offsetTrack.initial));
    if (dashTrack.animated)
      anims.push(renderAnimate("stroke-dasharray", dashTrack, ctx));
    if (offsetTrack.animated)
      anims.push(renderAnimate("stroke-dashoffset", offsetTrack, ctx));
  }

  return { attrs, anims };
}

function shapeSegmentsAt(
  layer: Extract<Layer, { readonly kind: "rect" | "ellipse" | "path" }>,
  sizeCurve: Curve<Vec>,
  radiusCurve: Curve<number>,
  t: number,
  segmentsCurve?: Curve<ReadonlyArray<PathSeg>>,
): ReadonlyArray<PathSeg> {
  if (layer.kind === "path") return segmentsCurve?.at(t) ?? [];
  const [w, h] = sizeCurve.at(t);
  return layer.kind === "rect"
    ? rectSegments(w, h, radiusCurve.at(t))
    : ellipseSegments(w, h);
}

function lowerTrimmedDashPath(
  layerId: string,
  layer: Extract<Layer, { readonly kind: "rect" | "ellipse" | "path" }>,
  sizeCurve: Curve<Vec>,
  ctx: RenderContext,
): AttrBundle {
  const trimCurve = track(ctx.ir, layerId, "strokeTrim", ctx.queryOptions);
  const radiusCurve = track(ctx.ir, layerId, "radius", ctx.queryOptions);
  const segmentsCurve =
    layer.kind === "path"
      ? track(ctx.ir, layerId, "segments", ctx.queryOptions)
      : undefined;
  const pathAt = (t: number) => {
    const [s, e] = trimCurve.at(t);
    return pathDataOf(
      trimSegments(
        shapeSegmentsAt(layer, sizeCurve, radiusCurve, t, segmentsCurve),
        s,
        e,
      ),
      ctx.precision,
    );
  };
  const isStatic =
    ctx.duration <= 0 ||
    (isStaticCurve(trimCurve, sameVec) &&
      (layer.kind === "path"
        ? segmentsCurve === undefined ||
          isStaticCurve(segmentsCurve, samePathSegs)
        : isStaticCurve(sizeCurve, sameVec) &&
          (layer.kind === "ellipse" ||
            isStaticCurve(radiusCurve, (a, b) => a === b))));
  const initial = pathAt(0);
  if (isStatic) return { attrs: [attr("d", initial)], anims: [] };

  const steps = Math.max(2, Math.ceil(ctx.duration * ctx.fps));
  const times: string[] = [];
  const values: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (ctx.duration * i) / steps;
    times.push(formatNumber(i / steps, ctx.precision));
    values.push(pathAt(t));
  }
  ctx.notes.push({
    feature: "stroke.trim",
    handling: "baked",
    layer: layerId,
    property: "strokeTrim",
    detail: `animated trimmed dashed stroke baked as path geometry at ${ctx.fps} fps`,
  });
  return {
    attrs: [attr("d", initial)],
    anims: [
      renderAnimate(
        "d",
        {
          animated: true,
          mode: "discrete",
          initial,
          times,
          values,
          splines: [],
        },
        ctx,
      ),
    ],
  };
}

function wrapTransforms(
  layerId: string,
  innerRender: (
    depth: number,
    extraAttrs: ReadonlyArray<string>,
    extraAnims: ReadonlyArray<string>,
  ) => string,
  depth: number,
  ctx: RenderContext,
): string {
  const offsetCurve = track(ctx.ir, layerId, "offset", ctx.queryOptions);
  const pivotCurve = track(ctx.ir, layerId, "pivot", ctx.queryOptions);
  const rotateCurve = track(ctx.ir, layerId, "rotate", ctx.queryOptions);
  const scaleCurve = track(ctx.ir, layerId, "scale", ctx.queryOptions);
  const opacityTrack = lowerContinuous(
    track(ctx.ir, layerId, "opacity", ctx.queryOptions),
    layerId,
    "opacity",
    (v) => formatNumber(v, ctx.precision),
    ctx,
    true,
  );
  const visibleTrack = lowerDiscrete(
    track(ctx.ir, layerId, "visible", ctx.queryOptions),
    (v) => (v ? "inline" : "none"),
    ctx,
  );

  const fmtPair = ([x, y]: Vec) =>
    `${formatNumber(x, ctx.precision)} ${formatNumber(y, ctx.precision)}`;
  const hasPivot =
    !isStaticCurve(pivotCurve, sameVec) || !isZeroVec(pivotCurve.at(0));
  const outerOffsetCurve = hasPivot
    ? combineCurves(
        offsetCurve,
        pivotCurve,
        ctx.duration,
        sameVec,
        sameVec,
        ([ox, oy], [px, py]): Vec => [ox + px, oy + py],
        () => true,
      )
    : offsetCurve;
  const negPivotCurve = hasPivot
    ? mapCurve(pivotCurve, ([px, py]): Vec => [-px, -py])
    : undefined;
  const channels = [
    {
      type: "translate",
      track: lowerContinuous(
        outerOffsetCurve,
        layerId,
        "offset",
        fmtPair,
        ctx,
        true,
      ),
      nonIdentity: !isZeroVec(outerOffsetCurve.at(0)),
    },
    {
      type: "rotate",
      track: lowerContinuous(
        rotateCurve,
        layerId,
        "rotate",
        (deg) => formatNumber(deg, ctx.precision),
        ctx,
        true,
      ),
      nonIdentity: Math.abs(rotateCurve.at(0)) >= 1e-9,
    },
    {
      type: "scale",
      track: lowerContinuous(scaleCurve, layerId, "scale", fmtPair, ctx, true),
      nonIdentity: !isUnitVec(scaleCurve.at(0)),
    },
    ...(negPivotCurve === undefined
      ? []
      : [
          {
            type: "translate",
            track: lowerContinuous(
              negPivotCurve,
              layerId,
              "pivot",
              fmtPair,
              ctx,
              true,
            ),
            nonIdentity: !isZeroVec(negPivotCurve.at(0)),
          },
        ]),
  ];

  const active = channels.filter((c) => c.track.animated || c.nonIdentity);
  const anyAnimated = active.some((c) => c.track.animated);

  const commonAttrs: string[] = [];
  const commonAnims: string[] = [];
  if (opacityTrack.animated || opacityTrack.initial !== "1") {
    commonAttrs.push(attr("opacity", opacityTrack.initial));
    if (opacityTrack.animated)
      commonAnims.push(renderAnimate("opacity", opacityTrack, ctx));
  }
  if (visibleTrack.animated || visibleTrack.initial !== "inline") {
    commonAttrs.push(attr("display", visibleTrack.initial));
    if (visibleTrack.animated)
      commonAnims.push(renderAnimate("display", visibleTrack, ctx));
  }

  if (!anyAnimated) {
    if (active.length > 0)
      commonAttrs.push(
        attr(
          "transform",
          active.map((c) => `${c.type}(${c.track.initial})`).join(" "),
        ),
      );
    return innerRender(depth, commonAttrs, commonAnims);
  }

  if (active.length === 1) {
    const only = active[0]!;
    commonAttrs.push(attr("transform", `${only.type}(${only.track.initial})`));
    commonAnims.push(
      renderAnimate(
        "transform",
        only.track,
        ctx,
        "animateTransform",
        only.type,
      ),
    );
    return innerRender(depth, commonAttrs, commonAnims);
  }

  const wrap = (index: number, currentDepth: number): string => {
    if (index === active.length) return innerRender(currentDepth, [], []);
    const stage = active[index]!;
    const transformAttr = attr(
      "transform",
      `${stage.type}(${stage.track.initial})`,
    );
    const transformAnim = stage.track.animated
      ? [
          renderAnimate(
            "transform",
            stage.track,
            ctx,
            "animateTransform",
            stage.type,
          ),
        ]
      : [];
    const stageAttrs =
      index === 0
        ? [attr("data-layer", layerId), ...commonAttrs, transformAttr]
        : [transformAttr];
    const stageAnims = (
      index === 0 ? [...commonAnims, ...transformAnim] : transformAnim
    ).map((a) => indent(a, currentDepth + 1, ctx.pretty));
    return element(
      "g",
      stageAttrs,
      [...stageAnims, wrap(index + 1, currentDepth + 1)],
      currentDepth,
      ctx.pretty,
    );
  };

  return wrap(0, depth);
}

function lowerBoxGeometry(
  layerId: string,
  sizeCurve: Curve<Vec>,
  ctx: RenderContext,
): AttrBundle {
  return lowerNumbers(
    [
      ["x", mapCurve(sizeCurve, ([w]) => -w / 2)],
      ["y", mapCurve(sizeCurve, ([, h]) => -h / 2)],
      ["width", mapCurve(sizeCurve, ([w]) => w)],
      ["height", mapCurve(sizeCurve, ([, h]) => h)],
    ],
    layerId,
    "size",
    ctx,
  );
}

function renderRectGeometry(
  layerId: string,
  sizeCurve: Curve<Vec>,
  ctx: RenderContext,
): AttrBundle {
  const box = lowerBoxGeometry(layerId, sizeCurve, ctx);
  const rTrack = lowerContinuous(
    clampedRadiusCurve(
      track(ctx.ir, layerId, "radius", ctx.queryOptions),
      sizeCurve,
      ctx.duration,
    ),
    layerId,
    "radius",
    (v) => formatNumber(Math.max(0, v), ctx.precision),
    ctx,
    true,
  );
  const attrs = [...box.attrs];
  const anims = [...box.anims];
  if (rTrack.animated || rTrack.initial !== "0")
    attrs.push(attr("rx", rTrack.initial), attr("ry", rTrack.initial));
  if (rTrack.animated)
    anims.push(
      renderAnimate("rx", rTrack, ctx),
      renderAnimate("ry", rTrack, ctx),
    );
  return { attrs, anims };
}

function renderEllipseGeometry(
  layerId: string,
  sizeCurve: Curve<Vec>,
  ctx: RenderContext,
): AttrBundle {
  const radii = lowerNumbers(
    [
      ["rx", mapCurve(sizeCurve, ([w]) => Math.max(0, w / 2))],
      ["ry", mapCurve(sizeCurve, ([, h]) => Math.max(0, h / 2))],
    ],
    layerId,
    "size",
    ctx,
  );
  return {
    attrs: [attr("cx", "0"), attr("cy", "0"), ...radii.attrs],
    anims: radii.anims,
  };
}

function renderLayer(
  layerId: string,
  depth: number,
  ctx: RenderContext,
): string {
  const layer = own(ctx.ir.layers, layerId);
  if (layer === undefined) return "";

  const isRoot = layerId === ctx.ir.root;

  return wrapTransforms(
    layerId,
    (d, extraAttrs, extraAnims) => {
      const baseAttrs =
        d > depth ? extraAttrs : [attr("data-layer", layerId), ...extraAttrs];
      const animLines = extraAnims.map((a) => indent(a, d + 1, ctx.pretty));

      const renderShape = (
        tag: string,
        geom: AttrBundle,
        sizeCurve: Curve<Vec>,
      ) => {
        const fill = lowerFill(layerId, layer, sizeCurve, ctx);
        const style = strokeStyleOf(layer);
        const trim = trimMetaOf(layerId, ctx);
        const hasDash = (style?.dash?.length ?? 0) > 0;

        if (
          trim.active &&
          hasDash &&
          (layer.kind === "rect" ||
            layer.kind === "ellipse" ||
            layer.kind === "path")
        ) {
          const stroke = lowerStroke(layerId, layer, ctx, {
            includeDash: true,
            includeTrim: false,
          });
          if (stroke.attrs.length === 0 || trim.emptyStatic) {
            const fillAnims = [...extraAnims, ...geom.anims, ...fill.anims].map(
              (a) => indent(a, d + 1, ctx.pretty),
            );
            return element(
              tag,
              [...baseAttrs, ...geom.attrs, ...fill.attrs],
              fillAnims,
              d,
              ctx.pretty,
            );
          }
          const trimmedGeom = lowerTrimmedDashPath(
            layerId,
            layer,
            sizeCurve,
            ctx,
          );
          const hasVisibleFill = !paintIsTransparent(
            track(ctx.ir, layerId, "fill", ctx.queryOptions),
            ctx.duration,
          );
          if (!hasVisibleFill) {
            const pathAnims = [
              ...extraAnims,
              ...trimmedGeom.anims,
              ...stroke.anims,
            ].map((a) => indent(a, d + 1, ctx.pretty));
            return element(
              "path",
              [
                ...baseAttrs,
                ...trimmedGeom.attrs,
                attr("fill", "none"),
                ...stroke.attrs,
              ],
              pathAnims,
              d,
              ctx.pretty,
            );
          }
          const fillElem = element(
            tag,
            [...geom.attrs, ...fill.attrs],
            [...geom.anims, ...fill.anims].map((a) =>
              indent(a, d + 2, ctx.pretty),
            ),
            d + 1,
            ctx.pretty,
          );
          const strokeElem = element(
            "path",
            [...trimmedGeom.attrs, attr("fill", "none"), ...stroke.attrs],
            [...trimmedGeom.anims, ...stroke.anims].map((a) =>
              indent(a, d + 2, ctx.pretty),
            ),
            d + 1,
            ctx.pretty,
          );
          return element(
            "g",
            baseAttrs,
            [...animLines, fillElem, strokeElem],
            d,
            ctx.pretty,
          );
        }

        const stroke = lowerStroke(layerId, layer, ctx, {
          includeDash: !trim.active,
          includeTrim: true,
        });
        const allAnims = [
          ...extraAnims,
          ...geom.anims,
          ...fill.anims,
          ...stroke.anims,
        ].map((a) => indent(a, d + 1, ctx.pretty));
        return element(
          tag,
          [...baseAttrs, ...geom.attrs, ...fill.attrs, ...stroke.attrs],
          allAnims,
          d,
          ctx.pretty,
        );
      };

      switch (layer.kind) {
        case "group": {
          if (layer.clip === undefined) {
            if (isRoot && baseAttrs.length === 1 && animLines.length === 0) {
              return joinLines(
                layer.children.map((childId) => renderLayer(childId, d, ctx)),
                ctx.pretty,
              );
            }
            const children = layer.children.map((childId) =>
              renderLayer(childId, d + 1, ctx),
            );
            return element(
              "g",
              baseAttrs,
              [...animLines, ...children],
              d,
              ctx.pretty,
            );
          }
          const clipId = sanitizeFragmentId(
            `${ctx.idPrefix}-clip-${ctx.nextId++}`,
          );
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          let aperture: string;
          if (layer.clip.kind === "rect") {
            const geom = renderRectGeometry(layerId, sizeCurve, ctx);
            aperture = element(
              "rect",
              geom.attrs,
              geom.anims.map((a) => indent(a, 3, ctx.pretty)),
              2,
              ctx.pretty,
            );
          } else if (layer.clip.kind === "ellipse") {
            const geom = renderEllipseGeometry(layerId, sizeCurve, ctx);
            aperture = element(
              "ellipse",
              geom.attrs,
              geom.anims.map((a) => indent(a, 3, ctx.pretty)),
              2,
              ctx.pretty,
            );
          } else {
            aperture = element(
              "path",
              [attr("d", pathDataOf(layer.clip.segments, ctx.precision))],
              [],
              2,
              ctx.pretty,
            );
          }
          ctx.defs.push(
            element(
              "clipPath",
              [attr("id", clipId)],
              [aperture],
              1,
              ctx.pretty,
            ),
          );
          const children = layer.children.map((childId) =>
            renderLayer(childId, d + 1, ctx),
          );
          return element(
            "g",
            [...baseAttrs, attr("clip-path", sanitizeClipPath(clipId))],
            [...animLines, ...children],
            d,
            ctx.pretty,
          );
        }

        case "rect": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          return renderShape(
            "rect",
            renderRectGeometry(layerId, sizeCurve, ctx),
            sizeCurve,
          );
        }

        case "ellipse": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          return renderShape(
            "ellipse",
            renderEllipseGeometry(layerId, sizeCurve, ctx),
            sizeCurve,
          );
        }

        case "path": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          const segmentsCurve = track(
            ctx.ir,
            layerId,
            "segments",
            ctx.queryOptions,
          );
          const dTrack = lowerContinuous(
            segmentsCurve,
            layerId,
            "segments",
            (segs) => pathDataOf(segs, ctx.precision),
            ctx,
            true,
          );
          return renderShape(
            "path",
            {
              attrs: [attr("d", dTrack.initial)],
              anims: dTrack.animated ? [renderAnimate("d", dTrack, ctx)] : [],
            },
            sizeCurve,
          );
        }

        case "text": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          const fill = lowerFill(layerId, layer, sizeCurve, ctx);
          const contentCurve = track(
            ctx.ir,
            layerId,
            "content",
            ctx.queryOptions,
          );
          const contentTrack = lowerDiscrete(contentCurve, (s) => s, ctx);
          const fontAttrs = [
            attr("x", "0"),
            attr("y", formatNumber(layer.baseline, ctx.precision)),
            attr("text-anchor", layer.anchor),
            attr("font-family", layer.font),
            attr("font-size", formatNumber(layer.fontSize, ctx.precision)),
            attr("font-weight", String(layer.weight)),
            attr("style", plainText),
          ];

          if (!contentTrack.animated) {
            return textElement(
              [...baseAttrs, ...fontAttrs, ...fill.attrs],
              contentTrack.initial,
              [...extraAnims, ...fill.anims],
              d,
              ctx.pretty,
            );
          }

          ctx.notes.push({
            feature: "text.animated",
            handling: "baked",
            layer: layerId,
            property: "content",
            detail: `lowered ${contentTrack.values.length} text content states to discrete visibility-switched <text> elements`,
          });

          const textChildren = [...new Set(contentTrack.values)].map(
            (value) => {
              const displayTrack = lowerDiscrete(
                contentCurve,
                (s) => (s === value ? "inline" : "none"),
                ctx,
              );
              const childAnims = [
                ...fill.anims,
                renderAnimate("display", displayTrack, ctx),
              ].filter((s) => s.length > 0);
              return textElement(
                [
                  ...fontAttrs,
                  ...fill.attrs,
                  attr("display", displayTrack.initial),
                ],
                value,
                childAnims,
                d + 1,
                ctx.pretty,
              );
            },
          );
          return element(
            "g",
            baseAttrs,
            [...animLines, ...textChildren],
            d,
            ctx.pretty,
          );
        }

        case "image": {
          const box = lowerBoxGeometry(
            layerId,
            track(ctx.ir, layerId, "size", ctx.queryOptions),
            ctx,
          );
          const imgAttrs = [
            attr("href", sanitizeImageSrc(layer.src)),
            ...box.attrs,
            attr("preserveAspectRatio", "none"),
          ];
          const allAnims = [...extraAnims, ...box.anims].map((a) =>
            indent(a, d + 1, ctx.pretty),
          );
          return element(
            "image",
            [...baseAttrs, ...imgAttrs],
            allAnims,
            d,
            ctx.pretty,
          );
        }
      }
    },
    depth,
    ctx,
  );
}

function samePathSeg(a: PathSeg, b: PathSeg): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "close") return true;
  if (a.kind === "cubic" && b.kind === "cubic")
    return sameVec(a.c1, b.c1) && sameVec(a.c2, b.c2) && sameVec(a.to, b.to);
  if (
    (a.kind === "move" || a.kind === "line") &&
    (b.kind === "move" || b.kind === "line")
  )
    return sameVec(a.to, b.to);
  return false;
}

function samePathSegs(
  a: ReadonlyArray<PathSeg>,
  b: ReadonlyArray<PathSeg>,
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ai = a[i];
    const bi = b[i];
    if (ai === undefined || bi === undefined || !samePathSeg(ai, bi))
      return false;
  }
  return true;
}

export function renderSvg(
  ir: SceneIR,
  duration: number,
  options: SvgOptions = {},
): { readonly output: string; readonly notes: ReadonlyArray<FeatureNote> } {
  const ctx: RenderContext = {
    ...initTargetContext(ir, duration, options),
    idPrefix: options.idPrefix ?? "m",
    repeatCount: options.repeatCount ?? 1,
    pretty: options.pretty ?? true,
    defs: [],
    nextId: 0,
  };
  const faces = (options.fonts ?? []).map(
    ({ family, weight, src }) =>
      `@font-face{font-family:${JSON.stringify(family)};font-weight:${weight};src:url(${JSON.stringify(src)})}`,
  );
  if (faces.length > 0)
    ctx.defs.push(
      indent(`<style>${escapeXml(faces.join(""))}</style>`, 2, ctx.pretty),
    );

  const body = renderLayer(ir.root, 1, ctx);
  const children: string[] = [];
  if (options.title !== undefined)
    children.push(
      indent(`<title>${escapeXml(options.title)}</title>`, 1, ctx.pretty),
    );
  if (ctx.defs.length > 0)
    children.push(element("defs", [], ctx.defs, 1, ctx.pretty));
  if (body.length > 0) children.push(body);

  const [w, h] = ir.size;
  const svgAttrs = [
    attr("xmlns", "http://www.w3.org/2000/svg"),
    attr(
      "viewBox",
      `0 0 ${formatNumber(w, ctx.precision)} ${formatNumber(h, ctx.precision)}`,
    ),
    attr("width", formatNumber(w, ctx.precision)),
    attr("height", formatNumber(h, ctx.precision)),
  ];

  return {
    output: element("svg", svgAttrs, children, 0, ctx.pretty),
    notes: ctx.notes,
  };
}
