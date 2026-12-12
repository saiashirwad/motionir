import type { Color, Ease, PathSeg, Property, Vec } from "motionir";
import type { Curve } from "motionir/query";
import {
  atomizeCurve,
  clamp,
  combineCurves,
  formatNumber,
  isOvershoot,
  type LowerContext,
} from "motionir/target";

export interface SmilTrack {
  readonly animated: boolean;
  readonly mode: "spline" | "discrete";
  readonly initial: string;
  readonly times: ReadonlyArray<string>;
  readonly values: ReadonlyArray<string>;
  readonly splines: ReadonlyArray<string>;
}

const linearSpline = "0 0 1 1";
export function clampedRadiusCurve(
  radiusCurve: Curve<number>,
  sizeCurve: Curve<Vec>,
  duration: number,
): Curve<number> {
  const clampR = (r: number, [w, h]: Vec) =>
    Math.min(Math.max(0, r), Math.max(0, w) / 2, Math.max(0, h) / 2);
  return combineCurves(
    radiusCurve,
    sizeCurve,
    duration,
    (x, y) => x === y,
    (x, y) => x[0] === y[0] && x[1] === y[1],
    clampR,
    (active, rSeg, sSeg, rVal, sVal) => {
      if (active === "a" && rSeg !== undefined) {
        if (isOvershoot(rSeg.ease)) return false;
        const cap = Math.min(Math.max(0, sVal[0]), Math.max(0, sVal[1])) / 2;
        return (
          (rSeg.start >= 0 &&
            rSeg.end >= 0 &&
            rSeg.start <= cap &&
            rSeg.end <= cap) ||
          (rSeg.start >= cap && rSeg.end >= cap)
        );
      }
      if (active === "b" && sSeg !== undefined) {
        if (isOvershoot(sSeg.ease)) return false;
        const r = Math.max(0, rVal);
        const [w0, h0] = sSeg.start;
        const [w1, h1] = sSeg.end;
        const cap0 = Math.min(Math.max(0, w0), Math.max(0, h0)) / 2;
        const cap1 = Math.min(Math.max(0, w1), Math.max(0, h1)) / 2;
        if (r <= cap0 && r <= cap1) return true;
        if (r >= cap0 && r >= cap1)
          return (w0 <= h0 && w1 <= h1) || (h0 <= w0 && h1 <= w1);
        return false;
      }
      return false;
    },
  );
}

export const rgbOf = (color: Color): string =>
  `rgb(${Math.round(clamp(color[0], 0, 1) * 255)}, ${Math.round(clamp(color[1], 0, 1) * 255)}, ${Math.round(clamp(color[2], 0, 1) * 255)})`;

export const alphaOf = (color: Color): number => clamp(color[3], 0, 1);

export function pathDataOf(
  segments: ReadonlyArray<PathSeg>,
  precision: number,
): string {
  const n = (v: number) => formatNumber(v, precision);
  const parts: string[] = [];
  for (const seg of segments) {
    switch (seg.kind) {
      case "move":
        parts.push(`M${n(seg.to[0])} ${n(seg.to[1])}`);
        break;
      case "line":
        parts.push(`L${n(seg.to[0])} ${n(seg.to[1])}`);
        break;
      case "cubic":
        parts.push(
          `C${n(seg.c1[0])} ${n(seg.c1[1])} ${n(seg.c2[0])} ${n(seg.c2[1])} ${n(seg.to[0])} ${n(seg.to[1])}`,
        );
        break;
      case "close":
        parts.push("Z");
        break;
    }
  }
  return parts.join(" ");
}

const splineOf = (ease: Ease, precision: number): string =>
  ease.kind === "cubic"
    ? `${formatNumber(ease.x1, precision)} ${formatNumber(ease.y1, precision)} ${formatNumber(ease.x2, precision)} ${formatNumber(ease.y2, precision)}`
    : linearSpline;

const staticTrack = (
  mode: "spline" | "discrete",
  initial: string,
): SmilTrack => ({
  animated: false,
  mode,
  initial,
  times: [],
  values: [],
  splines: [],
});

