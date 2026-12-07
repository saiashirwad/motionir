import { own } from "./evaluate.ts";
import type { Binding, Continuous, Property, SceneIR, Values } from "./ir.ts";
import { layersOf, lineage } from "./tree.ts";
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

export interface NumOps {
  add(b: NumLike): Num;
  sub(b: NumLike): Num;
  mul(b: NumLike): Num;
  min(b: NumLike): Num;
  max(b: NumLike): Num;
  neg(): Num;
  abs(): Num;
  sq(): Num;
  delay(by: number): Num;
  ge(b: NumLike, tolerance?: number): Bool;
  le(b: NumLike, tolerance?: number): Bool;
  gt(b: NumLike, tolerance?: number): Bool;
  lt(b: NumLike, tolerance?: number): Bool;
  between(low: NumLike, high: NumLike, tolerance?: number): Bool;
}

export type NumData =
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

export type Num = NumData & NumOps;

export interface BoolOps {
  and(...others: ReadonlyArray<Bool>): Bool;
  and(...others: ReadonlyArray<Predicate>): Predicate;
  or(...others: ReadonlyArray<Bool>): Bool;
  or(...others: ReadonlyArray<Predicate>): Predicate;
  not(): Bool;
  implies(other: Bool): Bool;
  implies(other: Predicate): Predicate;
  iff(other: Bool): Bool;
  iff(other: Predicate): Predicate;
}

export interface RuleOps {
  and(...others: ReadonlyArray<Predicate>): Rule;
  or(...others: ReadonlyArray<Predicate>): Rule;
  not(): Rule;
  implies(other: Predicate): Rule;
  iff(other: Predicate): Rule;
}

export type BoolData =
  | { readonly kind: "const"; readonly value: boolean }
  | { readonly kind: "ge"; readonly a: Num; readonly b: Num; readonly slack: number }
  | { readonly kind: "shown"; readonly node: string }
  | { readonly kind: "has"; readonly node: string }
  | { readonly kind: "is"; readonly input: string; readonly values: ReadonlyArray<string> }
  | { readonly kind: "content"; readonly node: string; readonly values: ReadonlyArray<string> }
  | { readonly kind: "contrast"; readonly text: string; readonly background?: string; readonly min: number; readonly slack: number }
  | { readonly kind: "and" | "or"; readonly of: ReadonlyArray<Bool> }
  | { readonly kind: "not"; readonly of: Bool };

export type Bool = BoolData & BoolOps;

export type RuleData =
  | { readonly kind: "apart"; readonly nodes: ReadonlyArray<string> }
  | { readonly kind: "inside"; readonly node: string; readonly container: string }
  | { readonly kind: "onStage"; readonly node: string }
  | { readonly kind: "within"; readonly node: string; readonly property: Continuous; readonly min: ReadonlyArray<number>; readonly max: ReadonlyArray<number> }
  | { readonly kind: "legible"; readonly nodes?: ReadonlyArray<string>; readonly background?: string; readonly minContrast: number }
  | { readonly kind: "readableSize"; readonly min: number }
  | { readonly kind: "speedLimit"; readonly node: string; readonly max: number; readonly over: number }
  | { readonly kind: "ruleAnd"; readonly of: ReadonlyArray<Predicate> }
  | { readonly kind: "ruleOr"; readonly of: ReadonlyArray<Predicate> }
  | { readonly kind: "ruleNot"; readonly of: Predicate }
  | { readonly kind: "ruleImplies"; readonly when: Predicate; readonly then: Predicate };

export type Rule = RuleData & RuleOps;

export type RuleKind = "apart" | "inside" | "onStage" | "within" | "legible" | "readableSize" | "speedLimit";

export type Predicate = Bool | Rule;

export type NumLike = Num | number;
export type NodeLike = NodeRef | string;
export type TextLike = NodeRef<"text"> | string;

export type Span<V> = V extends number ? readonly [min: number, max: number] : V extends ReadonlyArray<number> ? readonly [min: V, max: V] : never;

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

const boolKinds = new Set(["const", "ge", "shown", "has", "is", "content", "contrast", "and", "or", "not"]);

export const isBool = (expr: Num | Predicate): expr is Bool => boolKinds.has(expr.kind);

const numProto: NumOps = {
  add(this: Num, b: NumLike): Num {
    return add(this, b);
  },
  sub(this: Num, b: NumLike): Num {
    return sub(this, b);
  },
  mul(this: Num, b: NumLike): Num {
    return mul(this, b);
  },
  min(this: Num, b: NumLike): Num {
    return min(this, b);
  },
  max(this: Num, b: NumLike): Num {
    return max(this, b);
  },
  neg(this: Num): Num {
    return neg(this);
  },
  abs(this: Num): Num {
    return abs(this);
  },
  sq(this: Num): Num {
    return sq(this);
  },
  delay(this: Num, by: number): Num {
    return delay(by, this);
  },
  ge(this: Num, b: NumLike, tolerance = slack): Bool {
    return ge(this, b, tolerance);
  },
  le(this: Num, b: NumLike, tolerance = slack): Bool {
    return le(this, b, tolerance);
  },
  gt(this: Num, b: NumLike, tolerance = slack): Bool {
    return gt(this, b, tolerance);
  },
  lt(this: Num, b: NumLike, tolerance = slack): Bool {
    return lt(this, b, tolerance);
  },
  between(this: Num, low: NumLike, high: NumLike, tolerance = slack): Bool {
    return between(this, low, high, tolerance);
  },
};

