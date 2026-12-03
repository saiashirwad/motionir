import { own } from "./evaluate.ts";
import {
  add,
  and,
  bottom,
  centerX,
  centerY,
  contrast,
  delay,
  ge,
  gt,
  has,
  implies,
  layersOf,
  leavesOf,
  left,
  le,
  lineage,
  lit,
  max,
  min,
  mul,
  not,
  pick,
  prop,
  right,
  scaleY,
  shown,
  sq,
  sub,
  top,
  type Bool,
  type Channel,
  type Num,
} from "./expr.ts";
import type { Color, Continuous, SceneIR, Values, Vec } from "./ir.ts";
import { covers } from "./space.ts";
import type { Box, Frame, InputLike, NodeLike, Violation } from "./types.ts";

export type CheckSpec =
  | { readonly kind: "apart"; readonly nodes: ReadonlyArray<string> }
  | { readonly kind: "inside"; readonly node: string; readonly container: string }
  | { readonly kind: "onStage"; readonly node: string }
  | { readonly kind: "within"; readonly node: string; readonly property: Continuous; readonly min: ReadonlyArray<number>; readonly max: ReadonlyArray<number> }
  | { readonly kind: "legible"; readonly nodes?: ReadonlyArray<string>; readonly background?: string; readonly minContrast: number }
  | { readonly kind: "readableSize"; readonly min: number }
  | { readonly kind: "speedLimit"; readonly node: string; readonly max: number; readonly over: number }
  | { readonly kind: "always"; readonly holds: Bool; readonly nodes: ReadonlyArray<string> }
  | { readonly kind: "sampled"; readonly test: (frame: Frame) => boolean; readonly inputs?: ReadonlyArray<string> };

export type Kind = CheckSpec["kind"];
export type SpecOf<K extends Kind> = Extract<CheckSpec, { readonly kind: K }>;
export type Proved = Exclude<CheckSpec, { readonly kind: "sampled" }>;

export interface Obligation {
  readonly holds: Bool;
  readonly nodes: ReadonlyArray<string>;
  explain(frame: Frame): Violation;
}

const tolerance = 1e-6;

const idOf = (like: { readonly id: string } | string): string => (typeof like === "string" ? like : like.id);

const round = (n: number): number => Math.round(n * 1000) / 1000;

const boxData = (box: Box | undefined) => (box === undefined ? undefined : { min: box.min.map(round), max: box.max.map(round) });

export function overlaps(a: NodeLike, b: NodeLike): Bool {
  const [x, y] = [idOf(a), idOf(b)];
  const across = sub(min(right(x), right(y)), max(left(x), left(y)));
  const down = sub(min(bottom(x), bottom(y)), max(top(x), top(y)));
  return and(shown(x), shown(y), has(x), has(y), gt(across, 0), gt(down, 0));
}

export function apart(...nodes: ReadonlyArray<NodeLike>): SpecOf<"apart"> {
  if (nodes.length < 2) throw new Error("apart needs at least two nodes");
  return { kind: "apart", nodes: nodes.map(idOf) };
}

export function inside(node: NodeLike, container: NodeLike): SpecOf<"inside"> {
  return { kind: "inside", node: idOf(node), container: idOf(container) };
}

export function onStage(node: NodeLike): SpecOf<"onStage"> {
  return { kind: "onStage", node: idOf(node) };
}

export type Span<V> = V extends number ? readonly [min: number, max: number] : V extends ReadonlyArray<number> ? readonly [min: V, max: V] : never;

const numbers = (value: number | ReadonlyArray<number>): ReadonlyArray<number> => (typeof value === "number" ? [value] : value);

export function within<P extends Continuous>(node: NodeLike, property: P, span: Span<Values[P]>): SpecOf<"within"> {
  const [low, high] = span as readonly [number | ReadonlyArray<number>, number | ReadonlyArray<number>];
  return { kind: "within", node: idOf(node), property, min: numbers(low), max: numbers(high) };
}

export function legible(options: { readonly minContrast?: number; readonly nodes?: ReadonlyArray<NodeLike>; readonly background?: NodeLike } = {}): SpecOf<"legible"> {
  const base = { kind: "legible", minContrast: options.minContrast ?? 4.5 } as const;
  const nodes = options.nodes === undefined ? {} : { nodes: options.nodes.map(idOf) };
  const background = options.background === undefined ? {} : { background: idOf(options.background) };
  return { ...base, ...nodes, ...background };
}

export function readableSize(options: { readonly min?: number } = {}): SpecOf<"readableSize"> {
  return { kind: "readableSize", min: options.min ?? 12 };
}

export function speedLimit(node: NodeLike, options: { readonly max: number; readonly over?: number }): SpecOf<"speedLimit"> {
  return { kind: "speedLimit", node: idOf(node), max: options.max, over: options.over ?? 1 / 60 };
}

