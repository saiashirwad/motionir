import type { Color, Ease, Paint, PathSeg, Property, Vec } from "motionir";
import type { Curve, Segment } from "motionir/query";
import type { FeatureNote } from "motionir/target";
import type {
  LottieBezier,
  LottieColor,
  LottieHandle,
  LottieKeyframe,
  LottieScalar,
  LottieVec2,
  LottieVec3,
} from "./types.ts";

export interface LottieLowerContext {
  readonly duration: number;
  readonly fps: number;
  readonly precision: number;
  readonly notes: FeatureNote[];
}

export const round = (value: number, precision: number): number => {
  const factor = 10 ** precision;
  const result = Math.round(value * factor) / factor;
  return Object.is(result, -0) ? 0 : result;
};

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

const linearEase: Ease = { kind: "linear" };
const stepEase: Ease = { kind: "step" };

const sameArray = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= 1e-6);

function handlesFor(ease: Ease, dim: number, precision: number): { readonly o: LottieHandle; readonly i: LottieHandle } {
  const x1 = ease.kind === "cubic" ? round(clamp01(ease.x1), precision) : 0.333;
  const y1 = ease.kind === "cubic" ? round(ease.y1, precision) : 0.333;
  const x2 = ease.kind === "cubic" ? round(clamp01(ease.x2), precision) : 0.667;
  const y2 = ease.kind === "cubic" ? round(ease.y2, precision) : 0.667;
  return {
    o: { x: Array.from({ length: dim }, () => x1), y: Array.from({ length: dim }, () => y1) },
    i: { x: Array.from({ length: dim }, () => x2), y: Array.from({ length: dim }, () => y2) },
  };
}

interface VectorAtom {
  readonly t0: number;
  readonly t1: number;
  readonly v0: ReadonlyArray<number>;
  readonly v1: ReadonlyArray<number>;
  readonly ease: Ease;
}

export function lowerArray(
  curve: Curve<ReadonlyArray<number>>,
  layer: string,
  property: Property,
  ctx: LottieLowerContext,
  spatial = false,
  trackNote = true,
): { readonly animated: false; readonly value: ReadonlyArray<number> } | { readonly animated: true; readonly keyframes: ReadonlyArray<LottieKeyframe<ReadonlyArray<number>>> } {
  const { duration, fps, precision, notes } = ctx;
  const clean = (arr: ReadonlyArray<number>): ReadonlyArray<number> => arr.map((v) => round(v, precision));
  const initial = clean(curve.at(0));

  if (duration <= 0 || curve.segments.length === 0) {
    return { animated: false, value: initial };
  }

  const endValue = clean(curve.at(duration));
  const constant =
    curve.exact &&
    sameArray(initial, endValue) &&
    curve.segments.every((seg) => sameArray(clean(seg.start), initial) && sameArray(clean(seg.end), initial));
  if (constant) {
    return { animated: false, value: initial };
  }

  const atoms: VectorAtom[] = [];
  let baked = false;

  for (const seg of curve.segments) {
    if (seg.to <= seg.from) continue;
    const vStart = clean(seg.start);
    const vEnd = clean(seg.end);
    if (!seg.exact) {
      if (!baked && trackNote) {
        baked = true;
        notes.push({
          feature: "blend",
          handling: "baked",
          layer,
          property,
          detail: `non-exact curve segment baked at ${fps} fps`,
        });
      }
      const steps = Math.max(2, Math.ceil((seg.to - seg.from) * fps));
      for (let i = 0; i < steps; i++) {
        const t0 = seg.from + ((seg.to - seg.from) * i) / steps;
        const t1 = seg.from + ((seg.to - seg.from) * (i + 1)) / steps;
        const p0 = i === 0 ? vStart : clean(curve.at(t0));
        const p1 = i + 1 === steps ? vEnd : clean(curve.at(t1));
        atoms.push({ t0, t1, v0: p0, v1: p1, ease: linearEase });
      }
      continue;
    }
    if (seg.ease.kind === "step" || sameArray(vStart, vEnd)) {
      atoms.push({ t0: seg.from, t1: seg.to, v0: vStart, v1: vStart, ease: stepEase });
      continue;
    }
    atoms.push({ t0: seg.from, t1: seg.to, v0: vStart, v1: vEnd, ease: seg.ease });
  }

  if (atoms.length === 0) {
    return { animated: false, value: initial };
  }

  const keyframes: LottieKeyframe<ReadonlyArray<number>>[] = [];
  const zeros = Array.from({ length: initial.length }, () => 0);

  let prevEnd: ReadonlyArray<number> | undefined;
  let prevWasHold = false;
  let lastFrame = -Infinity;

  for (const atom of atoms) {
    const f0 = round(atom.t0 * fps, precision);
    if (prevEnd !== undefined && !prevWasHold && !sameArray(prevEnd, atom.v0)) {
      const preFrame = round(Math.max(lastFrame + 1e-4, f0 - 1e-3), precision + 1);
      keyframes.push({ t: preFrame, s: prevEnd, h: 1 });
      lastFrame = preFrame;
    }
    const startFrame = f0 <= lastFrame ? round(lastFrame + 1e-4, precision + 1) : f0;
    const isHold = atom.ease.kind === "step" || sameArray(atom.v0, atom.v1);
    if (isHold) {
      if (!(prevWasHold && prevEnd !== undefined && sameArray(prevEnd, atom.v0))) {
        keyframes.push({ t: startFrame, s: atom.v0, h: 1 });
        lastFrame = startFrame;
      }
      prevEnd = atom.v0;
      prevWasHold = true;
    } else {
      const { o, i } = handlesFor(atom.ease, atom.v0.length, precision);
      keyframes.push(
        spatial
          ? { t: startFrame, s: atom.v0, o, i, to: zeros, ti: zeros }
          : { t: startFrame, s: atom.v0, o, i },
      );
      lastFrame = startFrame;
      prevEnd = atom.v1;
      prevWasHold = false;
    }
  }

  const opFrame = round(duration * fps, precision);
  if (prevEnd !== undefined && !prevWasHold && !sameArray(prevEnd, endValue)) {
    const preFrame = round(Math.max(lastFrame + 1e-4, opFrame - 1e-3), precision + 1);
    keyframes.push({ t: preFrame, s: prevEnd, h: 1 });
    lastFrame = preFrame;
  }
  const finalFrame = opFrame <= lastFrame ? round(lastFrame + 1e-4, precision + 1) : opFrame;
  keyframes.push({ t: finalFrame, s: endValue });

  if (keyframes.length <= 1 || keyframes.every((kf) => sameArray(kf.s, keyframes[0]!.s))) {
    return { animated: false, value: keyframes[0]!.s };
  }

  return { animated: true, keyframes };
}

