import type { PathSeg, Vec } from "./ir.ts";
import type { Box, Matrix } from "./types.ts";

export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2];
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

export function apply(m: Matrix, [x, y]: Vec): Vec {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function local(pose: {
  readonly offset: Vec;
  readonly pivot?: Vec;
  readonly rotate: number;
  readonly scale: Vec;
}): Matrix {
  const radians = (pose.rotate * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const [sx, sy] = pose.scale;
  const [px, py] = pose.pivot ?? [0, 0];
  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;
  return [
    a,
    b,
    c,
    d,
    pose.offset[0] + px - (a * px + c * py),
    pose.offset[1] + py - (b * px + d * py),
  ];
}

export function union(boxes: ReadonlyArray<Box>): Box | undefined {
  if (boxes.length === 0) return undefined;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    if (b.min[0] < minX) minX = b.min[0];
    if (b.min[1] < minY) minY = b.min[1];
    if (b.max[0] > maxX) maxX = b.max[0];
    if (b.max[1] > maxY) maxY = b.max[1];
  }
  return { min: [minX, minY], max: [maxX, maxY] };
}

export function intersect(a: Box, b: Box): Box | undefined {
  const minX = Math.max(a.min[0], b.min[0]);
  const minY = Math.max(a.min[1], b.min[1]);
  const maxX = Math.min(a.max[0], b.max[0]);
  const maxY = Math.min(a.max[1], b.max[1]);
  return minX <= maxX && minY <= maxY
    ? { min: [minX, minY], max: [maxX, maxY] }
    : undefined;
}

export function transform(m: Matrix, box: Box): Box {
  const [x0, y0] = box.min;
  const [x1, y1] = box.max;
  const ax = m[0] * x0;
  const bx = m[0] * x1;
  const cx = m[2] * y0;
  const dx = m[2] * y1;
  const ay = m[1] * x0;
  const by = m[1] * x1;
  const cy = m[3] * y0;
  const dy = m[3] * y1;
  return {
    min: [
      Math.min(ax, bx) + Math.min(cx, dx) + m[4],
      Math.min(ay, by) + Math.min(cy, dy) + m[5],
    ],
    max: [
      Math.max(ax, bx) + Math.max(cx, dx) + m[4],
      Math.max(ay, by) + Math.max(cy, dy) + m[5],
    ],
  };
}

function cubicExtrema1D(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
): readonly [number, number] {
  const evalAt = (t: number) => {
    const u = 1 - t;
    return (
      u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
    );
  };
  let lo = Math.min(p0, p3);
  let hi = Math.max(p0, p3);
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const check = (t: number) => {
    if (t > 0 && t < 1) {
      const v = evalAt(t);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  };
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) check(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const root = Math.sqrt(disc);
      check((-b + root) / (2 * a));
      check((-b - root) / (2 * a));
    }
  }
  return [lo, hi];
}

export function pathBounds(segments: ReadonlyArray<PathSeg>): Box | undefined {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let has = false;
  let cur: Vec = [0, 0];
  let start: Vec = [0, 0];
  const include = (x0: number, y0: number, x1 = x0, y1 = y0) => {
    has = true;
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (x1 > maxX) maxX = x1;
    if (y1 > maxY) maxY = y1;
  };
  for (const seg of segments) {
    switch (seg.kind) {
      case "move":
        cur = seg.to;
        start = seg.to;
        include(cur[0], cur[1]);
        break;
      case "line":
        include(cur[0], cur[1]);
        include(seg.to[0], seg.to[1]);
        cur = seg.to;
        break;
      case "cubic": {
        const [x0, x1] = cubicExtrema1D(
          cur[0],
          seg.c1[0],
          seg.c2[0],
          seg.to[0],
        );
        const [y0, y1] = cubicExtrema1D(
          cur[1],
          seg.c1[1],
          seg.c2[1],
          seg.to[1],
        );
        include(x0, y0, x1, y1);
        cur = seg.to;
        break;
      }
      case "close":
        cur = start;
        break;
    }
  }
  return has ? { min: [minX, minY], max: [maxX, maxY] } : undefined;
}

export const centered = ([w, h]: Vec): Box => ({
  min: [-w / 2, -h / 2],
  max: [w / 2, h / 2],
});

export const intersects = (a: Box, b: Box): boolean =>
  a.min[0] < b.max[0] &&
  b.min[0] < a.max[0] &&
  a.min[1] < b.max[1] &&
  b.min[1] < a.max[1];

export const contains = (outer: Box, inner: Box, tolerance = 0): boolean =>
  inner.min[0] >= outer.min[0] - tolerance &&
  inner.min[1] >= outer.min[1] - tolerance &&
  inner.max[0] <= outer.max[0] + tolerance &&
  inner.max[1] <= outer.max[1] + tolerance;

export const covers = (box: Box, [x, y]: Vec): boolean =>
  x >= box.min[0] && x <= box.max[0] && y >= box.min[1] && y <= box.max[1];

export function coversRoundedRect(
  [w, h]: Vec,
  radius: number,
  [x, y]: Vec,
): boolean {
  const hw = w / 2;
  const hh = h / 2;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax > hw || ay > hh) return false;
  const r = Math.min(Math.max(0, radius), hw, hh);
  if (r <= 0) return true;
  const dx = ax - (hw - r);
  const dy = ay - (hh - r);
  return dx <= 0 || dy <= 0 || dx * dx + dy * dy <= r * r;
}

export function coversEllipse([w, h]: Vec, [x, y]: Vec): boolean {
  const rx = w / 2;
  const ry = h / 2;
  if (rx <= 0 || ry <= 0) return false;
  return (x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1;
}