const predProto = {
  and(this: Predicate, ...others: ReadonlyArray<Predicate>): Predicate {
    return and(this, ...others);
  },
  or(this: Predicate, ...others: ReadonlyArray<Predicate>): Predicate {
    return or(this, ...others);
  },
  not(this: Predicate): Predicate {
    return not(this);
  },
  implies(this: Predicate, other: Predicate): Predicate {
    return implies(this, other);
  },
  iff(this: Predicate, other: Predicate): Predicate {
    return iff(this, other);
  },
};

const mkNum = <T extends NumData>(data: T): Num => Object.assign(Object.create(numProto), data);
const mkBool = <T extends BoolData>(data: T): Bool => Object.assign(Object.create(predProto), data);
const mkRule = <T extends RuleData>(data: T): Rule => Object.assign(Object.create(predProto), data);

export const num = (x: NumLike): Num => (typeof x === "number" ? mkNum({ kind: "lit", value: x }) : x);

export const lit = (value: number): Num => mkNum({ kind: "lit", value });
export const now: Num = mkNum({ kind: "time" });

const binary =
  (kind: "add" | "sub" | "mul" | "min" | "max") =>
  (a: NumLike, b: NumLike): Num =>
    mkNum({ kind, a: num(a), b: num(b) });

export const add = binary("add");
export const sub = binary("sub");
export const mul = binary("mul");
export const min = binary("min");
export const max = binary("max");

export const neg = (a: NumLike): Num => mkNum({ kind: "neg", a: num(a) });
export const abs = (a: NumLike): Num => mkNum({ kind: "abs", a: num(a) });
export const sq = (a: NumLike): Num => mkNum({ kind: "sq", a: num(a) });

export const pick = (condition: Bool, then: NumLike, otherwise: NumLike): Num =>
  mkNum({ kind: "pick", if: condition, then: num(then), else: num(otherwise) });

export const delay = (by: number, of: NumLike): Num => mkNum({ kind: "delay", by, of: num(of) });

export const clock = (like: ClockRef | RangeRef | string): Num => mkNum({ kind: "clock", id: idOf(like) });

export const prop = (node: NodeLike, channel: Channel): Num => mkNum({ kind: "prop", node: idOf(node), channel });

const edge = (side: Side) => (node: NodeLike): Num => mkNum({ kind: "edge", node: idOf(node), side });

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

export const opacity = (node: NodeLike): Num => mkNum({ kind: "world", node: idOf(node), field: "opacity" });
export const scaleX = (node: NodeLike): Num => mkNum({ kind: "world", node: idOf(node), field: "scaleX" });
export const scaleY = (node: NodeLike): Num => mkNum({ kind: "world", node: idOf(node), field: "scaleY" });

export const chars = (node: TextLike): Num => mkNum({ kind: "chars", node: idOf(node) });

export const bool = (value: boolean): Bool => mkBool({ kind: "const", value });

export const ge = (a: NumLike, b: NumLike, tolerance = slack): Bool => mkBool({ kind: "ge", a: num(a), b: num(b), slack: tolerance });
export const le = (a: NumLike, b: NumLike, tolerance = slack): Bool => ge(b, a, tolerance);
export const lt = (a: NumLike, b: NumLike, tolerance = slack): Bool => mkBool({ kind: "not", of: ge(a, b, tolerance) });
export const gt = (a: NumLike, b: NumLike, tolerance = slack): Bool => mkBool({ kind: "not", of: ge(b, a, tolerance) });
export const between = (x: NumLike, low: NumLike, high: NumLike, tolerance = slack): Bool =>
  mkBool({ kind: "and", of: [ge(x, low, tolerance), le(x, high, tolerance)] });

export function and(...of: ReadonlyArray<Bool>): Bool;
export function and(...of: ReadonlyArray<Predicate>): Predicate;
export function and(...of: ReadonlyArray<Predicate>): Predicate {
  return of.every(isBool) ? mkBool({ kind: "and", of }) : mkRule({ kind: "ruleAnd", of });
}

export function or(...of: ReadonlyArray<Bool>): Bool;
export function or(...of: ReadonlyArray<Predicate>): Predicate;
export function or(...of: ReadonlyArray<Predicate>): Predicate {
  return of.every(isBool) ? mkBool({ kind: "or", of }) : mkRule({ kind: "ruleOr", of });
}

