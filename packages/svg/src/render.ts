import type { Color, Layer, Paint, SceneIR, Vec } from "motionir";
import { track, type Curve, type QueryOptions } from "motionir/query";
import { paintMaxAlpha, pathBounds, type EmitOptions, type FeatureNote } from "motionir/target";
import {
  alphaOf,
  conicEndpoints,
  fmt,
  lowerContinuous,
  lowerDiscrete,
  mapCurve,
  pathDataOf,
  rgbOf,
  stopColorAt,
  unifiedOffsets,
  type LowerContext,
  type SmilTrack,
} from "./lower.ts";

export interface SvgOptions extends EmitOptions {
  readonly idPrefix?: string;
  readonly repeatCount?: number | "indefinite";
  readonly title?: string;
  readonly pretty?: boolean;
}

interface RenderContext extends LowerContext {
  readonly ir: SceneIR;
  readonly queryOptions: QueryOptions;
  readonly idPrefix: string;
  readonly repeatCount: number | "indefinite";
  readonly pretty: boolean;
  readonly defs: string[];
  nextId: number;
}

const escapeXml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const attr = (name: string, value: string): string => `${name}="${escapeXml(value)}"`;

function renderAnimate(attributeName: string, smil: SmilTrack, ctx: RenderContext, kind: "animate" | "animateTransform" = "animate", transformType?: string): string {
  if (!smil.animated || ctx.duration <= 0) return "";
  const dur = `${fmt(ctx.duration, ctx.precision)}s`;
  const parts: string[] = [attr("attributeName", attributeName)];
  if (kind === "animateTransform" && transformType !== undefined) parts.push(attr("type", transformType));
  parts.push(attr("dur", dur));
  parts.push(attr("fill", "freeze"));
  if (ctx.repeatCount !== 1) parts.push(attr("repeatCount", String(ctx.repeatCount)));
  parts.push(attr("calcMode", smil.mode));
  parts.push(attr("keyTimes", smil.times.join(";")));
  parts.push(attr("values", smil.values.join(";")));
  if (smil.mode === "spline") parts.push(attr("keySplines", smil.splines.join(";")));
  return `<${kind} ${parts.join(" ")}/>`;
}

function indent(text: string, depth: number, pretty: boolean): string {
  if (!pretty) return text;
  const pad = "  ".repeat(depth);
  return `${pad}${text}`;
}

function joinLines(lines: ReadonlyArray<string>, pretty: boolean): string {
  return lines.filter((line) => line.length > 0).join(pretty ? "\n" : "");
}

function element(tag: string, attrs: ReadonlyArray<string>, children: ReadonlyArray<string>, depth: number, pretty: boolean): string {
  const open = attrs.length > 0 ? `<${tag} ${attrs.join(" ")}` : `<${tag}`;
  const inner = children.filter((child) => child.length > 0);
  if (inner.length === 0) return indent(`${open}/>`, depth, pretty);
  if (!pretty) return `${open}>${inner.join("")}</${tag}>`;
  return `${indent(`${open}>`, depth, true)}\n${inner.join("\n")}\n${indent(`</${tag}>`, depth, true)}`;
}

function textElement(attrs: ReadonlyArray<string>, text: string, children: ReadonlyArray<string>, depth: number, pretty: boolean): string {
  const open = attrs.length > 0 ? `<text ${attrs.join(" ")}>` : "<text>";
  const escaped = escapeXml(text);
  const inner = children.filter((child) => child.length > 0);
  if (inner.length === 0) return indent(`${open}${escaped}</text>`, depth, pretty);
  if (!pretty) return `${open}${escaped}${inner.join("")}</text>`;
  return `${indent(`${open}${escaped}`, depth, true)}\n${inner.join("\n")}\n${indent("</text>", depth, true)}`;
}

const isZeroVec = (v: Vec): boolean => Math.abs(v[0]) < 1e-9 && Math.abs(v[1]) < 1e-9;
const isUnitVec = (v: Vec): boolean => Math.abs(v[0] - 1) < 1e-9 && Math.abs(v[1] - 1) < 1e-9;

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

