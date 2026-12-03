import type { Vec } from "./ir.ts";
import type { Box, Matrix } from "./types.ts";

export type { Box, Matrix };

export const identity: Matrix = [1, 0, 0, 1, 0, 0];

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
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

export function apply(m: Matrix, [x, y]: Vec): Vec {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function local(pose: { readonly offset: Vec; readonly rotate: number; readonly scale: Vec }): Matrix {
  const radians = (pose.rotate * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const [sx, sy] = pose.scale;
  return [cos * sx, sin * sx, -sin * sy, cos * sy, pose.offset[0], pose.offset[1]];
}

export function union(boxes: ReadonlyArray<Box>): Box | undefined {
  if (boxes.length === 0) return undefined;
  return {
    min: [Math.min(...boxes.map((b) => b.min[0])), Math.min(...boxes.map((b) => b.min[1]))],
    max: [Math.max(...boxes.map((b) => b.max[0])), Math.max(...boxes.map((b) => b.max[1]))],
  };
}

export function transform(m: Matrix, box: Box): Box {
  const corners: ReadonlyArray<Vec> = [box.min, [box.max[0], box.min[1]], box.max, [box.min[0], box.max[1]]];
  return union(corners.map((corner) => apply(m, corner)).map((point) => ({ min: point, max: point })))!;
}

export const hull = (points: ReadonlyArray<Vec>): Box | undefined => union(points.map((point) => ({ min: point, max: point })));

export const centered = ([w, h]: Vec): Box => ({ min: [-w / 2, -h / 2], max: [w / 2, h / 2] });

export const intersects = (a: Box, b: Box): boolean => a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[1] < b.max[1] && b.min[1] < a.max[1];

export const contains = (outer: Box, inner: Box, tolerance = 0): boolean =>
  inner.min[0] >= outer.min[0] - tolerance &&
  inner.min[1] >= outer.min[1] - tolerance &&
  inner.max[0] <= outer.max[0] + tolerance &&
  inner.max[1] <= outer.max[1] + tolerance;

export const covers = (box: Box, [x, y]: Vec): boolean => x >= box.min[0] && x <= box.max[0] && y >= box.min[1] && y <= box.max[1];