export function lowerScalar(
  curve: Curve<number>,
  layer: string,
  property: Property,
  ctx: LottieLowerContext,
  trackNote = true,
): LottieScalar {
  const vecCurve = mapCurve(curve, (v): readonly [number] => [v]);
  const lowered = lowerArray(vecCurve, layer, property, ctx, false, trackNote);
  if (!lowered.animated) return { a: 0, k: lowered.value[0]! };
  return {
    a: 1,
    k: lowered.keyframes as ReadonlyArray<LottieKeyframe<readonly [number]>>,
  };
}

export function lowerVec2(
  curve: Curve<Vec>,
  layer: string,
  property: Property,
  ctx: LottieLowerContext,
  spatial = false,
  trackNote = true,
): LottieVec2 {
  const lowered = lowerArray(curve, layer, property, ctx, spatial, trackNote);
  if (!lowered.animated) return { a: 0, k: [lowered.value[0]!, lowered.value[1]!] };
  return {
    a: 1,
    k: lowered.keyframes as ReadonlyArray<LottieKeyframe<readonly [number, number]>>,
  };
}

export function lowerVec3(
  curve: Curve<readonly [number, number, number]>,
  layer: string,
  property: Property,
  ctx: LottieLowerContext,
  spatial = false,
  trackNote = true,
): LottieVec3 {
  const lowered = lowerArray(curve, layer, property, ctx, spatial, trackNote);
  if (!lowered.animated) return { a: 0, k: [lowered.value[0]!, lowered.value[1]!, lowered.value[2]!] };
  return {
    a: 1,
    k: lowered.keyframes as ReadonlyArray<LottieKeyframe<readonly [number, number, number]>>,
  };
}

