import { own } from "./evaluate.ts";
import { parentsOf } from "./frame.ts";
import { add, cosSin, fresh, hull as span, lit, max, min, mul, neg, range, scale, type Cell, type Lin } from "./lin.ts";
import { hull } from "./space.ts";
import type { View } from "./view.ts";

export type Affine = readonly [a: Lin, b: Lin, c: Lin, d: Lin, e: Lin, f: Lin];

export interface Edges {
  readonly left: Lin;
  readonly top: Lin;
  readonly right: Lin;
  readonly bottom: Lin;
}

export interface Signals {
  readonly cell: Cell;
  world(node: string): Affine;
  opacity(node: string): Lin;
  shown(node: string): boolean | undefined;
  edges(node: string): Edges | undefined;
}

const empty: Edges = { left: lit(Infinity), top: lit(Infinity), right: lit(-Infinity), bottom: lit(-Infinity) };

const ids = new WeakMap<View, number>();
let counter = 0;

const fixed = (x: Lin): boolean => x.k === 0 && x.e.length === 0 && x.r === 0;

function cosRange(l: number, h: number): readonly [number, number] {
  if (h - l >= 2 * Math.PI) return [-1, 1];
  const [a, b] = [Math.cos(l), Math.cos(h)];
  const hi = Math.floor(h / (2 * Math.PI)) >= Math.ceil(l / (2 * Math.PI)) ? 1 : Math.max(a, b);
  const lo = Math.floor((h - Math.PI) / (2 * Math.PI)) >= Math.ceil((l - Math.PI) / (2 * Math.PI)) ? -1 : Math.min(a, b);
  return [lo, hi];
}

