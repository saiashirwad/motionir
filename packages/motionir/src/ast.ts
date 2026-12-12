import { rangeDriver } from "./evaluate.ts";
import {
  own,
  type Binding,
  type Continuous,
  type Property,
  type PropertyMap,
  type SceneIR,
} from "./ir.ts";
import { clipsOf, isContainer, layersOf, lineage } from "./tree.ts";
import {
  idOf,
  type ChoiceRef,
  type ClockRef,
  type LayerLike,
  type LayerRef,
  type RangeRef,
} from "./types.ts";

export { rangeDriver };

export type Channel =
  | "rotate"
  | "opacity"
  | "radius"
  | "strokeWidth"
  | `offset.${"x" | "y"}`
  | `pivot.${"x" | "y"}`
  | `scale.${"x" | "y"}`
  | `size.${"w" | "h"}`
  | `fill.${"r" | "g" | "b" | "a"}`
  | `strokeColor.${"r" | "g" | "b" | "a"}`
  | `strokeTrim.${"start" | "end"}`;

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
  | { readonly kind: "prop"; readonly layer: string; readonly channel: Channel }
  | { readonly kind: "edge"; readonly layer: string; readonly side: Side }
  | {
      readonly kind: "world";
      readonly layer: string;
      readonly field: "opacity" | "scaleX" | "scaleY";
    }
  | { readonly kind: "chars"; readonly layer: string }
  | { readonly kind: "clock"; readonly id: string }
  | {
      readonly kind: "add" | "sub" | "mul" | "min" | "max";
      readonly a: Num;
      readonly b: Num;
    }
  | { readonly kind: "neg" | "abs" | "sq"; readonly a: Num }
  | {
      readonly kind: "pick";
      readonly if: Bool;
      readonly then: Num;
      readonly else: Num;
    }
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
  | {
      readonly kind: "ge";
      readonly a: Num;
      readonly b: Num;
      readonly slack: number;
    }
  | { readonly kind: "shown"; readonly layer: string }
  | { readonly kind: "has"; readonly layer: string }
  | {
      readonly kind: "is";
      readonly param: string;
      readonly values: ReadonlyArray<string>;
    }
  | {
      readonly kind: "content";
      readonly layer: string;
      readonly values: ReadonlyArray<string>;
    }
  | {
      readonly kind: "contrast";
      readonly text: string;
      readonly background?: string;
      readonly min: number;
      readonly slack: number;
    }
  | { readonly kind: "and" | "or"; readonly of: ReadonlyArray<Bool> }
  | { readonly kind: "not"; readonly of: Bool };

export type Bool = BoolData & BoolOps;

export type RuleData =
  | { readonly kind: "apart"; readonly layers: ReadonlyArray<string> }
  | {
      readonly kind: "inside";
      readonly layer: string;
      readonly container: string;
    }
  | {
      readonly kind: "fits";
      readonly layer: string;
      readonly box: string;
      readonly padding: readonly [number, number];
    }
  | { readonly kind: "onStage"; readonly layer: string }
  | {
      readonly kind: "within";
      readonly layer: string;
      readonly property: Continuous;
      readonly min: ReadonlyArray<number>;
      readonly max: ReadonlyArray<number>;
    }
  | {
      readonly kind: "legible";
      readonly layers?: ReadonlyArray<string>;
      readonly background?: string;
      readonly minContrast: number;
    }
  | {
      readonly kind: "readableSize";
      readonly min: number;
      readonly layers?: ReadonlyArray<string>;
    }
  | {
      readonly kind: "speedLimit";
      readonly layer: string;
      readonly max: number;
      readonly over: number;
    }
  | { readonly kind: "ruleAnd"; readonly of: ReadonlyArray<Predicate> }
  | { readonly kind: "ruleOr"; readonly of: ReadonlyArray<Predicate> }
  | { readonly kind: "ruleNot"; readonly of: Predicate }
  | {
      readonly kind: "ruleImplies";
      readonly when: Predicate;
      readonly then: Predicate;
    };

