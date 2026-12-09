import type { PathSeg, Vec } from "./ir.ts";

const kappa = (4 * (Math.SQRT2 - 1)) / 3;

const glT = [
  -0.9894009349916499, -0.9445750230732326, -0.8656312023878318,
  -0.755404408355003, -0.6178762444026438, -0.4580167776572274,
  -0.2816035507792589, -0.0950125098376374, 0.0950125098376374,
  0.2816035507792589, 0.4580167776572274, 0.6178762444026438, 0.755404408355003,
  0.8656312023878318, 0.9445750230732326, 0.9894009349916499,
] as const;

const glW = [
  0.0271524594117541, 0.0622535239386479, 0.0951585116824928,
  0.1246289712555339, 0.1495959888165767, 0.1691565193950025,
  0.1826034150449236, 0.1894506104550685, 0.1894506104550685,
  0.1826034150449236, 0.1691565193950025, 0.1495959888165767,
  0.1246289712555339, 0.0951585116824928, 0.0622535239386479,
  0.0271524594117541,
] as const;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const lerpVec = (a: Vec, b: Vec, t: number): Vec => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
];

function cubicSpeed(p0: Vec, c1: Vec, c2: Vec, p3: Vec, t: number): number {
  const u = 1 - t;
  const dx =
    3 * u * u * (c1[0] - p0[0]) +
    6 * u * t * (c2[0] - c1[0]) +
    3 * t * t * (p3[0] - c2[0]);
  const dy =
    3 * u * u * (c1[1] - p0[1]) +
    6 * u * t * (c2[1] - c1[1]) +
    3 * t * t * (p3[1] - c2[1]);
  return Math.hypot(dx, dy);
}

function cubicLength(p0: Vec, c1: Vec, c2: Vec, p3: Vec, t1 = 1): number {
  if (t1 <= 0) return 0;
  const half = t1 / 2;
  let sum = 0;
  for (let i = 0; i < glT.length; i++) {
    sum += glW[i]! * cubicSpeed(p0, c1, c2, p3, half * (glT[i]! + 1));
  }
  return half * sum;
}