export function lowerColor(
  curve: Curve<Color>,
  layer: string,
  property: Property,
  ctx: LottieLowerContext,
  trackNote = true,
): LottieColor {
  const rgba = mapCurve(curve, (c): readonly [number, number, number, number] => [clamp01(c[0]), clamp01(c[1]), clamp01(c[2]), 1]);
  const lowered = lowerArray(rgba, layer, property, ctx, false, trackNote);
  if (!lowered.animated) {
    return { a: 0, k: [lowered.value[0]!, lowered.value[1]!, lowered.value[2]!, 1] };
  }
  return {
    a: 1,
    k: lowered.keyframes as ReadonlyArray<LottieKeyframe<readonly [number, number, number, number]>>,
  };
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

function segmentCovering<T>(curve: Curve<T>, t: number): Segment<T> | undefined {
  return curve.segments.find((seg) => seg.from <= t + 1e-12 && t <= seg.to + 1e-12 && seg.to > seg.from);
}

export function composeOpacityCurve(
  opacityCurves: ReadonlyArray<Curve<number>>,
  visibleCurves: ReadonlyArray<Curve<boolean>>,
  duration: number,
): Curve<number> {
  const evalAt = (t: number): number => {
    for (const vis of visibleCurves) if (!vis.at(t)) return 0;
    let acc = 1;
    for (const op of opacityCurves) acc *= clamp01(op.at(t));
    return acc * 100;
  };

  if (duration <= 0) {
    const value = evalAt(0);
    return { exact: true, segments: [{ from: 0, to: 0, start: value, end: value, ease: stepEase, exact: true }], at: evalAt };
  }

  const rawMarks: number[] = [0, duration];
  for (const c of opacityCurves) for (const seg of c.segments) rawMarks.push(seg.from, seg.to);
  for (const c of visibleCurves) for (const seg of c.segments) rawMarks.push(seg.from, seg.to);

  const marks = rawMarks
    .filter((t) => t >= 0 && t <= duration)
    .toSorted((a, b) => a - b)
    .filter((t, i, arr) => i === 0 || t - arr[i - 1]! > 1e-9);

  const segments: Segment<number>[] = [];

  for (let i = 0; i < marks.length - 1; i++) {
    const a = marks[i]!;
    const b = marks[i + 1]!;
    const mid = (a + b) / 2;
    const shown = visibleCurves.every((c) => c.at(mid));
    if (!shown) {
      segments.push({ from: a, to: b, start: 0, end: 0, ease: stepEase, exact: true });
      continue;
    }

    const active: Array<{ readonly curve: Curve<number>; readonly seg: Segment<number> }> = [];
    let staticMult = 1;
    for (const op of opacityCurves) {
      const seg = segmentCovering(op, mid);
      if (seg === undefined) {
        staticMult *= clamp01(op.at(mid));
        continue;
      }
      const flat = seg.exact && (seg.ease.kind === "step" || Math.abs(seg.start - seg.end) <= 1e-9);
      if (flat) {
        staticMult *= clamp01(op.at(mid));
      } else {
        active.push({ curve: op, seg });
      }
    }

    if (active.length === 0) {
      const val = staticMult * 100;
      segments.push({ from: a, to: b, start: val, end: val, ease: stepEase, exact: true });
    } else if (active.length === 1) {
      const { seg } = active[0]!;
      const full = seg.exact && Math.abs(seg.from - a) <= 1e-9 && Math.abs(seg.to - b) <= 1e-9;
      if (full) {
        segments.push({
          from: a,
          to: b,
          start: clamp01(seg.start) * staticMult * 100,
          end: clamp01(seg.end) * staticMult * 100,
          ease: seg.ease,
          exact: true,
        });
      } else {
        segments.push({
          from: a,
          to: b,
          start: clamp01(active[0]!.curve.at(a)) * staticMult * 100,
          end: clamp01(active[0]!.curve.at(b)) * staticMult * 100,
          ease: linearEase,
          exact: false,
        });
      }
    } else {
      segments.push({
        from: a,
        to: b,
        start: evalAt(a),
        end: evalAt(b),
        ease: linearEase,
        exact: false,
      });
    }
  }

  return {
    exact: segments.every((s) => s.exact),
    segments,
    at: evalAt,
  };
}

export function segmentsToBeziers(segments: ReadonlyArray<PathSeg>, shift: Vec = [0, 0], precision = 4): ReadonlyArray<LottieBezier> {
  const [dx, dy] = shift;
  const pt = ([x, y]: Vec): [number, number] => [round(x + dx, precision), round(y + dy, precision)];
  const rel = (target: Vec, origin: Vec): [number, number] => [round(target[0] - origin[0], precision), round(target[1] - origin[1], precision)];

  const out: LottieBezier[] = [];
  let v: Array<[number, number]> = [];
  let iT: Array<[number, number]> = [];
  let oT: Array<[number, number]> = [];
  let cur: Vec = [0, 0];
  let closed = false;

  const flush = () => {
    if (v.length === 0) return;
    if (closed && v.length > 1) {
      const first = v[0]!;
      const last = v[v.length - 1]!;
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-4) {
        iT[0] = iT[v.length - 1]!;
        v.pop();
        iT.pop();
        oT.pop();
      }
    }
    out.push({ c: closed, v, i: iT, o: oT });
    v = [];
    iT = [];
    oT = [];
    closed = false;
  };

  for (const seg of segments) {
    switch (seg.kind) {
      case "move":
        flush();
        v.push(pt(seg.to));
        iT.push([0, 0]);
        oT.push([0, 0]);
        cur = seg.to;
        break;
      case "line":
        if (v.length === 0) {
          v.push(pt(cur));
          iT.push([0, 0]);
          oT.push([0, 0]);
        }
        oT[oT.length - 1] = [0, 0];
        v.push(pt(seg.to));
        iT.push([0, 0]);
        oT.push([0, 0]);
        cur = seg.to;
        break;
      case "cubic":
        if (v.length === 0) {
          v.push(pt(cur));
          iT.push([0, 0]);
          oT.push([0, 0]);
        }
        oT[oT.length - 1] = rel(seg.c1, cur);
        v.push(pt(seg.to));
        iT.push(rel(seg.c2, seg.to));
        oT.push([0, 0]);
        cur = seg.to;
        break;
      case "close":
        closed = true;
        flush();
        break;
    }
  }
  flush();
  return out;
}