export type Rule = RuleData & RuleOps;

export type RuleKind =
  | "apart"
  | "inside"
  | "fits"
  | "onStage"
  | "within"
  | "legible"
  | "readableSize"
  | "speedLimit";

export type Predicate = Bool | Rule;

export type NumLike = Num | number;
export type TextLike = LayerRef<"text"> | string;

export type Span<V> = V extends number
  ? readonly [min: number, max: number]
  : V extends ReadonlyArray<number>
    ? readonly [min: V, max: V]
    : never;

export const slack = 1e-6;

export const channels: {
  readonly [C in Channel]: readonly [property: Continuous, index: number];
} = {
  rotate: ["rotate", 0],
  opacity: ["opacity", 0],
  radius: ["radius", 0],
  strokeWidth: ["strokeWidth", 0],
  "offset.x": ["offset", 0],
  "offset.y": ["offset", 1],
  "pivot.x": ["pivot", 0],
  "pivot.y": ["pivot", 1],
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
  "strokeTrim.start": ["strokeTrim", 0],
  "strokeTrim.end": ["strokeTrim", 1],
};

const boolKinds = new Set([
  "const",
  "ge",
  "shown",
  "has",
  "is",
  "content",
  "contrast",
  "and",
  "or",
  "not",
]);

export const isBool = (expr: Num | Predicate): expr is Bool =>
  boolKinds.has(expr.kind);

class NumNode implements NumOps {
  add(this: Num, b: NumLike): Num {
    return add(this, b);
  }
  sub(this: Num, b: NumLike): Num {
    return sub(this, b);
  }
  mul(this: Num, b: NumLike): Num {
    return mul(this, b);
  }
  min(this: Num, b: NumLike): Num {
    return min(this, b);
  }
  max(this: Num, b: NumLike): Num {
    return max(this, b);
  }
  neg(this: Num): Num {
    return neg(this);
  }
  abs(this: Num): Num {
    return abs(this);
  }
  sq(this: Num): Num {
    return sq(this);
  }
  delay(this: Num, by: number): Num {
    return delay(by, this);
  }
  ge(this: Num, b: NumLike, tolerance = slack): Bool {
    return ge(this, b, tolerance);
  }
  le(this: Num, b: NumLike, tolerance = slack): Bool {
    return le(this, b, tolerance);
  }
  gt(this: Num, b: NumLike, tolerance = slack): Bool {
    return gt(this, b, tolerance);
  }
  lt(this: Num, b: NumLike, tolerance = slack): Bool {
    return lt(this, b, tolerance);
  }
  between(this: Num, low: NumLike, high: NumLike, tolerance = slack): Bool {
    return between(this, low, high, tolerance);
  }
}

class PredNode {
  and(this: Predicate, ...others: ReadonlyArray<Predicate>): Predicate {
    return and(this, ...others);
  }
  or(this: Predicate, ...others: ReadonlyArray<Predicate>): Predicate {
    return or(this, ...others);
  }
  not(this: Predicate): Predicate {
    return not(this);
  }
  implies(this: Predicate, other: Predicate): Predicate {
    return implies(this, other);
  }
  iff(this: Predicate, other: Predicate): Predicate {
    return iff(this, other);
  }
}

export const mkNum = <T extends NumData>(data: T): Num =>
  Object.assign(Object.create(NumNode.prototype), data);
export const mkBool = <T extends BoolData>(data: T): Bool =>
  Object.assign(Object.create(PredNode.prototype), data);
export const mkRule = <T extends RuleData>(data: T): Rule =>
  Object.assign(Object.create(PredNode.prototype), data);

export const isNum = (value: unknown): value is Num => value instanceof NumNode;

export const isPredicate = (value: unknown): value is Predicate =>
  value instanceof PredNode;

