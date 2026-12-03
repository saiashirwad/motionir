import { own } from "./evaluate.ts";
import { rangeDriver, referenced } from "./explore.ts";
import { parentsOf } from "./frame.ts";
import type { Binding, Continuous, Property, SceneIR } from "./ir.ts";
import type { ChoiceRef, ClockRef, NodeRef, RangeRef } from "./types.ts";

export type Channel =
  | "rotate"
  | "opacity"
  | "radius"
  | "strokeWidth"
  | `offset.${"x" | "y"}`
  | `scale.${"x" | "y"}`
  | `size.${"w" | "h"}`
  | `fill.${"r" | "g" | "b" | "a"}`
  | `strokeColor.${"r" | "g" | "b" | "a"}`;

export type Side = "left" | "top" | "right" | "bottom";

export type Num =
  | { readonly kind: "lit"; readonly value: number }
  | { readonly kind: "time" }
  | { readonly kind: "prop"; readonly node: string; readonly channel: Channel }
  | { readonly kind: "edge"; readonly node: string; readonly side: Side }
  | { readonly kind: "world"; readonly node: string; readonly field: "opacity" | "scaleX" | "scaleY" }
  | { readonly kind: "chars"; readonly node: string }
  | { readonly kind: "clock"; readonly id: string }
  | { readonly kind: "add" | "sub" | "mul" | "min" | "max"; readonly a: Num; readonly b: Num }
  | { readonly kind: "neg" | "abs" | "sq"; readonly a: Num }
  | { readonly kind: "pick"; readonly if: Bool; readonly then: Num; readonly else: Num }
  | { readonly kind: "delay"; readonly by: number; readonly of: Num };

export type Bool =
  | { readonly kind: "const"; readonly value: boolean }
  | { readonly kind: "ge"; readonly a: Num; readonly b: Num; readonly slack: number }
  | { readonly kind: "shown"; readonly node: string }
  | { readonly kind: "has"; readonly node: string }
  | { readonly kind: "is"; readonly input: string; readonly values: ReadonlyArray<string> }
  | { readonly kind: "content"; readonly node: string; readonly values: ReadonlyArray<string> }
  | { readonly kind: "contrast"; readonly text: string; readonly background?: string; readonly min: number; readonly slack: number }
  | { readonly kind: "and" | "or"; readonly of: ReadonlyArray<Bool> }
  | { readonly kind: "not"; readonly of: Bool };

export type NumLike = Num | number;
export type NodeLike = NodeRef | string;
export type TextLike = NodeRef<"text"> | string;

export const slack = 1e-6;

export const channels: { readonly [C in Channel]: readonly [property: Continuous, index: number] } = {
  rotate: ["rotate", 0],
  opacity: ["opacity", 0],
  radius: ["radius", 0],
  strokeWidth: ["strokeWidth", 0],
  "offset.x": ["offset", 0],
  "offset.y": ["offset", 1],
  "scale.x": ["scale", 0],
  "scale.y": ["scale", 1],
  "size.w": ["size", 0],
  "size.h": ["size", 1],
  "fill.r": ["fill", 0],
  "fill.g": ["fill", 1],
  "fill.b": ["fill", 2],
  "fill.a": ["fill", 3],
  "strokeColor.r": ["strokeColor", 0],
  "strokeColor.g": ["strokeColor", 1],
  "strokeColor.b": ["strokeColor", 2],
  "strokeColor.a": ["strokeColor", 3],
};

const idOf = (like: { readonly id: string } | string): string => (typeof like === "string" ? like : like.id);

export const num = (x: NumLike): Num => (typeof x === "number" ? { kind: "lit", value: x } : x);

export const lit = (value: number): Num => ({ kind: "lit", value });
export const now: Num = { kind: "time" };

const binary =
  (kind: "add" | "sub" | "mul" | "min" | "max") =>
  (a: NumLike, b: NumLike): Num => ({ kind, a: num(a), b: num(b) });

export const add = binary("add");
export const sub = binary("sub");
export const mul = binary("mul");
export const min = binary("min");
export const max = binary("max");

export const neg = (a: NumLike): Num => ({ kind: "neg", a: num(a) });
export const abs = (a: NumLike): Num => ({ kind: "abs", a: num(a) });
export const sq = (a: NumLike): Num => ({ kind: "sq", a: num(a) });

export const pick = (condition: Bool, then: NumLike, otherwise: NumLike): Num => ({ kind: "pick", if: condition, then: num(then), else: num(otherwise) });

export const delay = (by: number, of: NumLike): Num => ({ kind: "delay", by, of: num(of) });

export const clock = (like: ClockRef | RangeRef | string): Num => ({ kind: "clock", id: idOf(like) });

export const prop = (node: NodeLike, channel: Channel): Num => ({ kind: "prop", node: idOf(node), channel });