interface FillOutput {
  readonly attrs: ReadonlyArray<string>;
  readonly anims: ReadonlyArray<string>;
}

function lowerFill(
  layerId: string,
  layer: Layer,
  sizeCurve: Curve<Vec>,
  ctx: RenderContext,
): FillOutput {
  const fillCurve = track(ctx.ir, layerId, "fill", ctx.queryOptions);
  if (paintIsTransparent(fillCurve, ctx.duration)) {
    return { attrs: [attr("fill", "none")], anims: [] };
  }

  const kinds = paintKindsOf(fillCurve, ctx.duration);
  const nonSolid = [...kinds].filter((kind) => kind !== "solid");

  if (nonSolid.length === 0) {
    const colorCurve = mapCurve(fillCurve, (p): Color => (p.kind === "solid" ? p.color : [0, 0, 0, 0]));
    const rgbTrack = lowerContinuous(colorCurve, layerId, "fill", rgbOf, ctx, true);
    const alphaTrack = lowerContinuous(colorCurve, layerId, "fill", (c) => fmt(alphaOf(c), ctx.precision), ctx, false);
    const attrs = [attr("fill", rgbTrack.initial)];
    if (alphaTrack.animated || alphaTrack.initial !== "1") attrs.push(attr("fill-opacity", alphaTrack.initial));
    const anims: string[] = [];
    if (rgbTrack.animated) anims.push(renderAnimate("fill", rgbTrack, ctx));
    if (alphaTrack.animated) anims.push(renderAnimate("fill-opacity", alphaTrack, ctx));
    return { attrs, anims };
  }

  const hasConic = nonSolid.includes("conic");
  const hasLinear = nonSolid.includes("linear");
  const hasRadial = nonSolid.includes("radial");

  if (hasConic) {
    ctx.notes.push({
      feature: "paint.conic",
      handling: "approximated",
      layer: layerId,
      property: "fill",
      detail: "SVG has no native conic gradient; approximated with an angled linearGradient",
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
    const stopColorCurve = mapCurve(fillCurve, (p) => stopColorAt(p, offset));
    const rgb = lowerContinuous(stopColorCurve, layerId, "fill", rgbOf, ctx, false);
    const alpha = lowerContinuous(stopColorCurve, layerId, "fill", (c) => fmt(alphaOf(c), ctx.precision), ctx, false);
    const stopAttrs = [attr("offset", fmt(offset, ctx.precision)), attr("stop-color", rgb.initial)];
    if (alpha.animated || alpha.initial !== "1") stopAttrs.push(attr("stop-opacity", alpha.initial));
    const stopAnims = [renderAnimate("stop-color", rgb, ctx), renderAnimate("stop-opacity", alpha, ctx)].filter((s) => s.length > 0);
    return element("stop", stopAttrs, stopAnims.map((a) => indent(a, 3, ctx.pretty)), 2, ctx.pretty);
  });

  const primary = hasRadial && !hasLinear && !hasConic ? "radial" : "linear";

  if (primary === "linear") {
    const endpointsOf = (paint: Paint): readonly [Vec, Vec] => {
      if (paint.kind === "linear") return [paint.from, paint.to];
      if (paint.kind === "conic") return conicEndpoints(paint.angle);
      if (paint.kind === "radial") return [paint.center, [paint.center[0] + paint.radius, paint.center[1]]];
      const firstLinear = fillCurve.segments.find((s) => s.start.kind === "linear")?.start ?? fillCurve.segments.find((s) => s.end.kind === "linear")?.end;
      if (firstLinear?.kind === "linear") return [firstLinear.from, firstLinear.to];
      const firstConic = fillCurve.segments.find((s) => s.start.kind === "conic")?.start ?? fillCurve.segments.find((s) => s.end.kind === "conic")?.end;
      if (firstConic?.kind === "conic") return conicEndpoints(firstConic.angle);
      return [[0, 0], [1, 0]];
    };
    const x1 = lowerContinuous(mapCurve(fillCurve, (p) => endpointsOf(p)[0][0]), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, true);
    const y1 = lowerContinuous(mapCurve(fillCurve, (p) => endpointsOf(p)[0][1]), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, false);
    const x2 = lowerContinuous(mapCurve(fillCurve, (p) => endpointsOf(p)[1][0]), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, false);
    const y2 = lowerContinuous(mapCurve(fillCurve, (p) => endpointsOf(p)[1][1]), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, false);
    const gradAttrs = [
      attr("id", gradId),
      attr("gradientUnits", "objectBoundingBox"),
      attr("x1", x1.initial),
      attr("y1", y1.initial),
      attr("x2", x2.initial),
      attr("y2", y2.initial),
    ];
    const gradAnims = [
      renderAnimate("x1", x1, ctx),
      renderAnimate("y1", y1, ctx),
      renderAnimate("x2", x2, ctx),
      renderAnimate("y2", y2, ctx),
    ]
      .filter((s) => s.length > 0)
      .map((a) => indent(a, 2, ctx.pretty));
    ctx.defs.push(element("linearGradient", gradAttrs, [...gradAnims, ...stopLines], 1, ctx.pretty));
    return { attrs: [attr("fill", `url(#${gradId})`)], anims: [] };
  }

  const radialTemplate =
    fillCurve.segments.find((s) => s.start.kind === "radial")?.start ??
    fillCurve.segments.find((s) => s.end.kind === "radial")?.end;
  const fallbackCenter: Vec = radialTemplate?.kind === "radial" ? radialTemplate.center : [0.5, 0.5];
  const fallbackRadius = radialTemplate?.kind === "radial" ? radialTemplate.radius : 0.5;
  const radialOf = (paint: Paint): readonly [Vec, number] =>
    paint.kind === "radial" ? [paint.center, paint.radius] : [fallbackCenter, fallbackRadius];

  const sizeStatic = sizeCurve.exact && sizeCurve.segments.every((seg) => seg.start[0] === sizeCurve.at(0)[0] && seg.start[1] === sizeCurve.at(0)[1] && seg.end[0] === sizeCurve.at(0)[0] && seg.end[1] === sizeCurve.at(0)[1]);
  const box = layer.kind === "path" ? pathBounds(layer.segments) : undefined;
  const useUserSpace = layer.kind === "path" ? box !== undefined : sizeStatic;

  if (useUserSpace) {
    const [w0, h0] = sizeCurve.at(0);
    const minX = box ? box.min[0] : -w0 / 2;
    const minY = box ? box.min[1] : -h0 / 2;
    const bw = box ? box.max[0] - box.min[0] : w0;
    const bh = box ? box.max[1] - box.min[1] : h0;
    const cx = lowerContinuous(mapCurve(fillCurve, (p) => minX + radialOf(p)[0][0] * bw), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, true);
    const cy = lowerContinuous(mapCurve(fillCurve, (p) => minY + radialOf(p)[0][1] * bh), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, false);
    const r = lowerContinuous(mapCurve(fillCurve, (p) => radialOf(p)[1] * Math.max(bw, bh)), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, false);
    const gradAttrs = [
      attr("id", gradId),
      attr("gradientUnits", "userSpaceOnUse"),
      attr("cx", cx.initial),
      attr("cy", cy.initial),
      attr("r", r.initial),
    ];
    const gradAnims = [renderAnimate("cx", cx, ctx), renderAnimate("cy", cy, ctx), renderAnimate("r", r, ctx)]
      .filter((s) => s.length > 0)
      .map((a) => indent(a, 2, ctx.pretty));
    ctx.defs.push(element("radialGradient", gradAttrs, [...gradAnims, ...stopLines], 1, ctx.pretty));
    return { attrs: [attr("fill", `url(#${gradId})`)], anims: [] };
  }

  ctx.notes.push({
    feature: "paint.radial",
    handling: "approximated",
    layer: layerId,
    property: "fill",
    detail: "radial gradient on animated-size layer uses objectBoundingBox coordinates",
  });
  const cx = lowerContinuous(mapCurve(fillCurve, (p) => radialOf(p)[0][0]), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, true);
  const cy = lowerContinuous(mapCurve(fillCurve, (p) => radialOf(p)[0][1]), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, false);
  const r = lowerContinuous(mapCurve(fillCurve, (p) => radialOf(p)[1]), layerId, "fill", (v) => fmt(v, ctx.precision), ctx, false);
  const gradAttrs = [
    attr("id", gradId),
    attr("gradientUnits", "objectBoundingBox"),
    attr("cx", cx.initial),
    attr("cy", cy.initial),
    attr("r", r.initial),
  ];
  const gradAnims = [renderAnimate("cx", cx, ctx), renderAnimate("cy", cy, ctx), renderAnimate("r", r, ctx)]
    .filter((s) => s.length > 0)
    .map((a) => indent(a, 2, ctx.pretty));
  ctx.defs.push(element("radialGradient", gradAttrs, [...gradAnims, ...stopLines], 1, ctx.pretty));
  return { attrs: [attr("fill", `url(#${gradId})`)], anims: [] };
}

function lowerStroke(layerId: string, ctx: RenderContext): FillOutput {
  const widthCurve = track(ctx.ir, layerId, "strokeWidth", ctx.queryOptions);
  const widthTrack = lowerContinuous(widthCurve, layerId, "strokeWidth", (w) => fmt(w, ctx.precision), ctx, true);
  if (!widthTrack.animated && widthTrack.initial === "0") {
    return { attrs: [], anims: [] };
  }
  const colorCurve = track(ctx.ir, layerId, "strokeColor", ctx.queryOptions);
  const rgbTrack = lowerContinuous(colorCurve, layerId, "strokeColor", rgbOf, ctx, true);
  const alphaTrack = lowerContinuous(colorCurve, layerId, "strokeColor", (c) => fmt(alphaOf(c), ctx.precision), ctx, false);
  const attrs = [attr("stroke", rgbTrack.initial), attr("stroke-width", widthTrack.initial)];
  if (alphaTrack.animated || alphaTrack.initial !== "1") attrs.push(attr("stroke-opacity", alphaTrack.initial));
  const anims: string[] = [];
  if (rgbTrack.animated) anims.push(renderAnimate("stroke", rgbTrack, ctx));
  if (alphaTrack.animated) anims.push(renderAnimate("stroke-opacity", alphaTrack, ctx));
  if (widthTrack.animated) anims.push(renderAnimate("stroke-width", widthTrack, ctx));
  return { attrs, anims };
}

function wrapTransforms(
  layerId: string,
  innerRender: (depth: number, extraAttrs: ReadonlyArray<string>, extraAnims: ReadonlyArray<string>) => string,
  depth: number,
  ctx: RenderContext,
): string {
  const offsetCurve = track(ctx.ir, layerId, "offset", ctx.queryOptions);
  const rotateCurve = track(ctx.ir, layerId, "rotate", ctx.queryOptions);
  const scaleCurve = track(ctx.ir, layerId, "scale", ctx.queryOptions);
  const opacityCurve = track(ctx.ir, layerId, "opacity", ctx.queryOptions);
  const visibleCurve = track(ctx.ir, layerId, "visible", ctx.queryOptions);

  const offsetTrack = lowerContinuous(offsetCurve, layerId, "offset", ([x, y]) => `${fmt(x, ctx.precision)} ${fmt(y, ctx.precision)}`, ctx, true);
  const rotateTrack = lowerContinuous(rotateCurve, layerId, "rotate", (deg) => fmt(deg, ctx.precision), ctx, true);
  const scaleTrack = lowerContinuous(scaleCurve, layerId, "scale", ([sx, sy]) => `${fmt(sx, ctx.precision)} ${fmt(sy, ctx.precision)}`, ctx, true);
  const opacityTrack = lowerContinuous(opacityCurve, layerId, "opacity", (v) => fmt(v, ctx.precision), ctx, true);
  const visibleTrack = lowerDiscrete(visibleCurve, (v) => (v ? "inline" : "none"), ctx);

  const hasOffset = offsetTrack.animated || !isZeroVec(offsetCurve.at(0));
  const hasRotate = rotateTrack.animated || Math.abs(rotateCurve.at(0)) >= 1e-9;
  const hasScale = scaleTrack.animated || !isUnitVec(scaleCurve.at(0));

  const anyTransformAnimated = offsetTrack.animated || rotateTrack.animated || scaleTrack.animated;
  const activeCount = (hasOffset ? 1 : 0) + (hasRotate ? 1 : 0) + (hasScale ? 1 : 0);

  const commonAttrs: string[] = [];
  const commonAnims: string[] = [];
  if (opacityTrack.animated || opacityTrack.initial !== "1") {
    commonAttrs.push(attr("opacity", opacityTrack.initial));
    if (opacityTrack.animated) commonAnims.push(renderAnimate("opacity", opacityTrack, ctx));
  }
  if (visibleTrack.animated || visibleTrack.initial !== "inline") {
    commonAttrs.push(attr("display", visibleTrack.initial));
    if (visibleTrack.animated) commonAnims.push(renderAnimate("display", visibleTrack, ctx));
  }

  if (!anyTransformAnimated) {
    const parts: string[] = [];
    if (hasOffset) parts.push(`translate(${offsetTrack.initial})`);
    if (hasRotate) parts.push(`rotate(${rotateTrack.initial})`);
    if (hasScale) parts.push(`scale(${scaleTrack.initial})`);
    if (parts.length > 0) commonAttrs.push(attr("transform", parts.join(" ")));
    return innerRender(depth, commonAttrs, commonAnims);
  }

  if (activeCount === 1) {
    if (hasOffset) {
      commonAttrs.push(attr("transform", `translate(${offsetTrack.initial})`));
      commonAnims.push(renderAnimate("transform", offsetTrack, ctx, "animateTransform", "translate"));
    } else if (hasRotate) {
      commonAttrs.push(attr("transform", `rotate(${rotateTrack.initial})`));
      commonAnims.push(renderAnimate("transform", rotateTrack, ctx, "animateTransform", "rotate"));
    } else if (hasScale) {
      commonAttrs.push(attr("transform", `scale(${scaleTrack.initial})`));
      commonAnims.push(renderAnimate("transform", scaleTrack, ctx, "animateTransform", "scale"));
    }
    return innerRender(depth, commonAttrs, commonAnims);
  }

  type Stage = { readonly attrs: ReadonlyArray<string>; readonly anims: ReadonlyArray<string> };
  const stages: Stage[] = [];
  if (hasOffset) {
    stages.push({
      attrs: [attr("transform", `translate(${offsetTrack.initial})`)],
      anims: offsetTrack.animated ? [renderAnimate("transform", offsetTrack, ctx, "animateTransform", "translate")] : [],
    });
  }
  if (hasRotate) {
    stages.push({
      attrs: [attr("transform", `rotate(${rotateTrack.initial})`)],
      anims: rotateTrack.animated ? [renderAnimate("transform", rotateTrack, ctx, "animateTransform", "rotate")] : [],
    });
  }
  if (hasScale) {
    stages.push({
      attrs: [attr("transform", `scale(${scaleTrack.initial})`)],
      anims: scaleTrack.animated ? [renderAnimate("transform", scaleTrack, ctx, "animateTransform", "scale")] : [],
    });
  }

  const wrap = (index: number, currentDepth: number): string => {
    if (index === stages.length) {
      return innerRender(currentDepth, [], []);
    }
    const stage = stages[index]!;
    const stageAttrs = index === 0 ? [attr("data-layer", layerId), ...commonAttrs, ...stage.attrs] : [...stage.attrs];
    const stageAnims = index === 0 ? [...commonAnims, ...stage.anims] : [...stage.anims];
    const animLines = stageAnims.map((a) => indent(a, currentDepth + 1, ctx.pretty));
    const child = wrap(index + 1, currentDepth + 1);
    return element("g", stageAttrs, [...animLines, child], currentDepth, ctx.pretty);
  };

  return wrap(0, depth);
}

function renderRectGeometry(
  layerId: string,
  sizeCurve: Curve<Vec>,
  ctx: RenderContext,
): { readonly attrs: ReadonlyArray<string>; readonly anims: ReadonlyArray<string> } {
  const xTrack = lowerContinuous(mapCurve(sizeCurve, ([w]) => -w / 2), layerId, "size", (v) => fmt(v, ctx.precision), ctx, true);
  const yTrack = lowerContinuous(mapCurve(sizeCurve, ([, h]) => -h / 2), layerId, "size", (v) => fmt(v, ctx.precision), ctx, false);
  const wTrack = lowerContinuous(mapCurve(sizeCurve, ([w]) => w), layerId, "size", (v) => fmt(v, ctx.precision), ctx, false);
  const hTrack = lowerContinuous(mapCurve(sizeCurve, ([, h]) => h), layerId, "size", (v) => fmt(v, ctx.precision), ctx, false);
  const radiusCurve = track(ctx.ir, layerId, "radius", ctx.queryOptions);
  const rTrack = lowerContinuous(radiusCurve, layerId, "radius", (v) => fmt(Math.max(0, v), ctx.precision), ctx, true);

  const attrs = [attr("x", xTrack.initial), attr("y", yTrack.initial), attr("width", wTrack.initial), attr("height", hTrack.initial)];
  if (rTrack.animated || rTrack.initial !== "0") attrs.push(attr("rx", rTrack.initial), attr("ry", rTrack.initial));
  const anims: string[] = [];
  if (xTrack.animated) anims.push(renderAnimate("x", xTrack, ctx));
  if (yTrack.animated) anims.push(renderAnimate("y", yTrack, ctx));
  if (wTrack.animated) anims.push(renderAnimate("width", wTrack, ctx));
  if (hTrack.animated) anims.push(renderAnimate("height", hTrack, ctx));
  if (rTrack.animated) {
    anims.push(renderAnimate("rx", rTrack, ctx));
    anims.push(renderAnimate("ry", rTrack, ctx));
  }
  return { attrs, anims };
}

function renderEllipseGeometry(
  layerId: string,
  sizeCurve: Curve<Vec>,
  ctx: RenderContext,
): { readonly attrs: ReadonlyArray<string>; readonly anims: ReadonlyArray<string> } {
  const rxTrack = lowerContinuous(mapCurve(sizeCurve, ([w]) => Math.max(0, w / 2)), layerId, "size", (v) => fmt(v, ctx.precision), ctx, true);
  const ryTrack = lowerContinuous(mapCurve(sizeCurve, ([, h]) => Math.max(0, h / 2)), layerId, "size", (v) => fmt(v, ctx.precision), ctx, false);
  const attrs = [attr("cx", "0"), attr("cy", "0"), attr("rx", rxTrack.initial), attr("ry", ryTrack.initial)];
  const anims: string[] = [];
  if (rxTrack.animated) anims.push(renderAnimate("rx", rxTrack, ctx));
  if (ryTrack.animated) anims.push(renderAnimate("ry", ryTrack, ctx));
  return { attrs, anims };
}

function renderLayer(layerId: string, depth: number, ctx: RenderContext): string {
  const layer = ctx.ir.layers[layerId];
  if (layer === undefined) return "";

  const isRoot = layerId === ctx.ir.root;
  const idAttr = (extra: ReadonlyArray<string>) => (extra.some((a) => a.startsWith("data-layer=")) ? extra : [attr("data-layer", layerId), ...extra]);

  return wrapTransforms(
    layerId,
    (d, extraAttrs, extraAnims) => {
      const hasOuterLayerAttr = d > depth;
      const baseAttrs = hasOuterLayerAttr ? extraAttrs : idAttr(extraAttrs);
      const animLines = extraAnims.map((a) => indent(a, d + 1, ctx.pretty));

      switch (layer.kind) {
        case "group": {
          if (isRoot && baseAttrs.length === 1 && animLines.length === 0) {
            return joinLines(layer.children.map((childId) => renderLayer(childId, d, ctx)), ctx.pretty);
          }
          const children = layer.children.map((childId) => renderLayer(childId, d + 1, ctx));
          return element("g", baseAttrs, [...animLines, ...children], d, ctx.pretty);
        }

        case "clip": {
          const clipId = `${ctx.idPrefix}-clip-${ctx.nextId++}`;
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          let aperture: string;
          if (layer.shape.kind === "rect") {
            const geom = renderRectGeometry(layerId, sizeCurve, ctx);
            aperture = element("rect", geom.attrs, geom.anims.map((a) => indent(a, 3, ctx.pretty)), 2, ctx.pretty);
          } else if (layer.shape.kind === "ellipse") {
            const geom = renderEllipseGeometry(layerId, sizeCurve, ctx);
            aperture = element("ellipse", geom.attrs, geom.anims.map((a) => indent(a, 3, ctx.pretty)), 2, ctx.pretty);
          } else {
            aperture = element("path", [attr("d", pathDataOf(layer.shape.segments, ctx.precision))], [], 2, ctx.pretty);
          }
          ctx.defs.push(element("clipPath", [attr("id", clipId)], [aperture], 1, ctx.pretty));
          const children = layer.children.map((childId) => renderLayer(childId, d + 1, ctx));
          return element("g", [...baseAttrs, attr("clip-path", `url(#${clipId})`)], [...animLines, ...children], d, ctx.pretty);
        }

        case "rect": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          const geom = renderRectGeometry(layerId, sizeCurve, ctx);
          const fill = lowerFill(layerId, layer, sizeCurve, ctx);
          const stroke = lowerStroke(layerId, ctx);
          const allAnims = [...extraAnims, ...geom.anims, ...fill.anims, ...stroke.anims].map((a) => indent(a, d + 1, ctx.pretty));
          return element("rect", [...baseAttrs, ...geom.attrs, ...fill.attrs, ...stroke.attrs], allAnims, d, ctx.pretty);
        }

        case "ellipse": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          const geom = renderEllipseGeometry(layerId, sizeCurve, ctx);
          const fill = lowerFill(layerId, layer, sizeCurve, ctx);
          const stroke = lowerStroke(layerId, ctx);
          const allAnims = [...extraAnims, ...geom.anims, ...fill.anims, ...stroke.anims].map((a) => indent(a, d + 1, ctx.pretty));
          return element("ellipse", [...baseAttrs, ...geom.attrs, ...fill.attrs, ...stroke.attrs], allAnims, d, ctx.pretty);
        }

        case "path": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          const fill = lowerFill(layerId, layer, sizeCurve, ctx);
          const stroke = lowerStroke(layerId, ctx);
          const allAnims = [...extraAnims, ...fill.anims, ...stroke.anims].map((a) => indent(a, d + 1, ctx.pretty));
          return element("path", [...baseAttrs, attr("d", pathDataOf(layer.segments, ctx.precision)), ...fill.attrs, ...stroke.attrs], allAnims, d, ctx.pretty);
        }

        case "text": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          const fill = lowerFill(layerId, layer, sizeCurve, ctx);
          const contentCurve = track(ctx.ir, layerId, "content", ctx.queryOptions);
          const contentTrack = lowerDiscrete(contentCurve, (s) => s, ctx);
          const fontAttrs = [
            attr("x", "0"),
            attr("y", "0"),
            attr("text-anchor", "middle"),
            attr("dominant-baseline", "central"),
            attr("font-family", layer.font),
            attr("font-size", fmt(layer.fontSize, ctx.precision)),
            attr("font-weight", String(layer.weight)),
          ];

          if (!contentTrack.animated) {
            const allAnims = [...extraAnims, ...fill.anims].map((a) => indent(a, d + 1, ctx.pretty));
            return textElement([...baseAttrs, ...fontAttrs, ...fill.attrs], contentTrack.initial, allAnims, d, ctx.pretty);
          }

          ctx.notes.push({
            feature: "text.animated",
            handling: "baked",
            layer: layerId,
            property: "content",
            detail: `lowered ${contentTrack.values.length} text content states to discrete visibility-switched <text> elements`,
          });

          const unique = [...new Set(contentTrack.values)];
          const textChildren = unique.map((value) => {
            const displayTrack = lowerDiscrete(contentCurve, (s) => (s === value ? "inline" : "none"), ctx);
            const childAttrs = [...fontAttrs, ...fill.attrs, attr("display", displayTrack.initial)];
            const childAnims = [...fill.anims, renderAnimate("display", displayTrack, ctx)]
              .filter((s) => s.length > 0)
              .map((a) => indent(a, d + 2, ctx.pretty));
            return textElement(childAttrs, value, childAnims, d + 1, ctx.pretty);
          });
          return element("g", baseAttrs, [...animLines, ...textChildren], d, ctx.pretty);
        }

        case "image": {
          const sizeCurve = track(ctx.ir, layerId, "size", ctx.queryOptions);
          const xTrack = lowerContinuous(mapCurve(sizeCurve, ([w]) => -w / 2), layerId, "size", (v) => fmt(v, ctx.precision), ctx, true);
          const yTrack = lowerContinuous(mapCurve(sizeCurve, ([, h]) => -h / 2), layerId, "size", (v) => fmt(v, ctx.precision), ctx, false);
          const wTrack = lowerContinuous(mapCurve(sizeCurve, ([w]) => w), layerId, "size", (v) => fmt(v, ctx.precision), ctx, false);
          const hTrack = lowerContinuous(mapCurve(sizeCurve, ([, h]) => h), layerId, "size", (v) => fmt(v, ctx.precision), ctx, false);
          const imgAttrs = [
            attr("href", layer.src),
            attr("x", xTrack.initial),
            attr("y", yTrack.initial),
            attr("width", wTrack.initial),
            attr("height", hTrack.initial),
            attr("preserveAspectRatio", "none"),
          ];
          const allAnims = [
            ...extraAnims,
            renderAnimate("x", xTrack, ctx),
            renderAnimate("y", yTrack, ctx),
            renderAnimate("width", wTrack, ctx),
            renderAnimate("height", hTrack, ctx),
          ]
            .filter((s) => s.length > 0)
            .map((a) => indent(a, d + 1, ctx.pretty));
          return element("image", [...baseAttrs, ...imgAttrs], allAnims, d, ctx.pretty);
        }

        case "hole": {
          const [w, h] = track(ctx.ir, layerId, "size", ctx.queryOptions).at(0);
          ctx.notes.push({
            feature: "layer.hole",
            handling: "dropped",
            layer: layerId,
            detail: `host hole (${fmt(w, ctx.precision)}x${fmt(h, ctx.precision)}) has no standalone SVG content; emitted placeholder <g data-motionir-hole>`,
          });
          return element(
            "g",
            [...baseAttrs, attr("data-motionir-hole", layerId), attr("data-width", fmt(w, ctx.precision)), attr("data-height", fmt(h, ctx.precision))],
            animLines,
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

export function renderSvg(ir: SceneIR, duration: number, options: SvgOptions = {}): { readonly svg: string; readonly notes: ReadonlyArray<FeatureNote> } {
  const notes: FeatureNote[] = [];
  if (Object.keys(ir.params).length > 0) {
    notes.push({
      feature: "interactive",
      handling: "baked",
      detail: `interactive params (${Object.keys(ir.params).join(", ")}) baked for the emitted trace`,
    });
  }

  const ctx: RenderContext = {
    ir,
    duration,
    fps: options.fps ?? 60,
    precision: options.precision ?? 4,
    notes,
    queryOptions: {
      ...(options.params === undefined ? {} : { params: options.params }),
      ...(options.events === undefined ? {} : { events: options.events }),
      until: duration,
    },
    idPrefix: options.idPrefix ?? "m",
    repeatCount: options.repeatCount ?? 1,
    pretty: options.pretty ?? true,
    defs: [],
    nextId: 0,
  };

  const body = renderLayer(ir.root, 1, ctx);
  const children: string[] = [];
  if (options.title !== undefined) children.push(indent(`<title>${escapeXml(options.title)}</title>`, 1, ctx.pretty));
  if (ctx.defs.length > 0) children.push(element("defs", [], ctx.defs, 1, ctx.pretty));
  if (body.length > 0) children.push(body);

  const [w, h] = ir.size;
  const svgAttrs = [
    attr("xmlns", "http://www.w3.org/2000/svg"),
    attr("viewBox", `0 0 ${fmt(w, ctx.precision)} ${fmt(h, ctx.precision)}`),
    attr("width", fmt(w, ctx.precision)),
    attr("height", fmt(h, ctx.precision)),
  ];

  return {
    svg: element("svg", svgAttrs, children, 0, ctx.pretty),
    notes,
  };
}