export const num = (x: NumLike): Num =>
  typeof x === "number" ? mkNum({ kind: "lit", value: x }) : x;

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

export const delay = (by: number, of: NumLike): Num =>
  mkNum({ kind: "delay", by, of: num(of) });

export const clock = (like: ClockRef | RangeRef | string): Num =>
  mkNum({ kind: "clock", id: idOf(like) });

export const prop = (layer: LayerLike, channel: Channel): Num =>
  mkNum({ kind: "prop", layer: idOf(layer), channel });

const edge =
  (side: Side) =>
  (layer: LayerLike): Num =>
    mkNum({ kind: "edge", layer: idOf(layer), side });

export const left = edge("left");
export const right = edge("right");
export const top = edge("top");
export const bottom = edge("bottom");

export const width = (layer: LayerLike): Num => sub(right(layer), left(layer));
export const height = (layer: LayerLike): Num => sub(bottom(layer), top(layer));
export const centerX = (layer: LayerLike): Num =>
  mul(add(left(layer), right(layer)), 0.5);
export const centerY = (layer: LayerLike): Num =>
  mul(add(top(layer), bottom(layer)), 0.5);

export const gap = (a: LayerLike, b: LayerLike): Num =>
  max(
    max(sub(left(b), right(a)), sub(left(a), right(b))),
    max(sub(top(b), bottom(a)), sub(top(a), bottom(b))),
  );

export const opacity = (layer: LayerLike): Num =>
  mkNum({ kind: "world", layer: idOf(layer), field: "opacity" });
export const scaleX = (layer: LayerLike): Num =>
  mkNum({ kind: "world", layer: idOf(layer), field: "scaleX" });
export const scaleY = (layer: LayerLike): Num =>
  mkNum({ kind: "world", layer: idOf(layer), field: "scaleY" });

export const chars = (layer: TextLike): Num =>
  mkNum({ kind: "chars", layer: idOf(layer) });

export const bool = (value: boolean): Bool => mkBool({ kind: "const", value });

export const ge = (a: NumLike, b: NumLike, tolerance = slack): Bool =>
  mkBool({ kind: "ge", a: num(a), b: num(b), slack: tolerance });
export const le = (a: NumLike, b: NumLike, tolerance = slack): Bool =>
  ge(b, a, tolerance);
export const lt = (a: NumLike, b: NumLike, tolerance = slack): Bool =>
  mkBool({ kind: "not", of: ge(a, b, tolerance) });
export const gt = (a: NumLike, b: NumLike, tolerance = slack): Bool =>
  mkBool({ kind: "not", of: ge(b, a, tolerance) });
export const between = (
  x: NumLike,
  low: NumLike,
  high: NumLike,
  tolerance = slack,
): Bool =>
  mkBool({ kind: "and", of: [ge(x, low, tolerance), le(x, high, tolerance)] });

export function and(...of: ReadonlyArray<Bool>): Bool;
export function and(...of: ReadonlyArray<Predicate>): Predicate;
export function and(...of: ReadonlyArray<Predicate>): Predicate {
  return of.every(isBool)
    ? mkBool({ kind: "and", of })
    : mkRule({ kind: "ruleAnd", of });
}

export function or(...of: ReadonlyArray<Bool>): Bool;
export function or(...of: ReadonlyArray<Predicate>): Predicate;
export function or(...of: ReadonlyArray<Predicate>): Predicate {
  return of.every(isBool)
    ? mkBool({ kind: "or", of })
    : mkRule({ kind: "ruleOr", of });
}

export function not(of: Bool): Bool;
export function not(of: Predicate): Predicate;
export function not(of: Predicate): Predicate {
  return isBool(of)
    ? mkBool({ kind: "not", of })
    : mkRule({ kind: "ruleNot", of });
}