export function signalsOf(view: View, cell: Cell): Signals {
  const { ir } = view;
  const tag = ids.get(view) ?? ++counter;
  ids.set(view, tag);
  const parents = parentsOf(ir);
  const worlds = new Map<string, Affine>();
  const alphas = new Map<string, Lin>();
  const visible = new Map<string, boolean | undefined>();
  const boxes = new Map<string, Edges | undefined>();
  const solo = new Map<string, boolean | undefined>();
  const memo = <V>(store: Map<string, V>, id: string, make: () => V): V => {
    if (store.has(id)) return store.get(id) as V;
    const made = make();
    store.set(id, made);
    return made;
  };
  const nodeOf = (id: string) => {
    const node = own(ir.nodes, id);
    if (node === undefined) throw new Error(`unknown node ${id}`);
    return node;
  };
  const scalar = (id: string, property: "rotate" | "opacity"): Lin => view.over(id, property, cell);
  const pair = (id: string, property: "offset" | "scale" | "size"): readonly [Lin, Lin] => {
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
    return [mul(cell, cos, sx), mul(cell, sin, sx), neg(mul(cell, sin, sy)), mul(cell, cos, sy), ox, oy];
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
      nodeOf(id);
      const parent = parents.get(id);
      const made = parent === undefined ? localOf(id) : compose(world(parent), localOf(id));
      return made.map((x, i) => fresh(cell, x, `time:world:${tag}:${id}:${i}`)) as unknown as Affine;
    });
  const opacity = (id: string): Lin =>
    memo(alphas, id, () => {
      nodeOf(id);
      const parent = parents.get(id);
      const local = scalar(id, "opacity");
      return parent === undefined ? local : fresh(cell, mul(cell, local, opacity(parent)), `time:opacity:${tag}:${id}`);
    });
  const shown = (id: string): boolean | undefined =>
    memo(visible, id, () => {
      nodeOf(id);
      const flags = view.over(id, "visible", cell);
      if (!flags.includes(true)) return false;
      const flag = flags.includes(false) ? undefined : true;
      const [lo, hi] = range(cell, opacity(id));
      const positive = lo > 0 ? true : hi <= 0 ? false : undefined;
      if (positive === false) return false;
      const parent = parents.get(id);
      const above = parent === undefined ? true : shown(parent);
      if (above === false) return false;
      return positive === true && above === true && flag === true ? true : undefined;
    });
  const alone = (id: string): boolean | undefined =>
    memo(solo, id, () => {
      const flags = view.over(id, "visible", cell);
      if (!flags.includes(true)) return false;
      const [lo, hi] = range(cell, scalar(id, "opacity"));
      if (hi <= 0) return false;
      return lo > 0 && !flags.includes(false) ? true : undefined;
    });
  const corners = (id: string): ReadonlyArray<readonly [Lin, Lin]> => {
    const node = nodeOf(id);
    if (node.kind === "path") {
      const box = hull(node.points);
      if (box === undefined) return [];
      const [[x0, y0], [x1, y1]] = [box.min, box.max];
      return [
        [lit(x0), lit(y0)],
        [lit(x1), lit(y0)],
        [lit(x1), lit(y1)],
        [lit(x0), lit(y1)],
      ];
    }
    const [w, h] = pair(id, "size");
    const [hw, hh] = [scale(w, 0.5), scale(h, 0.5)];
    return [
      [neg(hw), neg(hh)],
      [hw, neg(hh)],
      [hw, hh],
      [neg(hw), hh],
    ];
  };
  const arc = (id: string, points: ReadonlyArray<readonly [Lin, Lin]>): ReadonlyArray<readonly [readonly [number, number], readonly [number, number]]> | undefined => {
    const parent = parents.get(id);
    const outer = parent === undefined ? undefined : world(parent);
    const { ox, oy, sx, sy, rotate } = pose(id);
    if (![ox, oy, sx, sy, ...(outer ?? []), ...points.flat()].every(fixed) || fixed(rotate)) return undefined;
    const [a, b, c, d, e, f] = (outer ?? [lit(1), lit(0), lit(0), lit(1), lit(0), lit(0)]).map((x) => x.c) as unknown as readonly number[];
    const [l, h] = range(cell, scale(rotate, Math.PI / 180));
    const span = (p0: number, p1: number, p2: number): readonly [number, number] => {
      const radius = Math.hypot(p1, p2);
      const phase = Math.atan2(p2, p1);
      const [lo, hi] = cosRange(l - phase, h - phase);
      return [p0 + radius * lo, p0 + radius * hi];
    };
    return points.map(([px, py]) => {
      const [x, y] = [px.c, py.c];
      const [X, Y, S, T] = [sx.c * x, sy.c * y, ox.c, oy.c];
      return [
        span(e! + a! * S + c! * T, a! * X + c! * Y, c! * X - a! * Y),
        span(f! + b! * S + d! * T, b! * X + d! * Y, d! * X - b! * Y),
      ] as const;
    });
  };
  const edges = (id: string): Edges | undefined =>
    memo(boxes, id, () => {
      const node = nodeOf(id);
      if (node.kind === "group") {
        const join = (a: Edges, b: Edges): Edges => ({
          left: min(cell, a.left, b.left),
          top: min(cell, a.top, b.top),
          right: max(cell, a.right, b.right),
          bottom: max(cell, a.bottom, b.bottom),
        });
        let out: Edges | undefined;
        const maybe: Edges[] = [];
        for (const child of node.children) {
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
          out = { left: span(cell, out.left, grown.left), top: span(cell, out.top, grown.top), right: span(cell, out.right, grown.right), bottom: span(cell, out.bottom, grown.bottom) };
        }
        return out;
      }
      const points = corners(id);
      if (points.length === 0) return empty;
      const m = world(id);
      const exact = arc(id, points);
      const xs = points.map(([x, y], i) => clip(add(add(mul(cell, m[0], x), mul(cell, m[2], y)), m[4]), exact?.[i]?.[0]));
      const ys = points.map(([x, y], i) => clip(add(add(mul(cell, m[1], x), mul(cell, m[3], y)), m[5]), exact?.[i]?.[1]));
      const fold = (values: ReadonlyArray<Lin>, pick: typeof min) => values.slice(1).reduce((acc, v) => pick(cell, acc, v), values[0]!);
      return { left: fold(xs, min), top: fold(ys, min), right: fold(xs, max), bottom: fold(ys, max) };
    });
  return { cell, world, opacity, shown, edges };
}

function clip(x: Lin, bounds: readonly [number, number] | undefined): Lin {
  if (bounds === undefined) return x;
  return { ...x, lo: Math.max(x.lo, bounds[0]), hi: Math.min(x.hi, bounds[1]) };
}
