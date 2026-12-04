import type { Binding, Clock, Ease, Event, Input, Key, Node, Property, SceneIR, Values } from "../../src/ir.ts";
import { validateIR } from "../../src/validate.ts";
import * as E from "../../src/expr.ts";
import type { Base } from "../../src/evaluate.ts";

export interface Random {
  next(): number;
  between(lo: number, hi: number): number;
  int(lo: number, hi: number): number;
  pick<T>(values: ReadonlyArray<T>): T;
  chance(p: number): boolean;
}

export function random(seed: number): Random {
  let state = seed >>> 0 || 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (lo: number, hi: number) => lo + (hi - lo) * next();
  const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  return { next, between, int, pick: (values) => values[int(0, values.length - 1)]!, chance: (p) => next() < p };
}

export interface Arbitrary {
  readonly ir: SceneIR;
  readonly bases: ReadonlyArray<Base>;
}

const properties: ReadonlyArray<Property> = ["offset", "rotate", "scale", "opacity", "size", "fill", "radius", "strokeWidth", "strokeColor", "visible", "content"];

export function cubicOf(r: Random): Ease {
  return { kind: "cubic", x1: r.between(0, 1), y1: r.between(-0.6, 1.6), x2: r.between(0, 1), y2: r.between(-0.6, 1.6) };
}

const easeOf = (r: Random): Ease => {
  const roll = r.next();
  return roll < 0.35 ? { kind: "linear" } : roll < 0.5 ? { kind: "step" } : cubicOf(r);
};

const round = (n: number) => Math.round(n * 1000) / 1000;

function valueOf<P extends Property>(r: Random, property: P): Values[P] {
  const out = ((): unknown => {
    switch (property) {
      case "offset":
        return [round(r.between(-150, 150)), round(r.between(-150, 150))];
      case "rotate":
        return round(r.between(-360, 720));
      case "scale":
        return [round(r.between(-1.5, 2.5)), round(r.between(0.2, 2.5))];
      case "opacity":
        return r.chance(0.2) ? r.pick([0, 1]) : round(r.between(0, 1));
      case "size":
        return [round(r.between(1, 80)), round(r.between(1, 80))];
      case "fill":
      case "strokeColor":
        return [r.next(), r.next(), r.next(), r.next()].map(round);
      case "radius":
      case "strokeWidth":
        return round(r.between(0, 12));
      case "visible":
        return r.chance(0.7);
      case "content":
        return "abcdefghij".slice(0, r.int(0, 9));
    }
  })();
  return out as Values[P];
}

interface Tables {
  readonly drivers: ReadonlyArray<string>;
  readonly choices: ReadonlyArray<string>;
  readonly inputs: Readonly<Record<string, Input>>;
}

function driverSpan(tables: Tables, driver: string): readonly [number, number] {
  const input = tables.inputs[driver];
  if (input?.kind === "range") return [input.min, input.max];
  return [0, 4];
}

function bindingOf<P extends Property>(r: Random, tables: Tables, property: P, depth: number): Binding<Values[P]> {
  const roll = r.next();
  if (roll < 0.25 || (depth > 2 && roll < 0.6)) return { kind: "const", value: valueOf(r, property) };
  if (roll < 0.7 || tables.choices.length === 0 || depth > 2) {
    const clock = r.pick(tables.drivers);
    const [lo, hi] = driverSpan(tables, clock);
    const count = r.int(1, 4);
    const ats = Array.from({ length: count }, () => round(r.between(lo - 0.5, hi + 0.5))).sort((a, b) => a - b);
    if (count > 2 && r.chance(0.2)) ats[1] = ats[0]!;
    const keys: ReadonlyArray<Key<Values[P]>> = ats.map((at) => ({ at, value: valueOf(r, property), ease: easeOf(r) }));
    return { kind: "keys", clock, keys };
  }
  const input = r.pick(tables.choices);
  const choice = tables.inputs[input];
  const values = choice?.kind === "choice" ? choice.values : [];
  const cases: Record<string, Binding<Values[P]>> = {};
  for (const value of values) if (r.chance(0.75)) cases[value] = bindingOf(r, tables, property, depth + 1);
  return r.chance(0.5) ? { kind: "match", input, cases, default: bindingOf(r, tables, property, depth + 1) } : { kind: "match", input, cases };
}