const edge = (side: Side) => (node: NodeLike): Num => ({ kind: "edge", node: idOf(node), side });

export const left = edge("left");
export const right = edge("right");
export const top = edge("top");
export const bottom = edge("bottom");

export const width = (node: NodeLike): Num => sub(right(node), left(node));
export const height = (node: NodeLike): Num => sub(bottom(node), top(node));
export const centerX = (node: NodeLike): Num => mul(add(left(node), right(node)), 0.5);
export const centerY = (node: NodeLike): Num => mul(add(top(node), bottom(node)), 0.5);

export const gap = (a: NodeLike, b: NodeLike): Num =>
  max(max(sub(left(b), right(a)), sub(left(a), right(b))), max(sub(top(b), bottom(a)), sub(top(a), bottom(b))));

export const opacity = (node: NodeLike): Num => ({ kind: "world", node: idOf(node), field: "opacity" });
export const scaleX = (node: NodeLike): Num => ({ kind: "world", node: idOf(node), field: "scaleX" });
export const scaleY = (node: NodeLike): Num => ({ kind: "world", node: idOf(node), field: "scaleY" });

export const chars = (node: TextLike): Num => ({ kind: "chars", node: idOf(node) });

export const bool = (value: boolean): Bool => ({ kind: "const", value });

export const ge = (a: NumLike, b: NumLike, tolerance = slack): Bool => ({ kind: "ge", a: num(a), b: num(b), slack: tolerance });
export const le = (a: NumLike, b: NumLike, tolerance = slack): Bool => ge(b, a, tolerance);
export const lt = (a: NumLike, b: NumLike, tolerance = slack): Bool => not(ge(a, b, tolerance));
export const gt = (a: NumLike, b: NumLike, tolerance = slack): Bool => not(ge(b, a, tolerance));
export const between = (x: NumLike, low: NumLike, high: NumLike, tolerance = slack): Bool => and(ge(x, low, tolerance), le(x, high, tolerance));

export const and = (...of: ReadonlyArray<Bool>): Bool => ({ kind: "and", of });
export const or = (...of: ReadonlyArray<Bool>): Bool => ({ kind: "or", of });
export const not = (of: Bool): Bool => ({ kind: "not", of });
export const implies = (a: Bool, b: Bool): Bool => or(not(a), b);
export const iff = (a: Bool, b: Bool): Bool => and(implies(a, b), implies(b, a));

export const shown = (node: NodeLike): Bool => ({ kind: "shown", node: idOf(node) });
export const has = (node: NodeLike): Bool => ({ kind: "has", node: idOf(node) });

export function is<V extends string>(choice: ChoiceRef<V> | string, ...values: ReadonlyArray<NoInfer<V>>): Bool {
  return { kind: "is", input: idOf(choice), values };
}

export const says = (node: TextLike, ...values: ReadonlyArray<string>): Bool => ({ kind: "content", node: idOf(node), values });

export const contrast = (text: TextLike, options: { readonly background?: NodeLike; readonly min: number; readonly slack?: number }): Bool =>
  options.background === undefined
    ? { kind: "contrast", text: idOf(text), min: options.min, slack: options.slack ?? slack }
    : { kind: "contrast", text: idOf(text), background: idOf(options.background), min: options.min, slack: options.slack ?? slack };

export interface Read {
  readonly node: string;
  readonly property: Property;
  readonly shift: number;
}

export interface Shifted {
  readonly id: string;
  readonly shift: number;
}

export interface Footprint {
  readonly props: ReadonlyArray<Read>;
  readonly clocks: ReadonlyArray<Shifted>;
  readonly inputs: ReadonlyArray<Shifted>;
}

export interface Reads {
  readonly pairs: ReadonlyArray<readonly [node: string, property: Property]>;
  readonly inputs: ReadonlyArray<string>;
}

const painted = new Set(["rect", "ellipse", "path"]);

const leafTables = new WeakMap<SceneIR, ReadonlyArray<string>>();

export function leavesOf(ir: SceneIR): ReadonlyArray<string> {
  const found = leafTables.get(ir);
  if (found !== undefined) return found;
  const walk = (id: string): ReadonlyArray<string> => {
    const node = own(ir.nodes, id);
    return node?.kind === "group" ? node.children.flatMap(walk) : [id];
  };
  const made = walk(ir.root);
  leafTables.set(ir, made);
  return made;
}

export function lineage(ir: SceneIR, id: string): ReadonlyArray<string> {
  const parents = parentsOf(ir);
  const out: string[] = [];
  for (let at: string | undefined = id; at !== undefined; at = parents.get(at)) out.push(at);
  return out;
}

export function layersOf(ir: SceneIR, text: string, background: string | undefined): ReadonlyArray<string> {
  if (background !== undefined) return [background];
  const leaves = leavesOf(ir);
  return leaves.slice(0, leaves.indexOf(text)).filter((id) => painted.has(own(ir.nodes, id)?.kind ?? ""));
}