export function implies(a: Bool, b: Bool): Bool;
export function implies(a: Predicate, b: Predicate): Predicate;
export function implies(a: Predicate, b: Predicate): Predicate {
  return isBool(a) && isBool(b)
    ? mkBool({ kind: "or", of: [mkBool({ kind: "not", of: a }), b] })
    : mkRule({ kind: "ruleImplies", when: a, then: b });
}

export function iff(a: Bool, b: Bool): Bool;
export function iff(a: Predicate, b: Predicate): Predicate;
export function iff(a: Predicate, b: Predicate): Predicate {
  return isBool(a) && isBool(b)
    ? and(implies(a, b), implies(b, a))
    : mkRule({ kind: "ruleAnd", of: [implies(a, b), implies(b, a)] });
}

export const shown = (layer: LayerLike): Bool =>
  mkBool({ kind: "shown", layer: idOf(layer) });
export const has = (layer: LayerLike): Bool =>
  mkBool({ kind: "has", layer: idOf(layer) });

export function is<V extends string>(
  choice: ChoiceRef<V> | string,
  ...values: ReadonlyArray<NoInfer<V>>
): Bool {
  return mkBool({ kind: "is", param: idOf(choice), values });
}

export const says = (layer: TextLike, ...values: ReadonlyArray<string>): Bool =>
  mkBool({ kind: "content", layer: idOf(layer), values });

export const contrast = (
  text: TextLike,
  options: {
    readonly background?: LayerLike;
    readonly min: number;
    readonly slack?: number;
  },
): Bool =>
  options.background === undefined
    ? mkBool({
        kind: "contrast",
        text: idOf(text),
        min: options.min,
        slack: options.slack ?? slack,
      })
    : mkBool({
        kind: "contrast",
        text: idOf(text),
        background: idOf(options.background),
        min: options.min,
        slack: options.slack ?? slack,
      });

export function overlaps(a: LayerLike, b: LayerLike): Bool {
  const [x, y] = [idOf(a), idOf(b)];
  const across = sub(min(right(x), right(y)), max(left(x), left(y)));
  const down = sub(min(bottom(x), bottom(y)), max(top(x), top(y)));
  return and(shown(x), shown(y), has(x), has(y), gt(across, 0), gt(down, 0));
}

export function apart(...layers: ReadonlyArray<LayerLike>): Rule {
  if (layers.length < 2) throw new Error("apart needs at least two layers");
  return mkRule({ kind: "apart", layers: layers.map(idOf) });
}

export function inside(layer: LayerLike, container: LayerLike): Rule {
  return mkRule({
    kind: "inside",
    layer: idOf(layer),
    container: idOf(container),
  });
}

export function fits(
  layer: LayerLike,
  box: LayerLike,
  options: { readonly padding?: number | readonly [number, number] } = {},
): Rule {
  const raw = options.padding ?? 0;
  const padding: readonly [number, number] =
    typeof raw === "number" ? [raw, raw] : raw;
  return mkRule({
    kind: "fits",
    layer: idOf(layer),
    box: idOf(box),
    padding,
  });
}

export function onStage(layer: LayerLike): Rule {
  return mkRule({ kind: "onStage", layer: idOf(layer) });
}

const numbers = (
  value: number | ReadonlyArray<number>,
): ReadonlyArray<number> => (typeof value === "number" ? [value] : value);

export function within<P extends Exclude<Continuous, "fill">>(
  layer: LayerLike,
  property: P,
  span: Span<PropertyMap[P]>,
): Rule {
  const [low, high] = span as readonly [
    number | ReadonlyArray<number>,
    number | ReadonlyArray<number>,
  ];
  return mkRule({
    kind: "within",
    layer: idOf(layer),
    property,
    min: numbers(low),
    max: numbers(high),
  });
}

