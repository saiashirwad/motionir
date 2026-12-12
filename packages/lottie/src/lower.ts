import type { Color, Ease, Paint, PathSeg, Property, Vec } from "motionir";
import type { Curve, Segment } from "motionir/query";
import {
  atomizeCurve,
  clamp,
  mapCurve,
  samplePaintColor,
  segmentCovering,
  type AtomizedCurve,
  type LowerContext,
} from "motionir/target";
import type {
  LottieBezier,
  LottieColor,
  LottieHandle,
  LottieKeyframe,
  LottieScalar,
  LottieVec2,
  LottieVec3,
} from "./types.ts";

export const round = (value: number, precision: number): number => {
  const factor = 10 ** precision;
  const result = Math.round(value * factor) / factor;
  return Object.is(result, -0) ? 0 : result;
};

const linearEase: Ease = { kind: "linear" };
const stepEase: Ease = { kind: "step" };

const sameArray = (
  a: ReadonlyArray<number>,
  b: ReadonlyArray<number>,
): boolean =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= 1e-6);

export function handlesFor(
  ease: Ease,
  dim: number,
  precision: number,
): { readonly o: LottieHandle; readonly i: LottieHandle } {
  const x1 =
    ease.kind === "cubic" ? round(clamp(ease.x1, 0, 1), precision) : 0.333;
  const y1 = ease.kind === "cubic" ? round(ease.y1, precision) : 0.333;
  const x2 =
    ease.kind === "cubic" ? round(clamp(ease.x2, 0, 1), precision) : 0.667;
  const y2 = ease.kind === "cubic" ? round(ease.y2, precision) : 0.667;
  return {
    o: {
      x: Array.from({ length: dim }, () => x1),
      y: Array.from({ length: dim }, () => y1),
    },
    i: {
      x: Array.from({ length: dim }, () => x2),
      y: Array.from({ length: dim }, () => y2),
    },
  };
}

export function lowerArray(
  curve: Curve<ReadonlyArray<number>>,
  layer: string,
  property: Property,
  ctx: LowerContext,
  spatial = false,
  trackNote = true,
):
  | { readonly animated: false; readonly value: ReadonlyArray<number> }
  | {
      readonly animated: true;
      readonly keyframes: ReadonlyArray<LottieKeyframe<ReadonlyArray<number>>>;
    } {
  const { precision } = ctx;
  const clean = (arr: ReadonlyArray<number>): ReadonlyArray<number> =>
    arr.map((v) => round(v, precision));
  const lowered = atomizeCurve(curve, {
    layer,
    property,
    ctx,
    transform: clean,
    same: sameArray,
    trackNote,
  });
  if (!lowered.animated) return { animated: false, value: lowered.initial };
  const keyframes = lowerKeyframes(
    lowered,
    ctx,
    sameArray,
    lowered.initial.length,
    spatial,
  );
  if (
    keyframes.length <= 1 ||
    keyframes.every((kf) => sameArray(kf.s, keyframes[0]!.s))
  ) {
    return { animated: false, value: keyframes[0]!.s };
  }
  return { animated: true, keyframes };
}

