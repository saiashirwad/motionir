import type { Color, Ease, Paint, PaintStop, PathSeg, Property, Vec } from "motionir";
import type { Curve, Segment } from "motionir/query";
import { formatNumber, type FeatureNote } from "motionir/target";

export interface SmilTrack {
  readonly animated: boolean;
  readonly mode: "spline" | "discrete";
  readonly initial: string;
  readonly times: ReadonlyArray<string>;
  readonly values: ReadonlyArray<string>;
  readonly splines: ReadonlyArray<string>;
}

export interface LowerContext {
  readonly duration: number;
  readonly fps: number;
  readonly precision: number;
  readonly notes: FeatureNote[];
}

export interface Atom {
  readonly t0: number;
  readonly t1: number;
  readonly v0: string;
  readonly v1: string;
  readonly spline: string;
}

const linearSpline = "0 0 1 1";

export const fmt = (value: number, precision: number): string => formatNumber(value, precision);

export const rgbOf = (color: Color): string =>
  `rgb(${Math.round(Math.min(1, Math.max(0, color[0])) * 255)}, ${Math.round(Math.min(1, Math.max(0, color[1])) * 255)}, ${Math.round(Math.min(1, Math.max(0, color[2])) * 255)})`;

export const alphaOf = (color: Color): number => Math.min(1, Math.max(0, color[3]));

export function pathDataOf(segments: ReadonlyArray<PathSeg>, precision: number): string {
  const n = (v: number) => fmt(v, precision);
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
        parts.push(`C${n(seg.c1[0])} ${n(seg.c1[1])} ${n(seg.c2[0])} ${n(seg.c2[1])} ${n(seg.to[0])} ${n(seg.to[1])}`);
        break;
      case "close":
        parts.push("Z");
        break;
    }
  }
  return parts.join(" ");
}

const isOvershoot = (ease: Ease): boolean => ease.kind === "cubic" && (ease.y1 < 0 || ease.y1 > 1 || ease.y2 < 0 || ease.y2 > 1);

const splineOf = (ease: Ease, precision: number): string =>
  ease.kind === "cubic"
    ? `${fmt(ease.x1, precision)} ${fmt(ease.y1, precision)} ${fmt(ease.x2, precision)} ${fmt(ease.y2, precision)}`
    : linearSpline;

function stitchAtoms(atoms: ReadonlyArray<Atom>, initial: string, duration: number, precision: number): SmilTrack {
  if (atoms.length === 0) {
    return { animated: false, mode: "spline", initial, times: [], values: [], splines: [] };
  }
  const timeValues: number[] = [atoms[0]!.t0 / duration];
  const values: string[] = [atoms[0]!.v0];
  const splines: string[] = [];

  for (const atom of atoms) {
    const nt0 = Math.min(1, Math.max(0, atom.t0 / duration));
    const nt1 = Math.min(1, Math.max(0, atom.t1 / duration));
    if (values[values.length - 1] !== atom.v0) {
      timeValues.push(nt0);
      values.push(atom.v0);
      splines.push(linearSpline);
    }
    timeValues.push(nt1);
    values.push(atom.v1);
    splines.push(atom.spline);
  }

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

  const allSame = values.every((v) => v === values[0]);
  if (allSame) {
    return { animated: false, mode: "spline", initial: values[0]!, times: [], values: [], splines: [] };
  }

  return {
    animated: true,
    mode: "spline",
    initial: values[0]!,
    times: timeValues.map((t) => fmt(t, precision + 2)),
    values,
    splines,
  };
}

export function lowerContinuous<T>(
  curve: Curve<T>,
  layer: string,
  property: Property,
  format: (value: T) => string,
  ctx: LowerContext,
  trackNote = true,
): SmilTrack {
  const { duration, fps, precision, notes } = ctx;
  const initial = format(curve.at(0));
  if (duration <= 0 || curve.segments.length === 0) {
    return { animated: false, mode: "spline", initial, times: [], values: [], splines: [] };
  }

  const constant =
    curve.exact &&
    curve.segments.every((seg) => format(seg.start) === initial && format(seg.end) === initial) &&
    format(curve.at(duration)) === initial;
  if (constant) {
    return { animated: false, mode: "spline", initial, times: [], values: [], splines: [] };
  }

  const atoms: Atom[] = [];
  let bakedBlend = false;
  let bakedOvershoot = false;

  for (const seg of curve.segments) {
    if (seg.to <= seg.from) continue;
    const vStart = format(seg.start);
    const vEnd = format(seg.end);
    const overshoot = isOvershoot(seg.ease);
    if (!seg.exact || overshoot) {
      if (!seg.exact && !bakedBlend && trackNote) {
        bakedBlend = true;
        notes.push({
          feature: "blend",
          handling: "baked",
          layer,
          property,
          detail: `non-exact curve segment baked at ${fps} fps`,
        });
      }
      if (overshoot && !bakedOvershoot && trackNote) {
        bakedOvershoot = true;
        notes.push({
          feature: "easing.overshoot",
          handling: "baked",
          layer,
          property,
          detail: `overshoot cubic bezier outside [0, 1] baked at ${fps} fps for SMIL keySplines compatibility`,
        });
      }
      const steps = Math.max(2, Math.ceil((seg.to - seg.from) * fps));
      for (let i = 0; i < steps; i++) {
        const t0 = seg.from + ((seg.to - seg.from) * i) / steps;
        const t1 = seg.from + ((seg.to - seg.from) * (i + 1)) / steps;
        const p0 = i === 0 ? vStart : format(curve.at(t0));
        const p1 = i + 1 === steps ? vEnd : format(curve.at(t1));
        atoms.push({ t0, t1, v0: p0, v1: p1, spline: linearSpline });
      }
      continue;
    }

    if (seg.ease.kind === "step") {
      atoms.push({ t0: seg.from, t1: seg.to, v0: vStart, v1: vStart, spline: linearSpline });
      if (vStart !== vEnd) {
        atoms.push({ t0: seg.to, t1: seg.to, v0: vStart, v1: vEnd, spline: linearSpline });
      }
      continue;
    }

    atoms.push({ t0: seg.from, t1: seg.to, v0: vStart, v1: vEnd, spline: splineOf(seg.ease, precision) });
  }

  const endValue = format(curve.at(duration));
  const lastAtom = atoms[atoms.length - 1];
  if (lastAtom !== undefined && lastAtom.v1 !== endValue) {
    atoms.push({ t0: duration, t1: duration, v0: lastAtom.v1, v1: endValue, spline: linearSpline });
  }

  return stitchAtoms(atoms, initial, duration, precision);
}

