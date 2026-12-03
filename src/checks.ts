import type { Color, Continuous, SceneIR, Values, Vec } from "./ir.ts";
import { contains, covers } from "./space.ts";
import type { Box, CheckSpec, Frame, NodeLike, Violation } from "./types.ts";

const idOf = (like: NodeLike): string => (typeof like === "string" ? like : like.id);

const tolerance = 1e-6;

const round = (n: number): number => Math.round(n * 1000) / 1000;

const leafTables = new WeakMap<SceneIR, ReadonlyArray<string>>();

function leavesOf(ir: SceneIR): ReadonlyArray<string> {
  const found = leafTables.get(ir);
  if (found !== undefined) return found;
  const walk = (id: string): ReadonlyArray<string> => {
    const node = ir.nodes[id];
    return node?.kind === "group" ? node.children.flatMap(walk) : [id];
  };
  const made = walk(ir.root);
  leafTables.set(ir, made);
  return made;
}

const fail = (message: string, nodes: ReadonlyArray<string>, data?: unknown): Violation =>
  data === undefined ? { message, nodes } : { message, nodes, data };

const spec = (kind: string, nodes: ReadonlyArray<string>, test: CheckSpec["test"]): CheckSpec => ({ kind, nodes, test });

const boxData = (box: Box | undefined) => (box === undefined ? undefined : { min: box.min.map(round), max: box.max.map(round) });

export function always(fn: (frame: Frame) => boolean): CheckSpec {
  return spec("always", [], (f) => (fn(f) ? undefined : { message: "predicate is false" }));
}

export function apart(...nodes: ReadonlyArray<NodeLike>): CheckSpec {
  if (nodes.length < 2) throw new Error("apart needs at least two nodes");
  const ids = nodes.map(idOf);
  const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b] as const));
  return spec("apart", ids, (f) => {
    const hit = pairs.find(([a, b]) => f.overlaps(a, b));
    if (hit === undefined) return undefined;
    const [a, b] = hit;
    return fail(`${a} overlaps ${b}`, [a, b], { [a]: boxData(f.bounds(a)), [b]: boxData(f.bounds(b)) });
  });
}

export function inside(node: NodeLike, container: NodeLike): CheckSpec {
  const [id, outer] = [idOf(node), idOf(container)];
  return spec("inside", [id, outer], (f) => {
    if (!f.visible(id)) return undefined;
    const [box, around] = [f.bounds(id), f.bounds(outer)];
    if (box === undefined || around === undefined || contains(around, box, tolerance)) return undefined;
    return fail(`${id} sticks out of ${outer}`, [id, outer], { [id]: boxData(box), [outer]: boxData(around) });
  });
}

export function onStage(node: NodeLike): CheckSpec {
  const id = idOf(node);
  return spec("onStage", [id], (f) => {
    if (!f.visible(id)) return undefined;
    const box = f.bounds(id);
    const stage: Box = { min: [0, 0], max: f.scene.size };
    if (box === undefined || contains(stage, box, tolerance)) return undefined;
    return fail(`${id} is cut off by the stage edge`, [id], { bounds: boxData(box), stage: boxData(stage) });
  });
}

export type Span<V> = V extends number ? readonly [min: number, max: number] : V extends ReadonlyArray<number> ? readonly [min: V, max: V] : never;

const numbers = (value: number | ReadonlyArray<number>): ReadonlyArray<number> => (typeof value === "number" ? [value] : value);

export function within<P extends Continuous>(node: NodeLike, property: P, span: Span<Values[P]>): CheckSpec {
  const id = idOf(node);
  const [min, max] = span as readonly [number | ReadonlyArray<number>, number | ReadonlyArray<number>];
  const [lows, highs] = [numbers(min), numbers(max)];
  return spec("within", [id], (f) => {
    if (!f.visible(id)) return undefined;
    const value = f.value(id, property) as number | ReadonlyArray<number>;
    const parts = numbers(value);
    const out = parts.findIndex((part, i) => part < (lows[i] ?? -Infinity) - tolerance || part > (highs[i] ?? Infinity) + tolerance);
    if (out < 0) return undefined;
    const shown = typeof value === "number" ? `${round(value)}` : `[${parts.map(round).join(", ")}]`;
    const bound = typeof min === "number" ? `[${min}, ${max as number}]` : `[${JSON.stringify(min)}, ${JSON.stringify(max)}]`;
    return fail(`${id}.${property} is ${shown}, outside ${bound}`, [id], { property, value, min, max });
  });
}

type Rgb = readonly [number, number, number];

const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const luminance = ([r, g, b]: Rgb): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

const contrastOf = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const over = (color: Color, alpha: number, below: Rgb): Rgb => [
  color[0] * alpha + below[0] * (1 - alpha),
  color[1] * alpha + below[1] * (1 - alpha),
  color[2] * alpha + below[2] * (1 - alpha),
];

const white: Rgb = [1, 1, 1];

const painted = new Set(["rect", "ellipse", "path"]);