const kappa = (4 * (Math.SQRT2 - 1)) / 3;

export function rectToBezier(w: number, h: number, radius: number, shift: Vec = [0, 0], precision = 4): LottieBezier {
  const hw = Math.max(0, w) / 2;
  const hh = Math.max(0, h) / 2;
  const r = Math.min(Math.max(0, radius), hw, hh);
  const [dx, dy] = shift;
  const p = (x: number, y: number): [number, number] => [round(x + dx, precision), round(y + dy, precision)];
  const d = (x: number, y: number): [number, number] => [round(x, precision), round(y, precision)];

  if (r <= 1e-6) {
    return {
      c: true,
      v: [p(-hw, -hh), p(hw, -hh), p(hw, hh), p(-hw, hh)],
      i: [[0, 0], [0, 0], [0, 0], [0, 0]],
      o: [[0, 0], [0, 0], [0, 0], [0, 0]],
    };
  }

  const k = r * kappa;
  return {
    c: true,
    v: [
      p(-hw + r, -hh),
      p(hw - r, -hh),
      p(hw, -hh + r),
      p(hw, hh - r),
      p(hw - r, hh),
      p(-hw + r, hh),
      p(-hw, hh - r),
      p(-hw, -hh + r),
    ],
    i: [
      d(-k, 0),
      [0, 0],
      d(0, -k),
      [0, 0],
      d(k, 0),
      [0, 0],
      d(0, k),
      [0, 0],
    ],
    o: [
      [0, 0],
      d(k, 0),
      [0, 0],
      d(0, k),
      [0, 0],
      d(-k, 0),
      [0, 0],
      d(0, -k),
    ],
  };
}

export function ellipseToBezier(w: number, h: number, shift: Vec = [0, 0], precision = 4): LottieBezier {
  const rx = Math.max(0, w) / 2;
  const ry = Math.max(0, h) / 2;
  const kx = rx * kappa;
  const ky = ry * kappa;
  const [dx, dy] = shift;
  const p = (x: number, y: number): [number, number] => [round(x + dx, precision), round(y + dy, precision)];
  const d = (x: number, y: number): [number, number] => [round(x, precision), round(y, precision)];
  return {
    c: true,
    v: [p(0, -ry), p(rx, 0), p(0, ry), p(-rx, 0)],
    i: [d(-kx, 0), d(0, -ky), d(kx, 0), d(0, ky)],
    o: [d(kx, 0), d(0, ky), d(-kx, 0), d(0, -ky)],
  };
}

export function samplePaintColor(paint: Paint, offset: number): Color {
  if (paint.kind === "solid") return paint.color;
  const stops = paint.stops;
  const first = stops[0]!;
  if (offset <= first[0] || stops.length === 1) return first[1];
  const last = stops[stops.length - 1]!;
  if (offset >= last[0]) return last[1];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (offset <= b[0]) {
      const span = b[0] - a[0];
      if (span <= 0) return b[1];
      const u = (offset - a[0]) / span;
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

export function unifiedGradientOffsets(curve: Curve<Paint>, duration: number): ReadonlyArray<number> {
  const set = new Set<number>();
  const add = (paint: Paint) => {
    if (paint.kind === "solid") return;
    for (const [at] of paint.stops) set.add(at);
  };
  add(curve.at(0));
  for (const seg of curve.segments) {
    add(seg.start);
    add(seg.end);
  }
  if (duration > 0) add(curve.at(duration));
  if (set.size < 2) {
    set.add(0);
    set.add(1);
  }
  return [...set].sort((a, b) => a - b);
}

export function encodeGradientStops(paint: Paint, offsets: ReadonlyArray<number>, includeAlpha: boolean, precision: number): ReadonlyArray<number> {
  const out: number[] = [];
  for (const offset of offsets) {
    const c = samplePaintColor(paint, offset);
    out.push(round(clamp01(offset), precision), round(clamp01(c[0]), precision), round(clamp01(c[1]), precision), round(clamp01(c[2]), precision));
  }
  if (includeAlpha) {
    for (const offset of offsets) {
      const c = samplePaintColor(paint, offset);
      out.push(round(clamp01(offset), precision), round(clamp01(c[3]), precision));
    }
  }
  return out;
}
