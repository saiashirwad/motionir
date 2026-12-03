import { poseAt } from "./evaluate.ts";
import type { Animatable, Id, Trace, Vec } from "./model.ts";
import { indexOf } from "./tables.ts";
import type { Checked } from "./validate.ts";

export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export interface Box {
  readonly min: Vec;
  readonly max: Vec;
}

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

export function local(pose: Animatable): Matrix {
  const radians = (pose.rotate * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const [sx, sy] = pose.scale;
  return [cos * sx, sin * sx, -sin * sy, cos * sy, pose.offset[0], pose.offset[1]];
}

export function ancestors(motion: Checked, node: Id): ReadonlyArray<Id> {
  const up = indexOf(motion).parents;
  const chain: Id[] = [];
  for (let id = up.get(node); id !== undefined; id = up.get(id)) chain.push(id);
  return chain;
}

export function worldAt(motion: Checked, node: Id, trace: Trace): Matrix {
  return [node, ...ancestors(motion, node)].reduceRight<Matrix>((world, id) => multiply(world, local(poseAt(motion, id, trace))), identity);
}

export function opacityAt(motion: Checked, node: Id, trace: Trace): number {
  return [node, ...ancestors(motion, node)].reduce((alpha, id) => alpha * poseAt(motion, id, trace).opacity, 1);
}

export function contentBox(motion: Checked, node: Id, trace: Trace): Box | undefined {
  const found = motion.nodes[node];
  if (found === undefined) return undefined;
  switch (found.kind) {
    case "group":
      return union(
        found.children.flatMap((child) => {
          const pose = poseAt(motion, child, trace);
          const box = pose.opacity <= 0 ? undefined : contentBox(motion, child, trace);
          return box === undefined ? [] : [transform(local(pose), box)];
        }),
      );
    case "path":
      return union(found.points.map((point) => ({ min: point, max: point })));
    default: {
      const [w, h] = poseAt(motion, node, trace).size;
      return { min: [-w / 2, -h / 2], max: [w / 2, h / 2] };
    }
  }
}

export function boundsAt(motion: Checked, node: Id, trace: Trace): Box | undefined {
  const box = contentBox(motion, node, trace);
  return box === undefined ? undefined : transform(worldAt(motion, node, trace), box);
}

export function intersects(a: Box, b: Box): boolean {
  return a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[1] < b.max[1] && b.min[1] < a.max[1];
}

export function hitTest(motion: Checked, point: Vec, trace: Trace): Id | undefined {
  const visit = (node: Id, world: Matrix, alpha: number): Id | undefined => {
    const pose = poseAt(motion, node, trace);
    const here = multiply(world, local(pose));
    const opacity = alpha * pose.opacity;
    const found = motion.nodes[node];
    if (found === undefined || opacity <= 0) return undefined;
    if (found.kind === "group") {
      for (const child of found.children.toReversed()) {
        const hit = visit(child, here, opacity);
        if (hit !== undefined) return hit;
      }
      return undefined;
    }
    const box = contentBox(motion, node, trace);
    const [x, y] = apply(invert(here), point);
    return box !== undefined && x >= box.min[0] && x <= box.max[0] && y >= box.min[1] && y <= box.max[1] ? node : undefined;
  };
  return visit(motion.root, identity, 1);
}

function transform(m: Matrix, box: Box): Box {
  const corners: Vec[] = [box.min, [box.max[0], box.min[1]], box.max, [box.min[0], box.max[1]]];
  return union(corners.map((corner) => apply(m, corner)).map((point) => ({ min: point, max: point })))!;
}

function union(boxes: ReadonlyArray<Box>): Box | undefined {
  if (boxes.length === 0) return undefined;
  return {
    min: [Math.min(...boxes.map((b) => b.min[0])), Math.min(...boxes.map((b) => b.min[1]))],
    max: [Math.max(...boxes.map((b) => b.max[0])), Math.max(...boxes.map((b) => b.max[1]))],
  };
}
