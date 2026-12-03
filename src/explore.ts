import type { Base } from "./evaluate.ts";
import { own } from "./evaluate.ts";
import type { Binding, SceneIR } from "./ir.ts";

export type Scenario = Base;

interface Relations {
  readonly parents: ReadonlyMap<string, string>;
  readonly breaks: ReadonlyMap<string, ReadonlyArray<number>>;
  readonly keyed: ReadonlySet<string>;
}

const tables = new WeakMap<SceneIR, Relations>();

const bindingsOf = (ir: SceneIR, id: string): ReadonlyArray<Binding<unknown>> =>
  Object.values(own(ir.bindings, id) ?? {}) as ReadonlyArray<Binding<unknown>>;

const hasKeys = (binding: Binding<unknown>): boolean =>
  binding.kind === "keys" || (binding.kind === "match" && (Object.values(binding.cases).some(hasKeys) || (binding.default !== undefined && hasKeys(binding.default))));

function relationsOf(ir: SceneIR): Relations {
  const found = tables.get(ir);
  if (found !== undefined) return found;
  const parents = new Map<string, string>();
  for (const [id, node] of Object.entries(ir.nodes)) if (node.kind === "group") for (const child of node.children) parents.set(child, id);
  const breaks = new Map<string, number[]>();
  const keyed = new Set<string>();
  const visit = (id: string, binding: Binding<unknown>) => {
    if (binding.kind === "keys") {
      keyed.add(id);
      breaks.set(binding.clock, [...(breaks.get(binding.clock) ?? []), ...binding.keys.map((key) => key.at)]);
    } else if (binding.kind === "match") {
      for (const inner of Object.values(binding.cases)) visit(id, inner);
      if (binding.default !== undefined) visit(id, binding.default);
    }
  };
  for (const id of Object.keys(ir.bindings)) for (const binding of bindingsOf(ir, id)) visit(id, binding);
  const made = { parents, breaks, keyed };
  tables.set(ir, made);
  return made;
}

export function steady(ir: SceneIR, nodes: Iterable<string>): boolean {
  const { keyed } = relationsOf(ir);
  return !Array.from(nodes).some((id) => keyed.has(id));
}

function rangeDriver(ir: SceneIR, id: string): string | undefined {
  let current = id;
  for (let i = 0; i <= Object.keys(ir.clocks).length; i++) {
    if (own(ir.inputs, current)?.kind === "range") return current;
    const clock = own(ir.clocks, current);
    if (clock === undefined) return undefined;
    current = clock.parent;
  }
  return undefined;
}

function referenced(ir: SceneIR, binding: Binding<unknown>, into: Set<string>): void {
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

function ancestry(ir: SceneIR, id: string, into: Set<string>): void {
  const { parents } = relationsOf(ir);
  for (let up: string | undefined = id; up !== undefined; up = parents.get(up)) into.add(up);
}

function descent(ir: SceneIR, id: string, into: Set<string>): void {
  into.add(id);
  const found = own(ir.nodes, id);
  if (found?.kind === "group") found.children.forEach((child) => descent(ir, child, into));
}

export function dependencies(ir: SceneIR, nodes: Iterable<string>, direct: Iterable<string>, seeds: Iterable<string>): ReadonlySet<string> {
  const closure = new Set<string>();
  for (const id of nodes) if (own(ir.nodes, id) !== undefined) ancestry(ir, id, closure);
  for (const id of seeds) if (own(ir.nodes, id) !== undefined) descent(ir, id, closure);
  const found = new Set<string>(direct);
  for (const id of closure) for (const binding of bindingsOf(ir, id)) referenced(ir, binding, found);
  return found;
}

const unique = <T>(values: ReadonlyArray<T>): ReadonlyArray<T> => [...new Set(values)];

function settledOptions(ir: SceneIR, id: string): ReadonlyArray<string | number> {
  const input = own(ir.inputs, id);
  if (input === undefined) return [];
  if (input.kind === "choice") return [input.initial, ...input.values.filter((value) => value !== input.initial)];
  const inside = (relationsOf(ir).breaks.get(id) ?? []).filter((at) => at >= input.min && at <= input.max);
  return unique([input.initial, input.min, input.max, ...inside]);
}

export const initialOf = (ir: SceneIR, id: string): string | number | undefined => own(ir.inputs, id)?.initial;

const differing = (ir: SceneIR, inputs: Readonly<Record<string, string | number>>): number =>
  Object.entries(inputs).filter(([id, value]) => initialOf(ir, id) !== value).length;

export function scenarios(ir: SceneIR, deps: ReadonlySet<string>): ReadonlyArray<Scenario> {
  const ids = [...deps].filter((id) => own(ir.inputs, id) !== undefined).sort();
  const settled = ids.reduce<ReadonlyArray<Record<string, string | number>>>(
    (combos, id) => combos.flatMap((combo) => settledOptions(ir, id).map((value) => ({ ...combo, [id]: value }))),
    [{}],
  );
  const moving = settled.flatMap((inputs): ReadonlyArray<Scenario> =>
    ids.flatMap((id) => {
      const input = own(ir.inputs, id);
      if (input?.kind !== "choice" || input.transition <= 0) return [];
      const current = inputs[id];
      return input.values
        .filter((value) => value !== current)
        .flatMap((value): ReadonlyArray<Scenario> => {
          const start = { kind: "choose", at: 0, input: id, value } as const;
          const single = { inputs, events: [start] };
          if (typeof current !== "string") return [single];
          const back = { kind: "choose", at: input.transition / 2, input: id, value: current } as const;
          return [single, { inputs, events: [start, back] }];
        });
    }),
  );
  const all: ReadonlyArray<Scenario> = [...settled.map((inputs) => ({ inputs, events: [] })), ...moving];
  const cost = (s: Scenario) => s.events.length * 1000 + differing(ir, s.inputs);
  return all
    .map((s, i) => [s, i] as const)
    .sort(([a, i], [b, j]) => cost(a) - cost(b) || i - j)
    .map(([s]) => s);
}
