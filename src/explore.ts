import type { Base } from "./evaluate.ts";
import { own } from "./evaluate.ts";
import type { Binding, SceneIR } from "./ir.ts";

export type Scenario = Base;

interface Relations {
  readonly breaks: ReadonlyMap<string, ReadonlyArray<number>>;
}

const tables = new WeakMap<SceneIR, Relations>();

const bindingsOf = (ir: SceneIR, id: string): ReadonlyArray<Binding<unknown>> =>
  Object.values(own(ir.bindings, id) ?? {}) as ReadonlyArray<Binding<unknown>>;

function relationsOf(ir: SceneIR): Relations {
  const found = tables.get(ir);
  if (found !== undefined) return found;
  const breaks = new Map<string, number[]>();
  const visit = (id: string, binding: Binding<unknown>) => {
    if (binding.kind === "keys") {
      breaks.set(binding.clock, [...(breaks.get(binding.clock) ?? []), ...binding.keys.map((key) => key.at)]);
    } else if (binding.kind === "match") {
      for (const inner of Object.values(binding.cases)) visit(id, inner);
      if (binding.default !== undefined) visit(id, binding.default);
    }
  };
  for (const id of Object.keys(ir.bindings)) for (const binding of bindingsOf(ir, id)) visit(id, binding);
  const made = { breaks };
  tables.set(ir, made);
  return made;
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

const unique = <T>(values: ReadonlyArray<T>): ReadonlyArray<T> => [...new Set(values)];

function settledOptions(ir: SceneIR, id: string): ReadonlyArray<string | number> {
  const input = own(ir.inputs, id);
  if (input === undefined) return [];
  if (input.kind === "choice") return [input.initial, ...input.values.filter((value) => value !== input.initial)];
  const inside = (relationsOf(ir).breaks.get(id) ?? []).filter((at) => at >= input.min && at <= input.max);
  return unique([input.initial, input.min, input.max, ...inside]);
}

const initialOf = (ir: SceneIR, id: string): string | number | undefined => own(ir.inputs, id)?.initial;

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