const parentTables = new WeakMap<SceneIR, ReadonlyMap<string, string>>();

function parentsOf(ir: SceneIR): ReadonlyMap<string, string> {
  const found = parentTables.get(ir);
  if (found !== undefined) return found;
  const made = new Map<string, string>();
  for (const [id, node] of Object.entries(ir.nodes)) if (node.kind === "group") for (const child of node.children) made.set(child, id);
  parentTables.set(ir, made);
  return made;
}

const lineage = (ir: SceneIR, id: string): ReadonlyArray<string> => {
  const parents = parentsOf(ir);
  const out: string[] = [];
  for (let at: string | undefined = id; at !== undefined; at = parents.get(at)) out.push(at);
  return out;
};

function sharedOpacity(f: Frame, ids: ReadonlyArray<string>): (id: string) => number {
  const [first = [], ...rest] = ids.map((id) => lineage(f.scene, id));
  const common = first.find((candidate) => rest.every((chain) => chain.includes(candidate)));
  return (id) => {
    if (common === undefined) return f.opacity(id);
    const chain = lineage(f.scene, id);
    return chain.slice(0, chain.indexOf(common)).reduce((product, each) => product * f.value(each, "opacity"), 1);
  };
}

const textNodes = (ir: SceneIR): ReadonlyArray<string> => leavesOf(ir).filter((id) => ir.nodes[id]?.kind === "text");

function layersFor(f: Frame, text: string, center: Vec, explicit: string | undefined): ReadonlyArray<string> {
  const candidates = explicit !== undefined ? [explicit] : leavesOf(f.scene).slice(0, leavesOf(f.scene).indexOf(text));
  return candidates.filter((id) => {
    if (explicit === undefined && !painted.has(f.scene.nodes[id]?.kind ?? "")) return false;
    if (!f.visible(id) || f.value(id, "fill")[3] * f.opacity(id) <= 0) return false;
    const box = f.bounds(id);
    return explicit !== undefined || (box !== undefined && covers(box, center));
  });
}

export function legible(options: { readonly minContrast?: number; readonly nodes?: ReadonlyArray<NodeLike>; readonly background?: NodeLike } = {}): CheckSpec {
  const min = options.minContrast ?? 4.5;
  const chosen = options.nodes?.map(idOf);
  const explicit = options.background === undefined ? undefined : idOf(options.background);
  return spec("legible", chosen ?? [], (f) => {
    for (const id of chosen ?? textNodes(f.scene)) {
      if (!f.visible(id)) continue;
      const fill = f.value(id, "fill");
      const box = f.bounds(id);
      if (f.opacity(id) <= 0 || box === undefined) continue;
      const center: Vec = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2];
      const layers = layersFor(f, id, center, explicit);
      const relative = layers.length === 0 ? f.opacity : sharedOpacity(f, [id, ...layers]);
      const alpha = fill[3] * relative(id);
      if (alpha <= 0) continue;
      const backdrop = layers.reduce<Rgb>((below, layer) => {
        const color = f.value(layer, "fill");
        return over(color, color[3] * relative(layer), below);
      }, white);
      const foreground = over(fill, alpha, backdrop);
      const contrast = contrastOf(foreground, backdrop);
      if (contrast >= min) continue;
      return fail(`${id} has contrast ${contrast.toFixed(2)} against its background, needs ${min}`, [id, ...layers], {
        text: id,
        background: layers,
        contrast,
        foreground,
        backdrop,
      });
    }
    return undefined;
  });
}

export function readableSize(options: { readonly min?: number } = {}): CheckSpec {
  const min = options.min ?? 12;
  return spec("readableSize", [], (f) => {
    for (const id of textNodes(f.scene)) {
      if (!f.visible(id)) continue;
      const node = f.scene.nodes[id];
      if (node?.kind !== "text") continue;
      const world = f.node(id).world;
      const size = node.fontSize * Math.hypot(world[2], world[3]);
      if (size >= min - tolerance) continue;
      return fail(`${id} renders at ${round(size)}px, needs at least ${min}px`, [id], { text: id, size, min });
    }
    return undefined;
  });
}

const step = 1 / 240;

const centerOf = (box: Box | undefined): Vec | undefined =>
  box === undefined ? undefined : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2];

export function speedLimit(node: NodeLike, options: { readonly max: number }): CheckSpec {
  const id = idOf(node);
  return spec("speedLimit", [id], (f) => {
    if (!f.visible(id)) return undefined;
    const back = Math.min(step, f.time);
    const [a, b] = [centerOf(f.shift(-back).bounds(id)), centerOf(f.shift(step).bounds(id))];
    if (a === undefined || b === undefined) return undefined;
    const speed = Math.hypot(b[0] - a[0], b[1] - a[1]) / (back + step);
    if (speed <= options.max) return undefined;
    return fail(`${id} moves ${Math.round(speed)} px/s, limit is ${options.max}`, [id], { speed, max: options.max });
  });
}
