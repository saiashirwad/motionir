import { own } from "./evaluate.ts";
import {
  add,
  cosRange,
  cosSin,
  fresh,
  hull as span,
  isConstant,
  lit,
  max,
  min,
  mul,
  neg,
  range,
  scale,
  type Cell,
  type Lin,
} from "./lin.ts";
import { pathBounds } from "./space.ts";
import { clipsOf, isContainer, parentsOf } from "./tree.ts";
import type { View } from "./view.ts";

type Affine = readonly [a: Lin, b: Lin, c: Lin, d: Lin, e: Lin, f: Lin];

export interface Edges {
  readonly left: Lin;
  readonly top: Lin;
  readonly right: Lin;
  readonly bottom: Lin;
}

export interface Signals {
  readonly cell: Cell;
  world(layer: string): Affine;
  opacity(layer: string): Lin;
  shown(layer: string): boolean | undefined;
  edges(layer: string): Edges | undefined;
}

const empty: Edges = {
  left: lit(Infinity),
  top: lit(Infinity),
  right: lit(-Infinity),
  bottom: lit(-Infinity),
};

const ids = new WeakMap<View, number>();
let counter = 0;

export function signalsOf(view: View, cell: Cell): Signals {
  const { ir } = view;
  const tag = ids.get(view) ?? ++counter;
  ids.set(view, tag);
  const parents = parentsOf(ir);
  const worlds = new Map<string, Affine>();
  const alphas = new Map<string, Lin>();
  const visible = new Map<string, boolean | undefined>();
  const boxes = new Map<string, Edges | undefined>();
  const apertures = new Map<string, Edges | undefined>();
  const solo = new Map<string, boolean | undefined>();
  const memo = <V>(store: Map<string, V>, id: string, make: () => V): V => {
    if (store.has(id)) return store.get(id) as V;
    const made = make();
    store.set(id, made);
    return made;
  };
  const layerOf = (id: string) => {
    const layer = own(ir.layers, id);
    if (layer === undefined) throw new Error(`unknown layer ${id}`);
    return layer;
  };
  const scalar = (id: string, property: "rotate" | "opacity"): Lin =>
    view.over(id, property, cell);
  const pair = (
    id: string,
    property: "offset" | "scale" | "size",
  ): readonly [Lin, Lin] => {
    const [x, y] = view.over(id, property, cell);
    return [x, y];
  };
  const pose = (id: string) => {
    const [ox, oy] = pair(id, "offset");
    const [sx, sy] = pair(id, "scale");
    const rotate = scalar(id, "rotate");
    return { ox, oy, sx, sy, rotate };
  };
  const localOf = (id: string): Affine => {
    const { ox, oy, sx, sy, rotate } = pose(id);
    const [cos, sin] = cosSin(cell, rotate);
    return [
      mul(cell, cos, sx),
      mul(cell, sin, sx),
      neg(mul(cell, sin, sy)),
      mul(cell, cos, sy),
      ox,
      oy,
    ];
  };
  const compose = (m: Affine, n: Affine): Affine => [
    add(mul(cell, m[0], n[0]), mul(cell, m[2], n[1])),
    add(mul(cell, m[1], n[0]), mul(cell, m[3], n[1])),
    add(mul(cell, m[0], n[2]), mul(cell, m[2], n[3])),
    add(mul(cell, m[1], n[2]), mul(cell, m[3], n[3])),
    add(add(mul(cell, m[0], n[4]), mul(cell, m[2], n[5])), m[4]),
    add(add(mul(cell, m[1], n[4]), mul(cell, m[3], n[5])), m[5]),
  ];
  const world = (id: string): Affine =>
    memo(worlds, id, () => {
      layerOf(id);
      const parent = parents.get(id);
      const made =
        parent === undefined
          ? localOf(id)
          : compose(world(parent), localOf(id));
      return made.map((x, i) =>
        x.r === 0 ? x : fresh(cell, x, `time:world:${tag}:${id}:${i}`),
      ) as unknown as Affine;
    });
  const opacity = (id: string): Lin =>
    memo(alphas, id, () => {
      layerOf(id);
      const parent = parents.get(id);
      const local = scalar(id, "opacity");
      if (parent === undefined) return local;
      const prod = mul(cell, local, opacity(parent));
      return prod.r === 0
        ? prod
        : fresh(cell, prod, `time:opacity:${tag}:${id}`);
    });
  const strictPositive = (x: Lin): boolean => {
    const [lo] = range(cell, x);
    if (lo > 0) return true;
    return (
      cell.to > cell.from &&
      x.e.length === 0 &&
      x.r === 0 &&
      x.k !== 0 &&
      x.c - Math.abs(x.k) * cell.half >= 0
    );
  };
  const shown = (id: string): boolean | undefined =>
    memo(visible, id, () => {
      layerOf(id);
      const flags = view.over(id, "visible", cell);
      if (!flags.includes(true)) return false;
      const flag = flags.includes(false) ? undefined : true;
      const op = opacity(id);
      const [, hi] = range(cell, op);
      const positive = strictPositive(op) ? true : hi <= 0 ? false : undefined;
      if (positive === false) return false;
      const parent = parents.get(id);
      const above = parent === undefined ? true : shown(parent);
      if (above === false) return false;
      return positive === true && above === true && flag === true
        ? true
        : undefined;
    });
  const alone = (id: string): boolean | undefined =>
    memo(solo, id, () => {
      const flags = view.over(id, "visible", cell);
      if (!flags.includes(true)) return false;
      const op = scalar(id, "opacity");
      const [, hi] = range(cell, op);
      if (hi <= 0) return false;
      return strictPositive(op) && !flags.includes(false) ? true : undefined;
    });
  const boxCorners = (
    box:
      | {
          readonly min: readonly [number, number];
          readonly max: readonly [number, number];
        }
      | undefined,
  ): ReadonlyArray<readonly [Lin, Lin]> => {
    if (box === undefined) return [];
    const [[x0, y0], [x1, y1]] = [box.min, box.max];
    return [
      [lit(x0), lit(y0)],
      [lit(x1), lit(y0)],
      [lit(x1), lit(y1)],
      [lit(x0), lit(y1)],
    ];
  };
  const sizeCorners = (id: string): ReadonlyArray<readonly [Lin, Lin]> => {
    const [w, h] = pair(id, "size");
    const [hw, hh] = [scale(w, 0.5), scale(h, 0.5)];
    return [
      [neg(hw), neg(hh)],
      [hw, neg(hh)],
      [hw, hh],
      [neg(hw), hh],
    ];
  };
  const corners = (id: string): ReadonlyArray<readonly [Lin, Lin]> => {
    const layer = layerOf(id);
    if (layer.kind === "path") return boxCorners(pathBounds(layer.segments));
    if (layer.kind !== "text") return sizeCorners(id);
    const [left, top, right, bottom] = view.textBox(id, cell);
    return [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ];
  };
  const arc = (
    id: string,
    points: ReadonlyArray<readonly [Lin, Lin]>,
  ):
    | ReadonlyArray<
        readonly [readonly [number, number], readonly [number, number]]
      >
    | undefined => {
    const { ox, oy, sx, sy, rotate } = pose(id);
    if (
      isConstant(rotate) ||
      !isConstant(ox) ||
      !isConstant(oy) ||
      !isConstant(sx) ||
      !isConstant(sy)
    )
      return undefined;
    for (const [px, py] of points)
      if (!isConstant(px) || !isConstant(py)) return undefined;
    const parent = parents.get(id);
    const outer = parent === undefined ? undefined : world(parent);
    if (outer !== undefined && !outer.every(isConstant)) return undefined;
    const a = outer ? outer[0].c : 1;
    const b = outer ? outer[1].c : 0;
    const c = outer ? outer[2].c : 0;
    const d = outer ? outer[3].c : 1;
    const e = outer ? outer[4].c : 0;
    const f = outer ? outer[5].c : 0;
    const [l, h] = range(cell, scale(rotate, Math.PI / 180));
    const spanArc = (
      p0: number,
      p1: number,
      p2: number,
    ): readonly [number, number] => {
      const radius = Math.hypot(p1, p2);
      const phase = Math.atan2(p2, p1);
      const [lo, hi] = cosRange(l - phase, h - phase);
      return [p0 + radius * lo, p0 + radius * hi];
    };
    return points.map(([px, py]) => {
      const [X, Y, S, T] = [sx.c * px.c, sy.c * py.c, ox.c, oy.c];
      return [
        spanArc(e + a * S + c * T, a * X + c * Y, c * X - a * Y),
        spanArc(f + b * S + d * T, b * X + d * Y, d * X - b * Y),
      ] as const;
    });
  };
  const transformedEdges = (
    id: string,
    points: ReadonlyArray<readonly [Lin, Lin]>,
  ): Edges => {
    if (points.length === 0) return empty;
    const m = world(id);
    const exact = arc(id, points);
    const xs = points.map(([x, y], i) =>
      clampLin(
        add(add(mul(cell, m[0], x), mul(cell, m[2], y)), m[4]),
        exact?.[i]?.[0],
      ),
    );
    const ys = points.map(([x, y], i) =>
      clampLin(
        add(add(mul(cell, m[1], x), mul(cell, m[3], y)), m[5]),
        exact?.[i]?.[1],
      ),
    );
    const fold = (values: ReadonlyArray<Lin>, pick: typeof min) =>
      values.slice(1).reduce((acc, v) => pick(cell, acc, v), values[0]!);
    return {
      left: fold(xs, min),
      top: fold(ys, min),
      right: fold(xs, max),
      bottom: fold(ys, max),
    };
  };
  const apertureEdges = (id: string): Edges =>
    memo(apertures, id, () => {
      const layer = layerOf(id);
      if (layer.kind !== "clip") return empty;
      const points =
        layer.shape.kind === "path"
          ? boxCorners(pathBounds(layer.shape.segments))
          : sizeCorners(id);
      return transformedEdges(id, points);
    })!;
  const intersectEdges = (a: Edges, b: Edges): Edges | undefined => {
    if (a === empty || b === empty) return empty;
    const [alLo, alHi] = range(cell, a.left);
    const [arLo, arHi] = range(cell, a.right);
    const [atLo, atHi] = range(cell, a.top);
    const [abLo, abHi] = range(cell, a.bottom);
    const [blLo, blHi] = range(cell, b.left);
    const [brLo, brHi] = range(cell, b.right);
    const [btLo, btHi] = range(cell, b.top);
    const [bbLo, bbHi] = range(cell, b.bottom);
    const eps = 1e-12;
    if (
      alLo > brHi + eps ||
      blLo > arHi + eps ||
      atLo > bbHi + eps ||
      btLo > abHi + eps
    )
      return empty;
    if (
      alHi < brLo - eps &&
      blHi < arLo - eps &&
      atHi < bbLo - eps &&
      btHi < abLo - eps
    ) {
      return {
        left: max(cell, a.left, b.left),
        top: max(cell, a.top, b.top),
        right: min(cell, a.right, b.right),
        bottom: min(cell, a.bottom, b.bottom),
      };
    }
    return undefined;
  };
  const childrenUnion = (
    children: ReadonlyArray<string>,
  ): Edges | undefined => {
    const join = (a: Edges, b: Edges): Edges => ({
      left: min(cell, a.left, b.left),
      top: min(cell, a.top, b.top),
      right: max(cell, a.right, b.right),
      bottom: max(cell, a.bottom, b.bottom),
    });
    let out: Edges | undefined;
    const maybe: Edges[] = [];
    for (const child of children) {
      const flag = alone(child);
      if (flag === false) continue;
      const box = edges(child);
      if (box === undefined) return undefined;
      if (box === empty) continue;
      if (flag === undefined) maybe.push(box);
      else out = out === undefined ? box : join(out, box);
    }
    if (maybe.length === 0) return out ?? empty;
    if (out === undefined) return undefined;
    for (const box of maybe) {
      const grown = join(out, box);
      out = {
        left: span(cell, out.left, grown.left),
        top: span(cell, out.top, grown.top),
        right: span(cell, out.right, grown.right),
        bottom: span(cell, out.bottom, grown.bottom),
      };
    }
    return out;
  };
  const edges = (id: string): Edges | undefined =>
    memo(boxes, id, () => {
      const layer = layerOf(id);
      if (isContainer(layer)) return childrenUnion(layer.children);
      let current: Edges | undefined = transformedEdges(id, corners(id));
      if (current === empty) return empty;
      for (const ancestor of clipsOf(ir, id)) {
        current = intersectEdges(current, apertureEdges(ancestor));
        if (current === undefined || current === empty) return current;
      }
      return current;
    });
  return { cell, world, opacity, shown, edges };
}

function clampLin(x: Lin, bounds: readonly [number, number] | undefined): Lin {
  if (bounds === undefined) return x;
  return { ...x, lo: Math.max(x.lo, bounds[0]), hi: Math.min(x.hi, bounds[1]) };
}