function mentioned(holds: Bool): ReadonlyArray<string> {
  const found = new Set<string>();
  const numeric = (n: Num): void => {
    switch (n.kind) {
      case "prop":
      case "edge":
      case "world":
      case "chars":
        found.add(n.node);
        return;
      case "add":
      case "sub":
      case "mul":
      case "min":
      case "max":
        numeric(n.a);
        return numeric(n.b);
      case "neg":
      case "abs":
      case "sq":
        return numeric(n.a);
      case "pick":
        logical(n.if);
        numeric(n.then);
        return numeric(n.else);
      case "delay":
        return numeric(n.of);
      default:
        return;
    }
  };
  const logical = (b: Bool): void => {
    switch (b.kind) {
      case "ge":
        numeric(b.a);
        return numeric(b.b);
      case "shown":
      case "has":
      case "content":
        found.add(b.node);
        return;
      case "contrast":
        found.add(b.text);
        if (b.background !== undefined) found.add(b.background);
        return;
      case "and":
      case "or":
        return b.of.forEach(logical);
      case "not":
        return logical(b.of);
      default:
        return;
    }
  };
  logical(holds);
  return [...found];
}

export function always(holds: Bool): SpecOf<"always"> {
  return { kind: "always", holds, nodes: mentioned(holds) };
}

export function sampled(test: (frame: Frame) => boolean, options: { readonly inputs?: ReadonlyArray<InputLike> } = {}): SpecOf<"sampled"> {
  return options.inputs === undefined ? { kind: "sampled", test } : { kind: "sampled", test, inputs: options.inputs.map(idOf) };
}

export function nodesOf(spec: CheckSpec): ReadonlyArray<string> {
  switch (spec.kind) {
    case "apart":
    case "always":
      return spec.nodes;
    case "inside":
      return [spec.node, spec.container];
    case "onStage":
    case "within":
    case "speedLimit":
      return [spec.node];
    case "legible":
      return spec.nodes ?? [];
    case "readableSize":
    case "sampled":
      return [];
  }
}

const textsOf = (ir: SceneIR): ReadonlyArray<string> => leavesOf(ir).filter((id) => own(ir.nodes, id)?.kind === "text");

const channelOf = (property: Continuous, index: number, width: number): Channel => {
  if (width === 1) return property as Channel;
  const parts = property === "fill" || property === "strokeColor" ? ["r", "g", "b", "a"] : property === "size" ? ["w", "h"] : ["x", "y"];
  return `${property}.${parts[index]}` as Channel;
};

const contained = (node: string, around: { readonly left: Num; readonly top: Num; readonly right: Num; readonly bottom: Num }): Bool =>
  and(ge(left(node), sub(around.left, tolerance)), ge(top(node), sub(around.top, tolerance)), le(right(node), add(around.right, tolerance)), le(bottom(node), add(around.bottom, tolerance)));

