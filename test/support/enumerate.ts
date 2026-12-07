import { reads, type Predicate } from "../../src/ast.ts";
import { own, type Base } from "../../src/evaluate.ts";
import type { Binding, SceneIR, Trace } from "../../src/ir.ts";
import { motionOf } from "../../src/motion.ts";
import { lower } from "../../src/rules.ts";
import { holdsAt, solve } from "../../src/solve.ts";
import { traceView } from "../../src/view.ts";

export type Scenario = Base;

const breaksOf = (ir: SceneIR): ReadonlyMap<string, ReadonlyArray<number>> => {
  const breaks = new Map<string, number[]>();
  const visit = (binding: Binding<unknown>) => {
    if (binding.kind === "keys") {
      breaks.set(binding.clock, [...(breaks.get(binding.clock) ?? []), ...binding.keys.map((key) => key.at)]);
    } else if (binding.kind === "match") {
      for (const inner of Object.values(binding.cases)) visit(inner);
      if (binding.default !== undefined) visit(binding.default);
    }
  };
  for (const bindings of Object.values(ir.bindings)) {
    for (const binding of Object.values(bindings)) visit(binding as Binding<unknown>);
  }
  return breaks;
};

const unique = <T>(values: ReadonlyArray<T>): ReadonlyArray<T> => [...new Set(values)];

function settledOptions(ir: SceneIR, breaks: ReadonlyMap<string, ReadonlyArray<number>>, id: string): ReadonlyArray<string | number> {
  const input = own(ir.inputs, id);
  if (input === undefined) return [];
  if (input.kind === "choice") return [input.initial, ...input.values.filter((value) => value !== input.initial)];
  const inside = (breaks.get(id) ?? []).filter((at) => at >= input.min && at <= input.max);
  return unique([input.initial, input.min, input.max, ...inside]);
}

const initialOf = (ir: SceneIR, id: string): string | number | undefined => own(ir.inputs, id)?.initial;

const differing = (ir: SceneIR, inputs: Readonly<Record<string, string | number>>): number =>
  Object.entries(inputs).filter(([id, value]) => initialOf(ir, id) !== value).length;

export function scenarios(ir: SceneIR, deps: ReadonlySet<string>): ReadonlyArray<Scenario> {
  const breaks = breaksOf(ir);
  const ids = [...deps].filter((id) => own(ir.inputs, id) !== undefined).sort();
  const settled = ids.reduce<ReadonlyArray<Record<string, string | number>>>(
    (combos, id) => combos.flatMap((combo) => settledOptions(ir, breaks, id).map((value) => ({ ...combo, [id]: value }))),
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

export type Enumerated = { readonly status: "pass" } | { readonly status: "fail"; readonly trace: Trace } | { readonly status: "unknown" };

export function enumerate(ir: SceneIR, pred: Predicate): Enumerated {
  let unknown = false;
  for (const obligation of lower(ir, pred)) {
    const { holds } = obligation;
    for (const scenario of scenarios(ir, new Set(reads(ir, holds).inputs))) {
      const timeline = motionOf(ir).timeline(scenario);
      const solved = solve(traceView(timeline), holds, 0, timeline.until);
      for (const span of solved.fails) {
        const time = (span.from + span.to) / 2;
        if (!holdsAt(timeline.frame(time), holds)) return { status: "fail", trace: { time, inputs: scenario.inputs, events: scenario.events } };
      }
      if (!solved.complete) unknown = true;
    }
  }
  return unknown ? { status: "unknown" } : { status: "pass" };
}