export function lowerKeyframes<T>(
  { atoms, endValue }: AtomizedCurve<T>,
  { duration, fps, precision }: LowerContext,
  same: (a: T, b: T) => boolean,
  dimensions: number,
  spatial = false,
): ReadonlyArray<LottieKeyframe<T>> {
  const timePrecision = Math.max(4, precision + 1);
  const keyframes: LottieKeyframe<T>[] = [];
  const zeros = Array.from({ length: dimensions }, () => 0);

  let prevEnd: T | undefined;
  let prevWasHold = false;
  let lastFrame = -Infinity;

  const pushJumpGuard = (targetFrame: number, nextValue: T) => {
    if (prevEnd !== undefined && !prevWasHold && !same(prevEnd, nextValue)) {
      const preFrame = round(
        Math.max(lastFrame + 1e-4, targetFrame - 1e-3),
        timePrecision,
      );
      keyframes.push({ t: preFrame, s: prevEnd, h: 1 });
      lastFrame = preFrame;
    }
  };

  for (const atom of atoms) {
    const f0 = round(atom.t0 * fps, precision);
    pushJumpGuard(f0, atom.v0);
    const startFrame =
      f0 <= lastFrame ? round(lastFrame + 1e-4, timePrecision) : f0;
    const isHold = atom.ease.kind === "step" || same(atom.v0, atom.v1);
    if (isHold) {
      if (!(prevWasHold && prevEnd !== undefined && same(prevEnd, atom.v0))) {
        keyframes.push({ t: startFrame, s: atom.v0, h: 1 });
        lastFrame = startFrame;
      }
      prevEnd = atom.v0;
      prevWasHold = true;
    } else {
      const { o, i } = handlesFor(atom.ease, dimensions, precision);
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
  pushJumpGuard(opFrame, endValue);
  const finalFrame =
    opFrame <= lastFrame ? round(lastFrame + 1e-4, timePrecision) : opFrame;
  keyframes.push({ t: finalFrame, s: endValue });

  return keyframes;
}

function lowerTuple<T extends ReadonlyArray<number>>(
  curve: Curve<T>,
  layer: string,
  property: Property,
  ctx: LowerContext,
  spatial = false,
  trackNote = true,
):
  | { readonly a: 0; readonly k: T }
  | { readonly a: 1; readonly k: ReadonlyArray<LottieKeyframe<T>> } {
  const lowered = lowerArray(curve, layer, property, ctx, spatial, trackNote);
  return lowered.animated
    ? { a: 1, k: lowered.keyframes as ReadonlyArray<LottieKeyframe<T>> }
    : { a: 0, k: lowered.value as T };
}

export function lowerScalar(
  curve: Curve<number>,
  layer: string,
  property: Property,
  ctx: LowerContext,
  trackNote = true,
): LottieScalar {
  const lowered = lowerArray(
    mapCurve(curve, (v): readonly [number] => [v]),
    layer,
    property,
    ctx,
    false,
    trackNote,
  );
  return lowered.animated
    ? {
        a: 1,
        k: lowered.keyframes as ReadonlyArray<
          LottieKeyframe<readonly [number]>
        >,
      }
    : { a: 0, k: lowered.value[0]! };
}

export const lowerVec2 = (
  curve: Curve<Vec>,
  layer: string,
  property: Property,
  ctx: LowerContext,
  spatial = false,
  trackNote = true,
): LottieVec2 => lowerTuple(curve, layer, property, ctx, spatial, trackNote);

export const lowerVec3 = (
  curve: Curve<readonly [number, number, number]>,
  layer: string,
  property: Property,
  ctx: LowerContext,
  spatial = false,
  trackNote = true,
): LottieVec3 => lowerTuple(curve, layer, property, ctx, spatial, trackNote);

function solidChannel(value: number, precision: number): number {
  const channel = clamp(value, 0, 1);
  if (precision < 3 || !Number.isInteger(channel * 255)) return channel;
  const scale = 10 ** precision;
  return Math.ceil(channel * scale) / scale;
}

export const lowerColor = (
  curve: Curve<Color>,
  layer: string,
  property: Property,
  ctx: LowerContext,
  trackNote = true,
): LottieColor =>
  lowerTuple(
    mapCurve(curve, (c): readonly [number, number, number, number] => [
      solidChannel(c[0], ctx.precision),
      solidChannel(c[1], ctx.precision),
      solidChannel(c[2], ctx.precision),
      1,
    ]),
    layer,
    property,
    ctx,
    false,
    trackNote,
  );

export function composeOpacityCurve(
  opacityCurves: ReadonlyArray<Curve<number>>,
  visibleCurves: ReadonlyArray<Curve<boolean>>,
  duration: number,
): Curve<number> {
  const evalAt = (t: number): number => {
    for (const vis of visibleCurves) if (!vis.at(t)) return 0;
    let acc = 1;
    for (const op of opacityCurves) acc *= clamp(op.at(t), 0, 1);
    return acc * 100;
  };

  if (duration <= 0) {
    const value = evalAt(0);
    return {
      exact: true,
      segments: [
        {
          from: 0,
          to: 0,
          start: value,
          end: value,
          ease: stepEase,
          exact: true,
        },
      ],
      at: evalAt,
    };
  }

  const rawMarks: number[] = [0, duration];
  for (const c of opacityCurves)
    for (const seg of c.segments) rawMarks.push(seg.from, seg.to);
  for (const c of visibleCurves)
    for (const seg of c.segments) rawMarks.push(seg.from, seg.to);

  const marks = rawMarks
    .filter((t) => t >= 0 && t <= duration)
    .toSorted((a, b) => a - b)
    .filter((t, i, arr) => i === 0 || t - arr[i - 1]! > 1e-9);

  const segments: Segment<number>[] = [];

  for (let i = 0; i < marks.length - 1; i++) {
    const a = marks[i]!;
    const b = marks[i + 1]!;
    const mid = (a + b) / 2;
    if (!visibleCurves.every((c) => c.at(mid))) {
      segments.push({
        from: a,
        to: b,
        start: 0,
        end: 0,
        ease: stepEase,
        exact: true,
      });
      continue;
    }

    const active: Array<{
      readonly curve: Curve<number>;
      readonly seg: Segment<number>;
    }> = [];
    let staticMult = 1;
    for (const op of opacityCurves) {
      const seg = segmentCovering(op, mid);
      const flat =
        seg === undefined ||
        (seg.exact &&
          (seg.ease.kind === "step" || Math.abs(seg.start - seg.end) <= 1e-9));
      if (flat) staticMult *= clamp(op.at(mid), 0, 1);
      else active.push({ curve: op, seg });
    }

    if (active.length === 0) {
      const val = staticMult * 100;
      segments.push({
        from: a,
        to: b,
        start: val,
        end: val,
        ease: stepEase,
        exact: true,
      });
    } else if (active.length === 1) {
      const { curve: activeCurve, seg } = active[0]!;
      const full =
        seg.exact &&
        Math.abs(seg.from - a) <= 1e-9 &&
        Math.abs(seg.to - b) <= 1e-9;
      segments.push(
        full
          ? {
              from: a,
              to: b,
              start: clamp(seg.start, 0, 1) * staticMult * 100,
              end: clamp(seg.end, 0, 1) * staticMult * 100,
              ease: seg.ease,
              exact: true,
            }
          : {
              from: a,
              to: b,
              start: clamp(activeCurve.at(a), 0, 1) * staticMult * 100,
              end: clamp(activeCurve.at(b), 0, 1) * staticMult * 100,
              ease: linearEase,
              exact: false,
            },
      );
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

  return { exact: segments.every((s) => s.exact), segments, at: evalAt };
}

export function segmentsToBeziers(
  segments: ReadonlyArray<PathSeg>,
  shift: Vec = [0, 0],
  precision = 4,
  vertices: "compact" | "preserve" = "compact",
): ReadonlyArray<LottieBezier> {
  const [dx, dy] = shift;
  const pt = ([x, y]: Vec): [number, number] => [
    round(x + dx, precision),
    round(y + dy, precision),
  ];
  const rel = (target: Vec, origin: Vec): [number, number] => [
    round(target[0] - origin[0], precision),
    round(target[1] - origin[1], precision),
  ];

  const out: LottieBezier[] = [];
  let v: Array<[number, number]> = [];
  let iT: Array<[number, number]> = [];
  let oT: Array<[number, number]> = [];
  let cur: Vec = [0, 0];
  let closed = false;

  const pushVertex = (point: Vec, inTan: [number, number] = [0, 0]) => {
    v.push(pt(point));
    iT.push(inTan);
    oT.push([0, 0]);
  };

  const flush = () => {
    if (v.length === 0) return;
    if (vertices === "compact" && closed && v.length > 1) {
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
        pushVertex(seg.to);
        cur = seg.to;
        break;
      case "line":
        if (v.length === 0) pushVertex(cur);
        oT[oT.length - 1] = [0, 0];
        pushVertex(seg.to);
        cur = seg.to;
        break;
      case "cubic":
        if (v.length === 0) pushVertex(cur);
        oT[oT.length - 1] = rel(seg.c1, cur);
        pushVertex(seg.to, rel(seg.c2, seg.to));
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

export function rectToBezier(
  w: number,
  h: number,
  radius: number,
  shift: Vec = [0, 0],
  precision = 4,
): LottieBezier {
  const hw = Math.max(0, w) / 2;
  const hh = Math.max(0, h) / 2;
  const r = Math.min(Math.max(0, radius), hw, hh);
  const [dx, dy] = shift;
  const p = (x: number, y: number): [number, number] => [
    round(x + dx, precision),
    round(y + dy, precision),
  ];
  const d = (x: number, y: number): [number, number] => [
    round(x, precision),
    round(y, precision),
  ];

  if (r <= 1e-6) {
    return {
      c: true,
      v: [p(-hw, -hh), p(hw, -hh), p(hw, hh), p(-hw, hh)],
      i: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
      o: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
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
    i: [d(-k, 0), [0, 0], d(0, -k), [0, 0], d(k, 0), [0, 0], d(0, k), [0, 0]],
    o: [[0, 0], d(k, 0), [0, 0], d(0, k), [0, 0], d(-k, 0), [0, 0], d(0, -k)],
  };
}

export function ellipseToBezier(
  w: number,
  h: number,
  shift: Vec = [0, 0],
  precision = 4,
): LottieBezier {
  const rx = Math.max(0, w) / 2;
  const ry = Math.max(0, h) / 2;
  const kx = rx * kappa;
  const ky = ry * kappa;
  const [dx, dy] = shift;
  const p = (x: number, y: number): [number, number] => [
    round(x + dx, precision),
    round(y + dy, precision),
  ];
  const d = (x: number, y: number): [number, number] => [
    round(x, precision),
    round(y, precision),
  ];
  return {
    c: true,
    v: [p(rx, 0), p(0, ry), p(-rx, 0), p(0, -ry)],
    i: [d(0, -ky), d(kx, 0), d(0, ky), d(-kx, 0)],
    o: [d(0, ky), d(-kx, 0), d(0, -ky), d(kx, 0)],
  };
}

export function encodeGradientStops(
  paint: Paint,
  offsets: ReadonlyArray<number>,
  includeAlpha: boolean,
  precision: number,
): ReadonlyArray<number> {
  const out: number[] = [];
  const colors = offsets.map((offset) => samplePaintColor(paint, offset));
  for (let i = 0; i < offsets.length; i++) {
    const c = colors[i]!;
    out.push(
      round(clamp(offsets[i]!, 0, 1), precision),
      round(clamp(c[0], 0, 1), precision),
      round(clamp(c[1], 0, 1), precision),
      round(clamp(c[2], 0, 1), precision),
    );
  }
  if (includeAlpha) {
    for (let i = 0; i < offsets.length; i++) {
      out.push(
        round(clamp(offsets[i]!, 0, 1), precision),
        round(clamp(colors[i]![3], 0, 1), precision),
      );
    }
  }
  return out;
}
