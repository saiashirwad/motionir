import { own } from "./evaluate.ts";
import type { Box, PathSeg, Vec } from "./ir.ts";
import { worldBoundsOf, worldMatrixOf, type BuildState } from "./layout.ts";
import { invert, transform } from "./space.ts";
import {
  SceneError,
  type ConnectArrow,
  type ConnectRoute,
  type ConnectSide,
  type LayerRef,
  type Side,
} from "./types.ts";

export interface ConnectGeometry {
  readonly lineSegments: ReadonlyArray<PathSeg>;
  readonly arrowStartSegments?: ReadonlyArray<PathSeg>;
  readonly arrowEndSegments?: ReadonlyArray<PathSeg>;
  readonly midpoint: Vec;
}

const sideNormal: Record<Side, Vec> = {
  left: [-1, 0],
  right: [1, 0],
  top: [0, -1],
  bottom: [0, 1],
};

function portOf(box: Box, side: Side): Vec {
  const cx = (box.min[0] + box.max[0]) / 2;
  const cy = (box.min[1] + box.max[1]) / 2;
  switch (side) {
    case "left":
      return [box.min[0], cy];
    case "right":
      return [box.max[0], cy];
    case "top":
      return [cx, box.min[1]];
    case "bottom":
      return [cx, box.max[1]];
  }
}

function normalize(v: Vec, fallback: Vec): Vec {
  const len = Math.hypot(v[0], v[1]);
  return len > 1e-9 ? [v[0] / len, v[1] / len] : fallback;
}

function resolveEndpointBox(
  state: BuildState,
  endpoint: LayerRef | Vec,
  containerInv: readonly [number, number, number, number, number, number],
  path: string,
): Box {
  if (Array.isArray(endpoint)) {
    const [x, y] = endpoint;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new SceneError([
        { path, message: "connect endpoint must be two finite numbers" },
      ]);
    }
    return transform(containerInv, { min: [x, y], max: [x, y] });
  }
  const ref = endpoint as LayerRef;
  if (own(state.layers, ref.id) === undefined) {
    throw new SceneError([{ path, message: `unknown layer ${ref.id}` }]);
  }
  return transform(containerInv, worldBoundsOf(state, ref.id));
}

function autoSides(a: Box, b: Box): readonly [Side, Side] {
  const dx = (b.min[0] + b.max[0]) / 2 - (a.min[0] + a.max[0]) / 2;
  const dy = (b.min[1] + b.max[1]) / 2 - (a.min[1] + a.max[1]) / 2;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? ["right", "left"] : ["left", "right"];
  }
  return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];
}

function dedupePoints(points: ReadonlyArray<Vec>): Vec[] {
  const out: Vec[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (
      prev === undefined ||
      Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-6
    ) {
      out.push(p);
    }
  }
  return out;
}

function polylineMidpoint(points: ReadonlyArray<Vec>): Vec {
  if (points.length === 0) return [0, 0];
  if (points.length === 1) return points[0]!;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(
      points[i]![0] - points[i - 1]![0],
      points[i]![1] - points[i - 1]![1],
    );
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + seg >= half && seg > 1e-9) {
      const u = (half - acc) / seg;
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    }
    acc += seg;
  }
  return points[points.length - 1]!;
}

function arrowTriangle(
  tip: Vec,
  dir: Vec,
  size: number,
): ReadonlyArray<PathSeg> {
  const perp: Vec = [-dir[1], dir[0]];
  const bx = tip[0] - dir[0] * size;
  const by = tip[1] - dir[1] * size;
  const halfW = size * 0.5;
  return [
    { kind: "move", to: tip },
    { kind: "line", to: [bx + perp[0] * halfW, by + perp[1] * halfW] },
    { kind: "line", to: [bx - perp[0] * halfW, by - perp[1] * halfW] },
    { kind: "close" },
  ];
}

function pullBack(point: Vec, toward: Vec, amount: number): Vec {
  const dx = toward[0] - point[0];
  const dy = toward[1] - point[1];
  const len = Math.hypot(dx, dy);
  if (len <= 1e-9) return point;
  const pull = Math.min(amount, len * 0.45);
  return [point[0] + (dx / len) * pull, point[1] + (dy / len) * pull];
}