function cubicTAtLength(
  p0: Vec,
  c1: Vec,
  c2: Vec,
  p3: Vec,
  target: number,
  total: number,
): number {
  if (target <= 0) return 0;
  if (target >= total) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (cubicLength(p0, c1, c2, p3, mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function splitCubicAt(
  p0: Vec,
  c1: Vec,
  c2: Vec,
  p3: Vec,
  t: number,
): readonly [readonly [Vec, Vec, Vec, Vec], readonly [Vec, Vec, Vec, Vec]] {
  const q0 = lerpVec(p0, c1, t);
  const q1 = lerpVec(c1, c2, t);
  const q2 = lerpVec(c2, p3, t);
  const r0 = lerpVec(q0, q1, t);
  const r1 = lerpVec(q1, q2, t);
  const s = lerpVec(r0, r1, t);
  return [
    [p0, q0, r0, s],
    [s, r1, q2, p3],
  ];
}

function sliceCubic(
  p0: Vec,
  c1: Vec,
  c2: Vec,
  p3: Vec,
  u0: number,
  u1: number,
): readonly [Vec, Vec, Vec, Vec] {
  const [, right] = splitCubicAt(p0, c1, c2, p3, u0);
  if (u1 >= 1 - 1e-12) return right;
  const rel = u0 >= 1 - 1e-12 ? 0 : (u1 - u0) / (1 - u0);
  const [mid] = splitCubicAt(right[0], right[1], right[2], right[3], rel);
  return mid;
}

export function rectSegments(
  w: number,
  h: number,
  radius: number,
): ReadonlyArray<PathSeg> {
  const hw = Math.max(0, w) / 2;
  const hh = Math.max(0, h) / 2;
  if (hw <= 0 || hh <= 0) return [];
  const r = Math.min(Math.max(0, radius), hw, hh);
  if (r <= 1e-6) {
    return [
      { kind: "move", to: [-hw, -hh] },
      { kind: "line", to: [hw, -hh] },
      { kind: "line", to: [hw, hh] },
      { kind: "line", to: [-hw, hh] },
      { kind: "close" },
    ];
  }
  const k = r * kappa;
  const segs: PathSeg[] = [{ kind: "move", to: [-hw + r, -hh] }];
  if (hw - r > -hw + r + 1e-9) segs.push({ kind: "line", to: [hw - r, -hh] });
  segs.push({
    kind: "cubic",
    c1: [hw - r + k, -hh],
    c2: [hw, -hh + r - k],
    to: [hw, -hh + r],
  });
  if (hh - r > -hh + r + 1e-9) segs.push({ kind: "line", to: [hw, hh - r] });
  segs.push({
    kind: "cubic",
    c1: [hw, hh - r + k],
    c2: [hw - r + k, hh],
    to: [hw - r, hh],
  });
  if (hw - r > -hw + r + 1e-9) segs.push({ kind: "line", to: [-hw + r, hh] });
  segs.push({
    kind: "cubic",
    c1: [-hw + r - k, hh],
    c2: [-hw, hh - r + k],
    to: [-hw, hh - r],
  });
  if (hh - r > -hh + r + 1e-9) segs.push({ kind: "line", to: [-hw, -hh + r] });
  segs.push({
    kind: "cubic",
    c1: [-hw, -hh + r - k],
    c2: [-hw + r - k, -hh],
    to: [-hw + r, -hh],
  });
  segs.push({ kind: "close" });
  return segs;
}

export function ellipseSegments(w: number, h: number): ReadonlyArray<PathSeg> {
  const rx = Math.max(0, w) / 2;
  const ry = Math.max(0, h) / 2;
  if (rx <= 0 || ry <= 0) return [];
  const kx = rx * kappa;
  const ky = ry * kappa;
  return [
    { kind: "move", to: [rx, 0] },
    { kind: "cubic", c1: [rx, ky], c2: [kx, ry], to: [0, ry] },
    { kind: "cubic", c1: [-kx, ry], c2: [-rx, ky], to: [-rx, 0] },
    { kind: "cubic", c1: [-rx, -ky], c2: [-kx, -ry], to: [0, -ry] },
    { kind: "cubic", c1: [kx, -ry], c2: [rx, -ky], to: [rx, 0] },
    { kind: "close" },
  ];
}

type Primitive =
  | {
      readonly kind: "line";
      readonly p0: Vec;
      readonly p1: Vec;
      readonly len: number;
    }
  | {
      readonly kind: "cubic";
      readonly p0: Vec;
      readonly c1: Vec;
      readonly c2: Vec;
      readonly p3: Vec;
      readonly len: number;
    };

export function trimSegments(
  segments: ReadonlyArray<PathSeg>,
  start: number,
  end: number,
): ReadonlyArray<PathSeg> {
  const s = Math.min(1, Math.max(0, start));
  const e = Math.min(1, Math.max(0, end));
  if (e <= s + 1e-9) return [];
  if (s <= 1e-9 && e >= 1 - 1e-9) return segments;

  const prims: Primitive[] = [];
  let cur: Vec = [0, 0];
  let subStart: Vec = [0, 0];
  for (const seg of segments) {
    switch (seg.kind) {
      case "move":
        cur = seg.to;
        subStart = seg.to;
        break;
      case "line": {
        const len = Math.hypot(seg.to[0] - cur[0], seg.to[1] - cur[1]);
        if (len > 1e-9) prims.push({ kind: "line", p0: cur, p1: seg.to, len });
        cur = seg.to;
        break;
      }
      case "cubic": {
        const len = cubicLength(cur, seg.c1, seg.c2, seg.to);
        if (len > 1e-9)
          prims.push({
            kind: "cubic",
            p0: cur,
            c1: seg.c1,
            c2: seg.c2,
            p3: seg.to,
            len,
          });
        cur = seg.to;
        break;
      }
      case "close": {
        const len = Math.hypot(subStart[0] - cur[0], subStart[1] - cur[1]);
        if (len > 1e-9)
          prims.push({ kind: "line", p0: cur, p1: subStart, len });
        cur = subStart;
        break;
      }
    }
  }

  let total = 0;
  for (const prim of prims) total += prim.len;
  if (total <= 1e-9) return [];

  const d0 = s * total;
  const d1 = e * total;
  const out: PathSeg[] = [];
  let pen: Vec | undefined;
  let acc = 0;

  const ensureAt = (p: Vec) => {
    if (pen === undefined || Math.hypot(p[0] - pen[0], p[1] - pen[1]) > 1e-5) {
      out.push({ kind: "move", to: p });
    }
  };

  for (const prim of prims) {
    const next = acc + prim.len;
    if (next > d0 + 1e-9 && acc < d1 - 1e-9) {
      const a = Math.max(0, d0 - acc);
      const b = Math.min(prim.len, d1 - acc);
      if (b > a + 1e-9) {
        if (prim.kind === "line") {
          const u0 = a / prim.len;
          const u1 = b / prim.len;
          const p0 = u0 <= 1e-12 ? prim.p0 : lerpVec(prim.p0, prim.p1, u0);
          const p1 = u1 >= 1 - 1e-12 ? prim.p1 : lerpVec(prim.p0, prim.p1, u1);
          ensureAt(p0);
          out.push({ kind: "line", to: p1 });
          pen = p1;
        } else {
          const u0 =
            a <= 1e-12
              ? 0
              : cubicTAtLength(prim.p0, prim.c1, prim.c2, prim.p3, a, prim.len);
          const u1 =
            b >= prim.len - 1e-12
              ? 1
              : cubicTAtLength(prim.p0, prim.c1, prim.c2, prim.p3, b, prim.len);
          const [sp0, sc1, sc2, sp3] = sliceCubic(
            prim.p0,
            prim.c1,
            prim.c2,
            prim.p3,
            u0,
            u1,
          );
          ensureAt(sp0);
          out.push({ kind: "cubic", c1: sc1, c2: sc2, to: sp3 });
          pen = sp3;
        }
      }
    }
    acc = next;
  }

  return out;
}