export function not(of: Bool): Bool;
export function not(of: Predicate): Predicate;
export function not(of: Predicate): Predicate {
  return isBool(of) ? mkBool({ kind: "not", of }) : mkRule({ kind: "ruleNot", of });
}

export function implies(a: Bool, b: Bool): Bool;
export function implies(a: Predicate, b: Predicate): Predicate;
export function implies(a: Predicate, b: Predicate): Predicate {
  return isBool(a) && isBool(b) ? mkBool({ kind: "or", of: [mkBool({ kind: "not", of: a }), b] }) : mkRule({ kind: "ruleImplies", when: a, then: b });
}

export function iff(a: Bool, b: Bool): Bool;
export function iff(a: Predicate, b: Predicate): Predicate;
export function iff(a: Predicate, b: Predicate): Predicate {
  return isBool(a) && isBool(b) ? and(implies(a, b), implies(b, a)) : mkRule({ kind: "ruleAnd", of: [implies(a, b), implies(b, a)] });
}

export const shown = (node: NodeLike): Bool => mkBool({ kind: "shown", node: idOf(node) });
export const has = (node: NodeLike): Bool => mkBool({ kind: "has", node: idOf(node) });

export function is<V extends string>(choice: ChoiceRef<V> | string, ...values: ReadonlyArray<NoInfer<V>>): Bool {
  return mkBool({ kind: "is", input: idOf(choice), values });
}

export const says = (node: TextLike, ...values: ReadonlyArray<string>): Bool => mkBool({ kind: "content", node: idOf(node), values });

export const contrast = (text: TextLike, options: { readonly background?: NodeLike; readonly min: number; readonly slack?: number }): Bool =>
  options.background === undefined
    ? mkBool({ kind: "contrast", text: idOf(text), min: options.min, slack: options.slack ?? slack })
    : mkBool({ kind: "contrast", text: idOf(text), background: idOf(options.background), min: options.min, slack: options.slack ?? slack });

export function overlaps(a: NodeLike, b: NodeLike): Bool {
  const [x, y] = [idOf(a), idOf(b)];
  const across = sub(min(right(x), right(y)), max(left(x), left(y)));
  const down = sub(min(bottom(x), bottom(y)), max(top(x), top(y)));
  return and(shown(x), shown(y), has(x), has(y), gt(across, 0), gt(down, 0));
}

export function apart(...nodes: ReadonlyArray<NodeLike>): Rule {
  if (nodes.length < 2) throw new Error("apart needs at least two nodes");
  return mkRule({ kind: "apart", nodes: nodes.map(idOf) });
}

export function inside(node: NodeLike, container: NodeLike): Rule {
  return mkRule({ kind: "inside", node: idOf(node), container: idOf(container) });
}

export function onStage(node: NodeLike): Rule {
  return mkRule({ kind: "onStage", node: idOf(node) });
}

const numbers = (value: number | ReadonlyArray<number>): ReadonlyArray<number> => (typeof value === "number" ? [value] : value);

export function within<P extends Continuous>(node: NodeLike, property: P, span: Span<Values[P]>): Rule {
  const [low, high] = span as readonly [number | ReadonlyArray<number>, number | ReadonlyArray<number>];
  return mkRule({ kind: "within", node: idOf(node), property, min: numbers(low), max: numbers(high) });
}

export function legible(options: { readonly minContrast?: number; readonly nodes?: ReadonlyArray<NodeLike>; readonly background?: NodeLike } = {}): Rule {
  const base = { kind: "legible", minContrast: options.minContrast ?? 4.5 } as const;
  const nodes = options.nodes === undefined ? {} : { nodes: options.nodes.map(idOf) };
  const background = options.background === undefined ? {} : { background: idOf(options.background) };
  return mkRule({ ...base, ...nodes, ...background });
}

export function readableSize(options: { readonly min?: number } = {}): Rule {
  return mkRule({ kind: "readableSize", min: options.min ?? 12 });
}

export function speedLimit(node: NodeLike, options: { readonly max: number; readonly over?: number }): Rule {
  return mkRule({ kind: "speedLimit", node: idOf(node), max: options.max, over: options.over ?? 1 / 60 });
}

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

export function rangeDriver(ir: SceneIR, id: string): string | undefined {
  let current = id;
  for (let i = 0; i <= Object.keys(ir.clocks).length; i++) {
    if (own(ir.inputs, current)?.kind === "range") return current;
    const clock = own(ir.clocks, current);
    if (clock === undefined) return undefined;
    current = clock.parent;
  }
  return undefined;
}

export function referenced(ir: SceneIR, binding: Binding<unknown>, into: Set<string>): void {
  switch (binding.kind) {
    case "const":
      return;
    case "keys": {
      const driver = rangeDriver(ir, binding.clock);
      if (driver !== undefined) into.add(driver);
      return;
    }
    case "match":
      into.add(binding.input);
      for (const inner of Object.values(binding.cases)) referenced(ir, inner, into);
      if (binding.default !== undefined) referenced(ir, binding.default, into);
  }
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