export function legible(
  options: {
    readonly minContrast?: number;
    readonly layers?: ReadonlyArray<LayerLike>;
    readonly background?: LayerLike;
  } = {},
): Rule {
  const base = {
    kind: "legible",
    minContrast: options.minContrast ?? 4.5,
  } as const;
  const layers =
    options.layers === undefined ? {} : { layers: options.layers.map(idOf) };
  const background =
    options.background === undefined
      ? {}
      : { background: idOf(options.background) };
  return mkRule({ ...base, ...layers, ...background });
}

export function readableSize(
  options: {
    readonly min?: number;
    readonly layers?: ReadonlyArray<LayerLike>;
  } = {},
): Rule {
  const base = { kind: "readableSize", min: options.min ?? 12 } as const;
  const layers =
    options.layers === undefined ? {} : { layers: options.layers.map(idOf) };
  return mkRule({ ...base, ...layers });
}

export function speedLimit(
  layer: LayerLike,
  options: { readonly max: number; readonly over?: number },
): Rule {
  return mkRule({
    kind: "speedLimit",
    layer: idOf(layer),
    max: options.max,
    over: options.over ?? 1 / 60,
  });
}

const call = (name: string, ...args: ReadonlyArray<string | number>): string =>
  `${name}(${args.join(", ")})`;

const edgesIn = (n: Num): ReadonlyArray<string> => {
  if (n.kind === "edge") return [n.layer];
  if (
    n.kind === "add" ||
    n.kind === "sub" ||
    n.kind === "mul" ||
    n.kind === "max"
  )
    return [...edgesIn(n.a), ...edgesIn(n.b)];
  return [];
};

function sameMeasure(a: Num, b: Num): boolean {
  if (a.kind === "edge")
    return b.kind === "edge" && a.layer === b.layer && a.side === b.side;
  if (a.kind === "lit") return b.kind === "lit" && a.value === b.value;
  if (
    (a.kind === "add" ||
      a.kind === "sub" ||
      a.kind === "mul" ||
      a.kind === "max") &&
    (b.kind === "add" ||
      b.kind === "sub" ||
      b.kind === "mul" ||
      b.kind === "max")
  )
    return a.kind === b.kind && sameMeasure(a.a, b.a) && sameMeasure(a.b, b.b);
  return false;
}

function shorthand(n: Num): string | undefined {
  const ids = [...new Set(edgesIn(n))];
  const same = (m: Num) => sameMeasure(m, n);
  if (ids.length === 2 && same(gap(ids[1]!, ids[0]!)))
    return call("gap", ids[1]!, ids[0]!);
  if (ids.length !== 1) return undefined;
  const id = ids[0]!;
  const found = Object.entries({ width, height, centerX, centerY }).find(
    ([, make]) => same(make(id)),
  );
  return found && call(found[0], id);
}

const rank = (n: Num): number => {
  if (n.kind === "add" || n.kind === "sub") return 1;
  return n.kind === "mul" ? 2 : 3;
};

const span = (values: ReadonlyArray<number>): string =>
  values.length === 1 ? `${values[0]}` : `[${values.join(", ")}]`;