export function arbitrary(seed: number): Arbitrary {
  const r = random(seed);
  const inputs: Record<string, Input> = {};
  const choiceCount = r.int(1, 3);
  for (let i = 0; i < choiceCount; i++) {
    const values = ["a", "b", "c"].slice(0, r.int(2, 3)).map((v) => `${v}${i}`);
    inputs[`c${i}`] = { kind: "choice", values, initial: r.pick(values), transition: r.chance(0.25) ? 0 : round(r.between(0.2, 1.5)), ease: easeOf(r) };
  }
  const rangeCount = r.int(0, 2);
  for (let i = 0; i < rangeCount; i++) {
    const min = round(r.between(-1, 2));
    const max = round(min + r.between(0.5, 6));
    inputs[`r${i}`] = { kind: "range", min, max, initial: round(r.between(min, max)) };
  }
  const ranges = Object.keys(inputs).filter((id) => inputs[id]!.kind === "range");
  const clocks: Record<string, Clock> = {};
  const clockCount = r.int(0, 4);
  for (let i = 0; i < clockCount; i++) {
    const parent = r.pick(["time", "time", ...Object.keys(clocks), ...ranges]);
    clocks[`k${i}`] = r.chance(0.6)
      ? { kind: "span", parent, start: round(r.between(-1, 3)), duration: r.chance(0.1) ? 0 : round(r.between(0.3, 3)) }
      : { kind: "loop", parent, period: round(r.between(0.3, 2)) };
  }
  const tables: Tables = { drivers: ["time", "time", ...Object.keys(clocks), ...ranges], choices: Object.keys(inputs).filter((id) => inputs[id]!.kind === "choice"), inputs };
  const nodes: Record<string, Node> = {};
  let count = 0;
  const grow = (depth: number): string => {
    const id = `n${count++}`;
    if (depth < 3 && r.chance(depth === 0 ? 1 : 0.35)) {
      const children = Array.from({ length: r.int(1, 3) }, () => grow(depth + 1));
      nodes[id] = { kind: "group", children };
      return id;
    }
    const roll = r.next();
    nodes[id] =
      roll < 0.4
        ? { kind: "rect" }
        : roll < 0.6
          ? { kind: "ellipse" }
          : roll < 0.85
            ? { kind: "text", font: "sans", fontSize: r.int(8, 24), weight: 400 }
            : { kind: "path", points: [[0, 0], [round(r.between(-20, 20)), round(r.between(-20, 20))], [10, 5]], closed: r.chance(0.5) };
    return id;
  };
  const root = grow(0);
  const bindings: Record<string, Record<string, Binding<unknown>>> = {};
  for (const [id, node] of Object.entries(nodes)) {
    const own: Record<string, Binding<unknown>> = {};
    for (const property of properties) {
      if (node.kind === "group" && !["offset", "rotate", "scale", "opacity", "visible"].includes(property)) continue;
      if (property === "content" && node.kind !== "text") continue;
      if (property === "size" && node.kind === "text" && r.chance(0.7)) continue;
      if (r.chance(node.kind === "text" && property === "content" ? 0.9 : 0.55)) own[property] = bindingOf(r, tables, property, 0) as Binding<unknown>;
    }
    bindings[id] = own;
  }
  const ir: SceneIR = { size: [400, 300], duration: round(r.between(1, 5)), root, nodes, bindings: bindings as SceneIR["bindings"], clocks, inputs };
  const issues = validateIR(ir);
  if (issues.length > 0) throw new Error(`arbitrary scene ${seed} is invalid: ${JSON.stringify(issues)}`);
  const bases = Array.from({ length: 4 }, (_, i): Base => {
    const settled: Record<string, string | number> = {};
    for (const [id, input] of Object.entries(inputs)) {
      if (i === 0 || r.chance(0.5)) continue;
      settled[id] = input.kind === "choice" ? r.pick(input.values) : round(r.between(input.min - 1, input.max + 1));
    }
    const events: Event[] = [];
    const eventCount = i === 0 ? 0 : r.int(1, 5);
    for (let j = 0; j < eventCount; j++) {
      const id = r.pick(Object.keys(inputs));
      const input = inputs[id]!;
      const at = r.chance(0.15) ? 0 : round(r.between(0, 3));
      if (input.kind === "choice") {
        events.push({ kind: "choose", at, input: id, value: r.pick(input.values) });
        if (input.transition > 0 && r.chance(0.5)) events.push({ kind: "choose", at: round(at + r.between(0, input.transition)), input: id, value: r.pick(input.values) });
        if (r.chance(0.1)) events.push({ kind: "choose", at, input: id, value: r.pick(input.values) });
      } else events.push({ kind: "set", at, input: id, value: round(r.between(input.min - 1, input.max + 1)) });
    }
    return { inputs: settled, events: r.chance(0.5) ? events : events.toReversed() };
  });
  return { ir, bases };
}

