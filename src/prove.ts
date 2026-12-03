import { horizon } from "./evaluate.ts";
import { dependencies, initialOf, scenarios, steady, type Scenario } from "./explore.ts";
import { frameOf, type Tracker } from "./frame.ts";
import { sweep } from "./sweep.ts";
import type { SceneIR } from "./ir.ts";
import type { Check, CheckSpec, Outcome, Report, Scene, Severity, Violation, Interval } from "./types.ts";

export { always, apart, inside, legible, onStage, readableSize, speedLimit, within } from "./checks.ts";
export type { Check, CheckSpec, Counterexample, Interval, Outcome, Report, Severity, Violation } from "./types.ts";

const pure = new Set(["apart", "inside", "onStage", "within", "legible", "readableSize", "speedLimit"]);

export function check(label: string, spec: CheckSpec, options?: { readonly severity?: Severity }): Check {
  return { label, severity: options?.severity ?? "error", spec };
}

const same = (ir: SceneIR, reads: ReadonlySet<string>, a: Scenario, b: Scenario): boolean =>
  [...reads].every((id) => (a.inputs[id] ?? initialOf(ir, id)) === (b.inputs[id] ?? initialOf(ir, id)));

interface Solved {
  readonly during: ReadonlyArray<Interval>;
  readonly violation: (time: number) => Violation | undefined;
  readonly reads: ReadonlySet<string>;
}

function explore(ir: SceneIR, spec: CheckSpec): Outcome | { readonly ok: true; readonly nodes: ReadonlyArray<string> } {
  const nodes = new Set(spec.nodes);
  const inputs = new Set<string>();
  const track: Tracker = { node: (id) => void nodes.add(id), input: (id) => void inputs.add(id) };
  const solved = new Map<string, ReadonlyArray<readonly [Scenario, Solved]>>();

  const solve = (s: Scenario): Solved => {
    const reads = new Set<string>();
    const local: Tracker = { node: track.node, input: (id) => (reads.add(id), track.input(id)) };
    const memo = new Map<number, Violation | undefined>();
    const violation = (time: number): Violation | undefined => {
      if (!memo.has(time)) memo.set(time, spec.test(frameOf(ir, { ...s, time }, local)));
      return memo.get(time);
    };
    const end = horizon(ir, s.events);
    const first = violation(0);
    const flat = end === 0 || (s.events.length === 0 && pure.has(spec.kind) && steady(ir, nodes));
    const during: ReadonlyArray<Interval> = flat
      ? first === undefined
        ? []
        : [{ from: 0, to: end }]
      : sweep(ir, s, (f) => violation(f.time) !== undefined, end);
    return { during, violation, reads };
  };

  let deps = dependencies(ir, nodes, inputs, spec.nodes);
  for (;;) {
    let grown = false;
    for (const s of scenarios(ir, deps)) {
      const key = JSON.stringify(s.events);
      const earlier = solved.get(key) ?? [];
      if (earlier.some(([before, done]) => same(ir, done.reads, before, s))) continue;
      const found = solve(s);
      solved.set(key, [...earlier, [s, found]]);
      if (found.during.length > 0) return failure(ir, spec, s, found, [...deps]);
      const next = dependencies(ir, nodes, inputs, spec.nodes);
      if (next.size > deps.size) {
        deps = next;
        grown = true;
        break;
      }
    }
    if (!grown) return { ok: true, nodes: spec.nodes };
  }
}

function failure(ir: SceneIR, spec: CheckSpec, s: Scenario, found: Solved, deps: ReadonlyArray<string>): Outcome {
  const first = found.during[0]!;
  const time = (first.from + first.to) / 2;
  const violation = found.violation(time) ?? found.violation(first.from) ?? { message: "check failed" };
  const inputs = Object.fromEntries(
    deps.filter((id) => s.inputs[id] !== undefined).sort().map((id) => [id, s.inputs[id]!]),
  );
  const outcome: Outcome = {
    status: "fail",
    label: "",
    kind: spec.kind,
    severity: "error",
    nodes: violation.nodes ?? spec.nodes,
    message: violation.message,
    ...(violation.data === undefined ? {} : { data: violation.data }),
    counterexample: { trace: { time, inputs, events: s.events }, during: found.during },
  };
  return outcome;
}

function run(ir: SceneIR, item: Check): Outcome {
  const { label, severity, spec } = item;
  const head = { label, kind: spec.kind, severity };
  try {
    const result = explore(ir, spec);
    if ("ok" in result) return { status: "pass", ...head, nodes: result.nodes };
    return { ...result, ...head } as Outcome;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: "fail", ...head, nodes: spec.nodes, message };
  }
}

export function prove(scene: Scene, extra: ReadonlyArray<Check> = []): Report {
  const outcomes = [...scene.checks, ...extra].map((item) => run(scene.ir, item));
  return { ok: !outcomes.some((o) => o.status === "fail" && o.severity === "error"), outcomes };
}