export function show(expr: Num | Predicate): string {
  const operand = (n: Num, at: number) =>
    rank(n) < at && shorthand(n) === undefined ? `(${show(n)})` : show(n);
  const clause = (p: Predicate) =>
    ["and", "or", "ruleAnd", "ruleOr", "ruleImplies"].includes(p.kind)
      ? `(${show(p)})`
      : show(p);
  switch (expr.kind) {
    case "lit":
      return `${expr.value}`;
    case "time":
      return "now";
    case "prop":
      return call("prop", expr.layer, expr.channel);
    case "edge":
      return call(expr.side, expr.layer);
    case "world":
      return call(expr.field, expr.layer);
    case "chars":
      return call("chars", expr.layer);
    case "clock":
      return call("clock", expr.id);
    case "add":
    case "sub":
    case "mul":
      return (
        shorthand(expr) ??
        `${operand(expr.a, rank(expr))} ${{ add: "+", sub: "-", mul: "*" }[expr.kind]} ${operand(expr.b, expr.kind === "sub" ? 2 : rank(expr))}`
      );
    case "min":
    case "max":
      return shorthand(expr) ?? call(expr.kind, show(expr.a), show(expr.b));
    case "neg":
      return `-${operand(expr.a, 3)}`;
    case "abs":
    case "sq":
      return call(expr.kind, show(expr.a));
    case "pick":
      return call("pick", show(expr.if), show(expr.then), show(expr.else));
    case "delay":
      return call("delay", expr.by, show(expr.of));
    case "const":
      return `${expr.value}`;
    case "ge":
      return `${show(expr.a)} >= ${show(expr.b)}`;
    case "shown":
    case "has":
      return call(expr.kind, expr.layer);
    case "is":
      return call(
        "is",
        expr.param,
        ...expr.values.map((v) => JSON.stringify(v)),
      );
    case "content":
      return call(
        "says",
        expr.layer,
        ...expr.values.map((v) => JSON.stringify(v)),
      );
    case "contrast":
      return call(
        "contrast",
        expr.text,
        ...(expr.background === undefined ? [] : [expr.background]),
        expr.min,
      );
    case "and":
    case "ruleAnd":
      return expr.of.map(clause).join(" and ");
    case "or":
    case "ruleOr": {
      const [when, then] = expr.of;
      return expr.of.length === 2 && when!.kind === "not"
        ? `${clause(when!.of)} implies ${clause(then!)}`
        : expr.of.map(clause).join(" or ");
    }
    case "not":
      return expr.of.kind === "ge"
        ? `${show(expr.of.a)} < ${show(expr.of.b)}`
        : call("not", show(expr.of));
    case "ruleNot":
      return call("not", show(expr.of));
    case "ruleImplies":
      return `${clause(expr.when)} implies ${clause(expr.then)}`;
    case "apart":
      return call("apart", ...expr.layers);
    case "inside":
      return call("inside", expr.layer, expr.container);
    case "fits": {
      const [px, py] = expr.padding;
      let pad: ReadonlyArray<string | number>;
      if (px === 0 && py === 0) pad = [];
      else if (px === py) pad = [px];
      else pad = [`[${px}, ${py}]`];
      return call("fits", expr.layer, expr.box, ...pad);
    }
    case "onStage":
      return call("onStage", expr.layer);
    case "within":
      return call(
        "within",
        expr.layer,
        expr.property,
        `[${span(expr.min)}, ${span(expr.max)}]`,
      );
    case "legible":
      return call("legible", ...(expr.layers ?? []));
    case "readableSize":
      return call("readableSize", expr.min, ...(expr.layers ?? []));
    case "speedLimit":
      return call("speedLimit", expr.layer, expr.max);
  }
}

export interface Read {
  readonly layer: string;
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
  readonly params: ReadonlyArray<Shifted>;
}

export interface Reads {
  readonly pairs: ReadonlyArray<readonly [layer: string, property: Property]>;
  readonly params: ReadonlyArray<string>;
}

export function referenced(
  ir: SceneIR,
  binding: Binding<unknown>,
  into: Set<string>,
): void {
  switch (binding.kind) {
    case "const":
      return;
    case "keyframes": {
      const driver = rangeDriver(ir, binding.clock);
      if (driver !== undefined) into.add(driver);
      return;
    }
    case "match":
      into.add(binding.param);
      for (const inner of Object.values(binding.cases))
        referenced(ir, inner, into);
      if (binding.default !== undefined) referenced(ir, binding.default, into);
      return;
    case "vec":
      referenced(ir, binding.x, into);
      referenced(ir, binding.y, into);
      return;
    case "add":
      for (const term of binding.terms) referenced(ir, term, into);
      return;
  }
}

const footprints = new WeakMap<SceneIR, WeakMap<object, Footprint>>();