export function resolveConnectGeometry(
  state: BuildState,
  containerId: string,
  from: LayerRef | Vec,
  to: LayerRef | Vec,
  fromSide: ConnectSide,
  toSide: ConnectSide,
  route: ConnectRoute,
  arrow: ConnectArrow,
  arrowSize: number,
  path: string,
): ConnectGeometry {
  if (!Number.isFinite(arrowSize) || arrowSize <= 0) {
    throw new SceneError([
      { path: `${path}.arrowSize`, message: "arrowSize must be positive" },
    ]);
  }
  const inv = invert(worldMatrixOf(state, containerId));
  const boxA = resolveEndpointBox(state, from, inv, `${path}.from`);
  const boxB = resolveEndpointBox(state, to, inv, `${path}.to`);
  const [autoFrom, autoTo] = autoSides(boxA, boxB);
  const sideA = fromSide === "auto" ? autoFrom : fromSide;
  const sideB = toSide === "auto" ? autoTo : toSide;
  const p0 = portOf(boxA, sideA);
  const p1 = portOf(boxB, sideB);
  const hasStartArrow = arrow === "start" || arrow === "both";
  const hasEndArrow = arrow === "end" || arrow === "both";
  const pullback = arrowSize * 0.55;

  if (route === "curved") {
    const n0 = sideNormal[sideA];
    const n1 = sideNormal[sideB];
    const handle = Math.max(24, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * 0.4);
    const c1: Vec = [p0[0] + n0[0] * handle, p0[1] + n0[1] * handle];
    const c2: Vec = [p1[0] + n1[0] * handle, p1[1] + n1[1] * handle];
    const startDir = normalize([c1[0] - p0[0], c1[1] - p0[1]], n0);
    const endDir = normalize([p1[0] - c2[0], p1[1] - c2[1]], [-n1[0], -n1[1]]);
    const lineStart: Vec = hasStartArrow
      ? [p0[0] + startDir[0] * pullback, p0[1] + startDir[1] * pullback]
      : p0;
    const lineEnd: Vec = hasEndArrow
      ? [p1[0] - endDir[0] * pullback, p1[1] - endDir[1] * pullback]
      : p1;
    const midpoint: Vec = [
      0.125 * p0[0] + 0.375 * c1[0] + 0.375 * c2[0] + 0.125 * p1[0],
      0.125 * p0[1] + 0.375 * c1[1] + 0.375 * c2[1] + 0.125 * p1[1],
    ];
    return {
      lineSegments: [
        { kind: "move", to: lineStart },
        { kind: "cubic", c1, c2, to: lineEnd },
      ],
      ...(hasStartArrow
        ? {
            arrowStartSegments: arrowTriangle(
              p0,
              [-startDir[0], -startDir[1]],
              arrowSize,
            ),
          }
        : {}),
      ...(hasEndArrow
        ? { arrowEndSegments: arrowTriangle(p1, endDir, arrowSize) }
        : {}),
      midpoint,
    };
  }

  let rawPoints: Vec[];
  if (route === "straight") {
    rawPoints = [p0, p1];
  } else {
    const horizA = sideA === "left" || sideA === "right";
    const horizB = sideB === "left" || sideB === "right";
    if (horizA && horizB) {
      const midX = (p0[0] + p1[0]) / 2;
      rawPoints = [p0, [midX, p0[1]], [midX, p1[1]], p1];
    } else if (!horizA && !horizB) {
      const midY = (p0[1] + p1[1]) / 2;
      rawPoints = [p0, [p0[0], midY], [p1[0], midY], p1];
    } else if (horizA) {
      rawPoints = [p0, [p1[0], p0[1]], p1];
    } else {
      rawPoints = [p0, [p0[0], p1[1]], p1];
    }
  }

  const pts = dedupePoints(rawPoints);
  if (pts.length < 2) {
    return {
      lineSegments: [{ kind: "move", to: p0 }],
      midpoint: p0,
    };
  }
  const first = pts[0]!;
  const second = pts[1]!;
  const penult = pts[pts.length - 2]!;
  const last = pts[pts.length - 1]!;
  const startDir = normalize(
    [second[0] - first[0], second[1] - first[1]],
    sideNormal[sideA],
  );
  const endDir = normalize(
    [last[0] - penult[0], last[1] - penult[1]],
    [-sideNormal[sideB][0], -sideNormal[sideB][1]],
  );
  const midpoint = polylineMidpoint(pts);

  const linePts = [...pts];
  if (hasStartArrow) linePts[0] = pullBack(first, second, pullback);
  if (hasEndArrow)
    linePts[linePts.length - 1] = pullBack(last, penult, pullback);

  const lineSegments: PathSeg[] = linePts.map((to, i) =>
    i === 0 ? { kind: "move", to } : { kind: "line", to },
  );

  return {
    lineSegments,
    ...(hasStartArrow
      ? {
          arrowStartSegments: arrowTriangle(
            first,
            [-startDir[0], -startDir[1]],
            arrowSize,
          ),
        }
      : {}),
    ...(hasEndArrow
      ? { arrowEndSegments: arrowTriangle(last, endDir, arrowSize) }
      : {}),
    midpoint,
  };
}