export function lowerDiscrete<T>(
  curve: Curve<T>,
  format: (value: T) => string,
  ctx: LowerContext,
): SmilTrack {
  const { duration, precision } = ctx;
  const initial = format(curve.at(0));
  if (duration <= 0 || curve.segments.length === 0) {
    return { animated: false, mode: "discrete", initial, times: [], values: [], splines: [] };
  }
  const times: string[] = [];
  const values: string[] = [];
  for (const seg of curve.segments) {
    if (seg.to <= seg.from) continue;
    const val = format(seg.start);
    if (values.length > 0 && values[values.length - 1] === val) continue;
    times.push(fmt(Math.min(1, Math.max(0, seg.from / duration)), precision + 2));
    values.push(val);
  }
  const endVal = format(curve.at(duration));
  if (values.length > 0 && values[values.length - 1] !== endVal) {
    times.push("1");
    values.push(endVal);
  }
  if (values.length <= 1) {
    return { animated: false, mode: "discrete", initial: values[0] ?? initial, times: [], values: [], splines: [] };
  }
  return { animated: true, mode: "discrete", initial: values[0]!, times, values, splines: [] };
}

export function mapCurve<A, B>(curve: Curve<A>, map: (value: A) => B): Curve<B> {
  return {
    exact: curve.exact,
    segments: curve.segments.map((seg): Segment<B> => ({
      from: seg.from,
      to: seg.to,
      start: map(seg.start),
      end: map(seg.end),
      ease: seg.ease,
      exact: seg.exact,
    })),
    at: (t) => map(curve.at(t)),
  };
}

function sampleStops(stops: ReadonlyArray<PaintStop>, at: number): Color {
  const first = stops[0]!;
  if (at <= first[0] || stops.length === 1) return first[1];
  const last = stops[stops.length - 1]!;
  if (at >= last[0]) return last[1];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (at <= b[0]) {
      const span = b[0] - a[0];
      if (span <= 0) return b[1];
      const u = (at - a[0]) / span;
      return [
        a[1][0] + (b[1][0] - a[1][0]) * u,
        a[1][1] + (b[1][1] - a[1][1]) * u,
        a[1][2] + (b[1][2] - a[1][2]) * u,
        a[1][3] + (b[1][3] - a[1][3]) * u,
      ];
    }
  }
  return last[1];
}

export function paintStopsOf(paint: Paint): ReadonlyArray<PaintStop> {
  return paint.kind === "solid" ? [[0, paint.color], [1, paint.color]] : paint.stops;
}

export function unifiedOffsets(curve: Curve<Paint>, duration: number): ReadonlyArray<number> {
  const set = new Set<number>();
  const collect = (paint: Paint) => {
    if (paint.kind === "solid") return;
    for (const [offset] of paint.stops) set.add(offset);
  };
  collect(curve.at(0));
  for (const seg of curve.segments) {
    collect(seg.start);
    collect(seg.end);
  }
  if (duration > 0) collect(curve.at(duration));
  if (set.size < 2) {
    set.add(0);
    set.add(1);
  }
  return [...set].sort((a, b) => a - b);
}

export function stopColorAt(paint: Paint, offset: number): Color {
  return paint.kind === "solid" ? paint.color : sampleStops(paint.stops, offset);
}

export function conicEndpoints(angleDeg: number): readonly [Vec, Vec] {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = 0.5 * Math.cos(rad);
  const dy = 0.5 * Math.sin(rad);
  return [[0.5 - dx, 0.5 - dy], [0.5 + dx, 0.5 + dy]];
}