export function footprint(ir: SceneIR, expr: Num | Bool): Footprint {
  let byExpr = footprints.get(ir);
  if (byExpr === undefined) {
    byExpr = new WeakMap<object, Footprint>();
    footprints.set(ir, byExpr);
  }
  const found = byExpr.get(expr);
  if (found !== undefined) return found;
  const props = new Map<string, Read>();
  const clocks = new Map<string, Shifted>();
  const params = new Map<string, Shifted>();
  const read = (layer: string, property: Property, shift: number) => {
    if (own(ir.layers, layer) === undefined)
      throw new Error(`unknown layer ${layer}`);
    props.set(`${layer}\u0000${property}\u0000${shift}`, {
      layer,
      property,
      shift,
    });
  };
  const up = (
    id: string,
    properties: ReadonlyArray<Property>,
    shift: number,
  ) => {
    for (const each of lineage(ir, id))
      for (const property of properties) read(each, property, shift);
  };
  const visibility = (id: string, shift: number) =>
    up(id, ["visible", "opacity"], shift);
  const aperture = (id: string, shift: number) => {
    const layer = own(ir.layers, id);
    if (layer?.kind !== "group" || layer.clip === undefined) return;
    up(id, ["offset", "pivot", "rotate", "scale"], shift);
    if (layer.clip.kind !== "path") read(id, "size", shift);
  };
  const geometry = (id: string, shift: number): void => {
    const layer = own(ir.layers, id);
    if (layer === undefined) throw new Error(`unknown layer ${id}`);
    for (const ancestor of clipsOf(ir, id)) aperture(ancestor, shift);
    if (layer.kind === "group" && layer.clip !== undefined) aperture(id, shift);
    if (isContainer(layer)) {
      for (const child of layer.children) {
        visibility(child, shift);
        geometry(child, shift);
      }
      return;
    }
    up(id, ["offset", "pivot", "rotate", "scale"], shift);
    if (layer.kind === "path") {
      read(id, "segments", shift);
      return;
    }
    if (layer.kind === "text") read(id, "content", shift);
    else read(id, "size", shift);
  };
  const numeric = (n: Num, shift: number): void => {
    switch (n.kind) {
      case "lit":
      case "time":
        return;
      case "prop": {
        const property = channels[n.channel][0];
        const target =
          property === "size" && own(ir.layers, n.layer)?.kind === "text"
            ? "content"
            : property;
        return read(n.layer, target, shift);
      }
      case "edge":
        return geometry(n.layer, shift);
      case "world":
        return n.field === "opacity"
          ? up(n.layer, ["opacity"], shift)
          : up(n.layer, ["rotate", "scale"], shift);
      case "chars":
        return read(n.layer, "content", shift);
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
        return visibility(b.layer, shift);
      case "has":
        return geometry(b.layer, shift);
      case "is":
        params.set(`${b.param}\u0000${shift}`, { id: b.param, shift });
        return;
      case "content":
        return read(b.layer, "content", shift);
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
  const made: Footprint = {
    props: [...props.values()],
    clocks: [...clocks.values()],
    params: [...params.values()],
  };
  byExpr.set(expr, made);
  return made;
}

export function reads(ir: SceneIR, expr: Num | Bool): Reads {
  const { props, clocks, params } = footprint(ir, expr);
  const pairs = new Map<string, readonly [string, Property]>();
  for (const { layer, property } of props)
    pairs.set(`${layer}\u0000${property}`, [layer, property]);
  const found = new Set<string>(params.map((param) => param.id));
  for (const { id } of clocks) {
    const driver = rangeDriver(ir, id);
    if (driver !== undefined) found.add(driver);
  }
  for (const [layer, property] of pairs.values()) {
    const binding = own(ir.bindings, layer)?.[property] as
      | Binding<unknown>
      | undefined;
    if (binding !== undefined) referenced(ir, binding, found);
  }
  return { pairs: [...pairs.values()], params: [...found].sort() };
}
