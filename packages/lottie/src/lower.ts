import type { Color, Ease, Paint, PathSeg, Property, Vec } from "motionir";
import type { Curve, Segment } from "motionir/query";
import {
  atomizeCurve,
  clamp,
  mapCurve,
  samplePaintColor,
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
  const { duration, fps, precision } = ctx;
  const clean = (arr: ReadonlyArray<number>): ReadonlyArray<number> =>
    arr.map((v) => round(v, precision));
  const { animated, initial, endValue, atoms } = atomizeCurve(curve, {
    layer,
    property,
    ctx,
    transform: clean,
    same: sameArray,
    trackNote,
  });
  if (!animated) return { animated: false, value: initial };

  const keyframes: LottieKeyframe<ReadonlyArray<number>>[] = [];
  const zeros = Array.from({ length: initial.length }, () => 0);

  let prevEnd: ReadonlyArray<number> | undefined;
  let prevWasHold = false;
  let lastFrame = -Infinity;

  const pushJumpGuard = (
    targetFrame: number,
    nextValue: ReadonlyArray<number>,
  ) => {
    if (
      prevEnd !== undefined &&
      !prevWasHold &&
      !sameArray(prevEnd, nextValue)
    ) {
      const preFrame = round(
        Math.max(lastFrame + 1e-4, targetFrame - 1e-3),
        precision + 1,
      );
      keyframes.push({ t: preFrame, s: prevEnd, h: 1 });
      lastFrame = preFrame;
    }
  };

  for (const atom of atoms) {
    const f0 = round(atom.t0 * fps, precision);
    pushJumpGuard(f0, atom.v0);
    const startFrame =
      f0 <= lastFrame ? round(lastFrame + 1e-4, precision + 1) : f0;
    const isHold = atom.ease.kind === "step" || sameArray(atom.v0, atom.v1);
    if (isHold) {
      if (!(
        prevWasHold &&
        prevEnd !== undefined &&
        sameArray(prevEnd, atom.v0)
      )) {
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
  pushJumpGuard(opFrame, endValue);
  const finalFrame =
    opFrame <= lastFrame ? round(lastFrame + 1e-4, precision + 1) : opFrame;
  keyframes.push({ t: finalFrame, s: endValue });

  if (
    keyframes.length <= 1 ||
    keyframes.every((kf) => sameArray(kf.s, keyframes[0]!.s))
  ) {
    return { animated: false, value: keyframes[0]!.s };
  }
  return { animated: true, keyframes };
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

export const lowerColor = (
  curve: Curve<Color>,
  layer: string,
  property: Property,
  ctx: LowerContext,
  trackNote = true,
): LottieColor =>
  lowerTuple(
    mapCurve(curve, (c): readonly [number, number, number, number] => [
      clamp(c[0], 0, 1),
      clamp(c[1], 0, 1),
      clamp(c[2], 0, 1),
      1,
    ]),
    layer,
    property,
    ctx,
    false,
    trackNote,
  );

function segmentCovering<T>(
  curve: Curve<T>,
  t: number,
): Segment<T> | undefined {
  return curve.segments.find(
    (seg) => seg.from <= t + 1e-12 && t <= seg.to + 1e-12 && seg.to > seg.from,
  );
}

export function combineCurves<A, B, C>(
  a: Curve<A>,
  b: Curve<B>,
  duration: number,
  sameA: (x: A, y: A) => boolean,
  sameB: (x: B, y: B) => boolean,
  combine: (va: A, vb: B) => C,
  exactWith: (
    active: "a" | "b",
    aSeg: Segment<A> | undefined,
    bSeg: Segment<B> | undefined,
    va: A,
    vb: B,
  ) => boolean,
): Curve<C> {
  const evalAt = (t: number): C => combine(a.at(t), b.at(t));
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
  for (const seg of a.segments) rawMarks.push(seg.from, seg.to);
  for (const seg of b.segments) rawMarks.push(seg.from, seg.to);
  const marks = rawMarks
    .filter((t) => t >= 0 && t <= duration)
    .toSorted((x, y) => x - y)
    .filter((t, i, arr) => i === 0 || t - arr[i - 1]! > 1e-9);
  const segments: Segment<C>[] = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const from = marks[i]!;
    const to = marks[i + 1]!;
    const mid = (from + to) / 2;
    const aSeg = segmentCovering(a, mid);
    const bSeg = segmentCovering(b, mid);
    const aFlat =
      aSeg === undefined ||
      (aSeg.exact &&
        (aSeg.ease.kind === "step" || sameA(aSeg.start, aSeg.end)));
    const bFlat =
      bSeg === undefined ||
      (bSeg.exact &&
        (bSeg.ease.kind === "step" || sameB(bSeg.start, bSeg.end)));
    if (aFlat && bFlat) {
      const val = combine(a.at(mid), b.at(mid));
      segments.push({
        from,
        to,
        start: val,
        end: val,
        ease: stepEase,
        exact: true,
      });
    } else if (!aFlat && bFlat && aSeg !== undefined) {
      const vb = b.at(mid);
      const aStart =
        Math.abs(aSeg.from - from) <= 1e-9 ? aSeg.start : a.at(from);
      const aEnd = Math.abs(aSeg.to - to) <= 1e-9 ? aSeg.end : a.at(to);
      const full =
        aSeg.exact &&
        Math.abs(aSeg.from - from) <= 1e-9 &&
        Math.abs(aSeg.to - to) <= 1e-9 &&
        exactWith("a", aSeg, bSeg, aSeg.start, vb);
      segments.push(
        full
          ? {
              from,
              to,
              start: combine(aSeg.start, vb),
              end: combine(aSeg.end, vb),
              ease: aSeg.ease,
              exact: true,
            }
          : {
              from,
              to,
              start: combine(aStart, vb),
              end: combine(aEnd, vb),
              ease: linearEase,
              exact: false,
            },
      );
    } else if (aFlat && !bFlat && bSeg !== undefined) {
      const va = a.at(mid);
      const bStart =
        Math.abs(bSeg.from - from) <= 1e-9 ? bSeg.start : b.at(from);
      const bEnd = Math.abs(bSeg.to - to) <= 1e-9 ? bSeg.end : b.at(to);
      const full =
        bSeg.exact &&
        Math.abs(bSeg.from - from) <= 1e-9 &&
        Math.abs(bSeg.to - to) <= 1e-9 &&
        exactWith("b", aSeg, bSeg, va, bSeg.start);
      segments.push(
        full
          ? {
              from,
              to,
              start: combine(va, bSeg.start),
              end: combine(va, bSeg.end),
              ease: bSeg.ease,
              exact: true,
            }
          : {
              from,
              to,
              start: combine(va, bStart),
              end: combine(va, bEnd),
              ease: linearEase,
              exact: false,
            },
      );
    } else {
      const aStart =
        aSeg !== undefined && Math.abs(aSeg.from - from) <= 1e-9
          ? aSeg.start
          : a.at(from);
      const aEnd =
        aSeg !== undefined && Math.abs(aSeg.to - to) <= 1e-9
          ? aSeg.end
          : a.at(to);
      const bStart =
        bSeg !== undefined && Math.abs(bSeg.from - from) <= 1e-9
          ? bSeg.start
          : b.at(from);
      const bEnd =
        bSeg !== undefined && Math.abs(bSeg.to - to) <= 1e-9
          ? bSeg.end
          : b.at(to);
      segments.push({
        from,
        to,
        start: combine(aStart, bStart),
        end: combine(aEnd, bEnd),
        ease: linearEase,
        exact: false,
      });
    }
  }
  return { exact: segments.every((s) => s.exact), segments, at: evalAt };
}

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