const footprints = new WeakMap<SceneIR, WeakMap<object, Footprint>>();

export function footprint(ir: SceneIR, expr: Num | Bool): Footprint {
  const byExpr = footprints.get(ir) ?? new WeakMap<object, Footprint>();
  footprints.set(ir, byExpr);
  const found = byExpr.get(expr);
  if (found !== undefined) return found;
  const props = new Map<string, Read>();
  const clocks = new Map<string, Shifted>();
  const inputs = new Map<string, Shifted>();
  const read = (node: string, property: Property, shift: number) => {
    if (own(ir.nodes, node) === undefined) throw new Error(`unknown node ${node}`);
    props.set(`${node}\u0000${property}\u0000${shift}`, { node, property, shift });
  };
  const up = (id: string, properties: ReadonlyArray<Property>, shift: number) => {
    for (const each of lineage(ir, id)) for (const property of properties) read(each, property, shift);
  };
  const visibility = (id: string, shift: number) => up(id, ["visible", "opacity"], shift);
  const geometry = (id: string, shift: number): void => {
    const node = own(ir.nodes, id);
    if (node === undefined) throw new Error(`unknown node ${id}`);
    if (node.kind === "group") {
      for (const child of node.children) {
        visibility(child, shift);
        geometry(child, shift);
      }
      return;
    }
    up(id, ["offset", "rotate", "scale"], shift);
    if (node.kind === "path") return;
    if (node.kind === "text" && own(ir.bindings, id)?.size === undefined) read(id, "content", shift);
    else read(id, "size", shift);
  };
  const numeric = (n: Num, shift: number): void => {
    switch (n.kind) {
      case "lit":
      case "time":
        return;
      case "prop":
        return read(n.node, channels[n.channel][0], shift);
      case "edge":
        return geometry(n.node, shift);
      case "world":
        return n.field === "opacity" ? up(n.node, ["opacity"], shift) : up(n.node, ["rotate", "scale"], shift);
      case "chars":
        return read(n.node, "content", shift);
      case "clock":
        clocks.set(`${n.id}\u0000${shift}`, { id: n.id, shift });
        return;
      case "add":
      case "sub":
      case "mul":
      case "min":
      case "max":
        numeric(n.a, shift);
        return numeric(n.b, shift);
      case "neg":
      case "abs":
      case "sq":
        return numeric(n.a, shift);
      case "pick":
        logical(n.if, shift);
        numeric(n.then, shift);
        return numeric(n.else, shift);
      case "delay":
        return numeric(n.of, shift + n.by);
    }
  };
  const logical = (b: Bool, shift: number): void => {
    switch (b.kind) {
      case "const":
        return;
      case "ge":
        numeric(b.a, shift);
        return numeric(b.b, shift);
      case "shown":
        return visibility(b.node, shift);
      case "has":
        return geometry(b.node, shift);
      case "is":
        inputs.set(`${b.input}\u0000${shift}`, { id: b.input, shift });
        return;
      case "content":
        return read(b.node, "content", shift);
      case "contrast": {
        read(b.text, "fill", shift);
        visibility(b.text, shift);
        const layers = layersOf(ir, b.text, b.background);
        if (b.background === undefined) geometry(b.text, shift);
        for (const layer of layers) {
          read(layer, "fill", shift);
          visibility(layer, shift);
          if (b.background === undefined) geometry(layer, shift);
        }
        return;
      }
      case "and":
      case "or":
        return b.of.forEach((each) => logical(each, shift));
      case "not":
        return logical(b.of, shift);
    }
  };
  if (isBool(expr)) logical(expr, 0);
  else numeric(expr, 0);
  const made: Footprint = { props: [...props.values()], clocks: [...clocks.values()], inputs: [...inputs.values()] };
  byExpr.set(expr, made);
  return made;
}

const boolKinds = new Set(["const", "ge", "shown", "has", "is", "content", "contrast", "and", "or", "not"]);

const isBool = (expr: Num | Bool): expr is Bool => boolKinds.has(expr.kind);

export function reads(ir: SceneIR, expr: Num | Bool): Reads {
  const { props, clocks, inputs } = footprint(ir, expr);
  const pairs = new Map<string, readonly [string, Property]>();
  for (const { node, property } of props) pairs.set(`${node}\u0000${property}`, [node, property]);
  const found = new Set<string>(inputs.map((input) => input.id));
  for (const { id } of clocks) {
    const driver = rangeDriver(ir, id);
    if (driver !== undefined) found.add(driver);
  }
  for (const [node, property] of pairs.values()) {
    const binding = own(ir.bindings, node)?.[property] as Binding<unknown> | undefined;
    if (binding !== undefined) referenced(ir, binding, found);
  }
  return { pairs: [...pairs.values()], inputs: [...found].sort() };
}