export function nodeExpr(r: Random, ir: SceneIR, slack: number, delays = true): E.Bool {
  const ids = Object.keys(ir.nodes);
  const texts = ids.filter((id) => ir.nodes[id]!.kind === "text");
  const clocks = Object.keys(ir.clocks);
  const choices = Object.keys(ir.inputs).filter((id) => ir.inputs[id]!.kind === "choice");
  const node = () => r.pick(ids);
  const channels: ReadonlyArray<E.Channel> = ["rotate", "opacity", "offset.x", "offset.y", "scale.x", "size.w", "fill.a", "radius"];
  const numeric = (depth: number): E.Num => {
    const roll = r.next();
    if (depth > 2 || roll < 0.15) return r.chance(0.5) ? E.lit(Math.round(r.between(-200, 400))) : E.prop(node(), r.pick(channels));
    if (roll < 0.4) return r.pick([E.left, E.right, E.top, E.bottom, E.centerX, E.centerY, E.width, E.height])(node());
    if (roll < 0.5) return E.gap(node(), node());
    if (roll < 0.55) return E.opacity(node());
    if (roll < 0.6) return E.scaleX(node());
    if (roll < 0.63) return E.now;
    if (roll < 0.66 && texts.length > 0) return E.chars(r.pick(texts));
    if (roll < 0.7 && clocks.length > 0) return E.clock(r.pick(clocks));
    if (roll < 0.78 && delays) return E.delay(r.pick([1 / 60, 0.1, 0.5]), numeric(depth + 1));
    if (roll < 0.82) return E.pick(logical(depth + 1), numeric(depth + 1), numeric(depth + 1));
    if (roll < 0.86) return r.pick([E.abs, E.sq, E.neg])(numeric(depth + 1));
    return r.pick([E.add, E.sub, E.min, E.max])(numeric(depth + 1), numeric(depth + 1));
  };
  const logical = (depth: number): E.Bool => {
    const roll = r.next();
    if (depth > 1 || roll < 0.45) {
      const atom = r.next();
      if (atom < 0.6) return E.ge(numeric(depth + 1), numeric(depth + 1), slack);
      if (atom < 0.75) return E.shown(node());
      if (atom < 0.82) return E.has(node());
      if (atom < 0.9 && choices.length > 0) {
        const id = r.pick(choices);
        const input = ir.inputs[id]!;
        return E.is(id, ...(input.kind === "choice" ? [r.pick(input.values)] : []));
      }
      if (texts.length > 0) return E.contrast(r.pick(texts), { min: r.pick([1.2, 2, 4.5]), slack });
      return E.shown(node());
    }
    if (roll < 0.65) return E.and(logical(depth + 1), logical(depth + 1));
    if (roll < 0.85) return E.or(logical(depth + 1), logical(depth + 1));
    return E.not(logical(depth + 1));
  };
  return logical(0);
}