export function lower(ir: SceneIR, spec: Proved): ReadonlyArray<Obligation> {
  switch (spec.kind) {
    case "apart":
      return spec.nodes.flatMap((a, i) =>
        spec.nodes.slice(i + 1).map((b) => ({
          holds: not(overlaps(a, b)),
          nodes: [a, b],
          explain: (f: Frame) => ({ message: `${a} overlaps ${b}`, nodes: [a, b], data: { [a]: boxData(f.bounds(a)), [b]: boxData(f.bounds(b)) } }),
        })),
      );
    case "inside": {
      const { node, container } = spec;
      const around = { left: left(container), top: top(container), right: right(container), bottom: bottom(container) };
      return [
        {
          holds: implies(and(shown(node), has(node), has(container)), contained(node, around)),
          nodes: [node, container],
          explain: (f) => ({ message: `${node} sticks out of ${container}`, nodes: [node, container], data: { [node]: boxData(f.bounds(node)), [container]: boxData(f.bounds(container)) } }),
        },
      ];
    }
    case "onStage": {
      const { node } = spec;
      const [w, h] = ir.size;
      return [
        {
          holds: implies(and(shown(node), has(node)), contained(node, { left: lit(0), top: lit(0), right: lit(w), bottom: lit(h) })),
          nodes: [node],
          explain: (f) => ({ message: `${node} is cut off by the stage edge`, nodes: [node], data: { bounds: boxData(f.bounds(node)), stage: boxData({ min: [0, 0], max: ir.size }) } }),
        },
      ];
    }
    case "within": {
      const { node, property } = spec;
      const width = Math.max(spec.min.length, spec.max.length);
      const scalar = width === 1;
      const bounds = Array.from({ length: width }, (_, i): Bool => {
        const x = prop(node, channelOf(property, i, width));
        const low = spec.min[i];
        const high = spec.max[i];
        return and(...(low === undefined ? [] : [ge(x, low - tolerance)]), ...(high === undefined ? [] : [le(x, high + tolerance)]));
      });
      const bound = scalar ? `[${spec.min[0]}, ${spec.max[0]}]` : `[${JSON.stringify(spec.min)}, ${JSON.stringify(spec.max)}]`;
      return [
        {
          holds: implies(shown(node), and(...bounds)),
          nodes: [node],
          explain: (f) => {
            const value = f.value(node, property) as number | ReadonlyArray<number>;
            const text = typeof value === "number" ? `${round(value)}` : `[${value.map(round).join(", ")}]`;
            const [low, high] = scalar ? [spec.min[0], spec.max[0]] : [spec.min, spec.max];
            return { message: `${node}.${property} is ${text}, outside ${bound}`, nodes: [node], data: { property, value, min: low, max: high } };
          },
        },
      ];
    }
    case "legible":
      return (spec.nodes ?? textsOf(ir)).map((text) => ({
        holds: implies(shown(text), contrast(text, spec.background === undefined ? { min: spec.minContrast } : { background: spec.background, min: spec.minContrast })),
        nodes: [text, ...(spec.background === undefined ? [] : [spec.background])],
        explain: (f) => legibility(f, text, spec.background, spec.minContrast),
      }));
    case "readableSize":
      return textsOf(ir).map((text) => {
        const node = own(ir.nodes, text);
        const fontSize = node?.kind === "text" ? node.fontSize : 0;
        return {
          holds: implies(shown(text), ge(mul(fontSize, scaleY(text)), spec.min - tolerance)),
          nodes: [text],
          explain: (f) => {
            const world = f.node(text).world;
            const size = fontSize * Math.hypot(world[2], world[3]);
            return { message: `${text} renders at ${round(size)}px, needs at least ${spec.min}px`, nodes: [text], data: { text, size, min: spec.min } };
          },
        };
      });
    case "speedLimit": {
      const { node, over: span } = spec;
      const [x, y] = [centerX(node), centerY(node)];
      const [dx, dy] = [sub(x, delay(span, x)), sub(y, delay(span, y))];
      const before = ge(delay(span, pick(has(node), 1, 0)), 0.5);
      const reach = spec.max * span;
      return [
        {
          holds: implies(and(shown(node), has(node), before), le(add(sq(dx), sq(dy)), sq(reach))),
          nodes: [node],
          explain: (f) => {
            const centre = (box: Box | undefined): Vec => (box === undefined ? [NaN, NaN] : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2]);
            const [a, b] = [centre(f.shift(-span).bounds(node)), centre(f.bounds(node))];
            const speed = Math.hypot(b[0] - a[0], b[1] - a[1]) / span;
            return { message: `${node} moves ${Math.round(speed)} px/s, limit is ${spec.max}`, nodes: [node], data: { speed, max: spec.max, over: span } };
          },
        },
      ];
    }
    case "always":
      return [{ holds: spec.holds, nodes: spec.nodes, explain: () => ({ message: "condition is false", nodes: spec.nodes }) }];
  }
}

type Rgb = readonly [number, number, number];

const transfer = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const luminance = ([r, g, b]: Rgb): number => 0.2126 * transfer(r) + 0.7152 * transfer(g) + 0.0722 * transfer(b);

const ratio = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const over = (color: Color, alpha: number, below: Rgb): Rgb => [
  color[0] * alpha + below[0] * (1 - alpha),
  color[1] * alpha + below[1] * (1 - alpha),
  color[2] * alpha + below[2] * (1 - alpha),
];

function legibility(f: Frame, text: string, background: string | undefined, min: number): Violation {
  const ir = f.scene;
  const box = f.bounds(text);
  const center: Vec = box === undefined ? [NaN, NaN] : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2];
  const layers = layersOf(ir, text, background).filter((id) => {
    if (!f.visible(id) || f.value(id, "fill")[3] * f.opacity(id) <= 0) return false;
    const around = f.bounds(id);
    return background !== undefined || (around !== undefined && covers(around, center));
  });
  const chains = layers.map((id) => lineage(ir, id));
  const common = layers.length === 0 ? undefined : lineage(ir, text).find((candidate) => chains.every((chain) => chain.includes(candidate)));
  const relative = (id: string): number => {
    if (common === undefined) return f.opacity(id);
    const chain = lineage(ir, id);
    return chain.slice(0, chain.indexOf(common)).reduce((product, each) => product * f.value(each, "opacity"), 1);
  };
  const fill = f.value(text, "fill");
  const backdrop = layers.reduce<Rgb>((below, layer) => {
    const color = f.value(layer, "fill");
    return over(color, color[3] * relative(layer), below);
  }, [1, 1, 1]);
  const foreground = over(fill, fill[3] * relative(text), backdrop);
  const contrast = ratio(foreground, backdrop);
  return {
    message: `${text} has contrast ${contrast.toFixed(2)} against its background, needs ${min}`,
    nodes: [text, ...layers],
    data: { text, background: layers, contrast, foreground, backdrop },
  };
}
