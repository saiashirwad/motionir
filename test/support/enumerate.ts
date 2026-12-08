import { reads, type Predicate } from "../../packages/motionir/src/ast.ts";
import { own, type Base } from "../../packages/motionir/src/evaluate.ts";
import type {
  Binding,
  SceneIR,
  Trace,
} from "../../packages/motionir/src/ir.ts";
import { motionOf } from "../../packages/motionir/src/motion.ts";
import { lower } from "../../packages/motionir/src/rules.ts";
import { holdsAt, solve } from "../../packages/motionir/src/solve.ts";
import { traceView } from "../../packages/motionir/src/view.ts";

export type Scenario = Base;

const breaksOf = (ir: SceneIR): ReadonlyMap<string, ReadonlyArray<number>> => {
  const breaks = new Map<string, number[]>();
  const visit = (binding: Binding<unknown>) => {
    if (binding.kind === "keyframes") {
      breaks.set(binding.clock, [
        ...(breaks.get(binding.clock) ?? []),
        ...binding.keyframes.map((key) => key.at),
      ]);
    } else if (binding.kind === "match") {
      for (const inner of Object.values(binding.cases)) visit(inner);
      if (binding.default !== undefined) visit(binding.default);
    }
  };
  for (const bindings of Object.values(ir.bindings)) {
    for (const binding of Object.values(bindings))
      visit(binding as Binding<unknown>);
  }
  return breaks;
};

const unique = <T>(values: ReadonlyArray<T>): ReadonlyArray<T> => [
  ...new Set(values),
];

function settledOptions(
  ir: SceneIR,
  breaks: ReadonlyMap<string, ReadonlyArray<number>>,
  id: string,
): ReadonlyArray<string | number> {
  const param = own(ir.params, id);
  if (param === undefined) return [];
  if (param.kind === "choice")
    return [
      param.initial,
      ...param.values.filter((value) => value !== param.initial),
    ];
  const inside = (breaks.get(id) ?? []).filter(
    (at) => at >= param.min && at <= param.max,
  );
  return unique([param.initial, param.min, param.max, ...inside]);
}

const initialOf = (ir: SceneIR, id: string): string | number | undefined =>
  own(ir.params, id)?.initial;

const differing = (
  ir: SceneIR,
  params: Readonly<Record<string, string | number>>,
): number =>
  Object.entries(params).filter(([id, value]) => initialOf(ir, id) !== value)
    .length;

export function scenarios(
  ir: SceneIR,
  deps: ReadonlySet<string>,
): ReadonlyArray<Scenario> {
  const breaks = breaksOf(ir);
  const ids = [...deps].filter((id) => own(ir.params, id) !== undefined).sort();
  const settled = ids.reduce<ReadonlyArray<Record<string, string | number>>>(
    (combos, id) =>
      combos.flatMap((combo) =>
        settledOptions(ir, breaks, id).map((value) => ({
          ...combo,
          [id]: value,
        })),
      ),
    [{}],
  );
  const moving = settled.flatMap((params): ReadonlyArray<Scenario> =>
    ids.flatMap((id) => {
      const param = own(ir.params, id);
      if (param?.kind !== "choice" || param.transition <= 0) return [];
      const current = params[id];
      return param.values
        .filter((value) => value !== current)
        .flatMap((value): ReadonlyArray<Scenario> => {
          const start = { kind: "choose", at: 0, param: id, value } as const;
          const single = { params, events: [start] };
          if (typeof current !== "string") return [single];
          const back = {
            kind: "choose",
            at: param.transition / 2,
            param: id,
            value: current,
          } as const;
          return [single, { params, events: [start, back] }];
        });
    }),
  );
  const all: ReadonlyArray<Scenario> = [
    ...settled.map((params) => ({ params, events: [] })),
    ...moving,
  ];
  const cost = (s: Scenario) =>
    s.events.length * 1000 + differing(ir, s.params);
  return all
    .map((s, i) => [s, i] as const)
    .sort(([a, i], [b, j]) => cost(a) - cost(b) || i - j)
    .map(([s]) => s);
}

export type Enumerated =
  | { readonly status: "pass" }
  | { readonly status: "fail"; readonly trace: Trace }
  | { readonly status: "unknown" };

export function enumerate(ir: SceneIR, pred: Predicate): Enumerated {
  let unknown = false;
  for (const obligation of lower(ir, pred)) {
    const { holds } = obligation;
    for (const scenario of scenarios(ir, new Set(reads(ir, holds).params))) {
      const timeline = motionOf(ir).timeline(scenario);
      const solved = solve(traceView(timeline), holds, 0, timeline.until);
      for (const span of solved.fails) {
        const time = (span.from + span.to) / 2;
        if (!holdsAt(timeline.frame(time), holds))
          return {
            status: "fail",
            trace: { time, params: scenario.params, events: scenario.events },
          };
      }
      if (!solved.complete) unknown = true;
    }
  }
  return unknown ? { status: "unknown" } : { status: "pass" };
}