export function lowerContinuous<T>(
  curve: Curve<T>,
  layer: string,
  property: Property,
  format: (value: T) => string,
  ctx: LowerContext,
  trackNote = true,
): SmilTrack {
  const { duration, precision } = ctx;
  const { animated, initial, endValue, atoms } = atomizeCurve(curve, {
    layer,
    property,
    ctx,
    transform: format,
    same: (a, b) => a === b,
    trackNote,
    bakeOvershoot: true,
    overshootDetail: `overshoot cubic bezier outside [0, 1] baked at ${ctx.fps} fps for SMIL keySplines compatibility`,
  });
  if (!animated) return staticTrack("spline", initial);

  const timeValues: number[] = [atoms[0]!.t0 / duration];
  const values: string[] = [atoms[0]!.v0];
  const splines: string[] = [];

  const emitSpan = (
    t0: number,
    t1: number,
    v0: string,
    v1: string,
    spline: string,
  ) => {
    const nt0 = clamp(t0 / duration, 0, 1);
    const nt1 = clamp(t1 / duration, 0, 1);
    if (values[values.length - 1] !== v0) {
      timeValues.push(nt0);
      values.push(v0);
      splines.push(linearSpline);
    }
    timeValues.push(nt1);
    values.push(v1);
    splines.push(spline);
  };

  for (const atom of atoms) {
    if (atom.ease.kind === "step") {
      emitSpan(atom.t0, atom.t1, atom.v0, atom.v0, linearSpline);
      if (atom.v0 !== atom.v1)
        emitSpan(atom.t1, atom.t1, atom.v0, atom.v1, linearSpline);
    } else {
      emitSpan(
        atom.t0,
        atom.t1,
        atom.v0,
        atom.v1,
        splineOf(atom.ease, precision),
      );
    }
  }

  const lastAtom = atoms[atoms.length - 1]!;
  if (lastAtom.v1 !== endValue)
    emitSpan(duration, duration, lastAtom.v1, endValue, linearSpline);

  if (timeValues[0]! > 0) {
    timeValues.unshift(0);
    values.unshift(initial);
    splines.unshift(linearSpline);
  }
  if (timeValues[timeValues.length - 1]! < 1) {
    timeValues.push(1);
    values.push(values[values.length - 1]!);
    splines.push(linearSpline);
  }

  if (values.every((v) => v === values[0]))
    return staticTrack("spline", values[0]!);

  return {
    animated: true,
    mode: "spline",
    initial: values[0]!,
    times: timeValues.map((t) => formatNumber(t, precision + 2)),
    values,
    splines,
  };
}

export function lowerDiscrete<T>(
  curve: Curve<T>,
  format: (value: T) => string,
  ctx: LowerContext,
): SmilTrack {
  const { duration, precision } = ctx;
  const initial = format(curve.at(0));
  if (duration <= 0 || curve.segments.length === 0)
    return staticTrack("discrete", initial);
  const times: string[] = [];
  const values: string[] = [];
  for (const seg of curve.segments) {
    if (seg.to <= seg.from) continue;
    const val = format(seg.start);
    if (values.length > 0 && values[values.length - 1] === val) continue;
    times.push(formatNumber(clamp(seg.from / duration, 0, 1), precision + 2));
    values.push(val);
  }
  const endVal = format(curve.at(duration));
  if (values.length > 0 && values[values.length - 1] !== endVal) {
    times.push("1");
    values.push(endVal);
  }
  if (values.length <= 1) return staticTrack("discrete", values[0] ?? initial);
  return {
    animated: true,
    mode: "discrete",
    initial: values[0]!,
    times,
    values,
    splines: [],
  };
}

export function conicEndpoints(angleDeg: number): readonly [Vec, Vec] {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = 0.5 * Math.cos(rad);
  const dy = 0.5 * Math.sin(rad);
  return [
    [0.5 - dx, 0.5 - dy],
    [0.5 + dx, 0.5 + dy],
  ];
}
