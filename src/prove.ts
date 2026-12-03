import { reads, type Bool } from "./expr.ts";
import { horizon } from "./evaluate.ts";
import { scenarios } from "./explore.ts";
import type { SceneIR, Trace } from "./ir.ts";
import { motionOf } from "./motion.ts";
import { lower, nodesOf, type CheckSpec, type Obligation, type SpecOf } from "./rules.ts";
import { horizonOf, initialRegion, refine, regionView, variants, witness, type ChoiceState, type Origin, type Region } from "./region.ts";
import { holdsAt, solve, type Solved } from "./solve.ts";
import { sweep } from "./sweep.ts";
import type { Check, Coverage, Frame, Head, Interval, Outcome, Report, Scene, Severity, Violation } from "./types.ts";
import { traceView } from "./view.ts";

export {
  abs,
  add,
  and,
  between,
  bool,
  bottom,
  centerX,
  centerY,
  chars,
  clock,
  contrast,
  delay,
  gap,
  ge,
  gt,
  has,
  height,
  iff,
  implies,
  is,
  le,
  left,
  lit,
  lt,
  max,
  min,
  mul,
  neg,
  not,
  now,
  opacity,
  or,
  pick,
  prop,
  right,
  says,
  scaleX,
  scaleY,
  shown,
  sq,
  sub,
  top,
  width,
} from "./expr.ts";
export type { Bool, Channel, Num, NumLike } from "./expr.ts";
export { always, apart, inside, legible, onStage, overlaps, readableSize, sampled, speedLimit, within, type Span } from "./rules.ts";
export type { CheckSpec } from "./rules.ts";
export type { Check, Counterexample, Coverage, Guarantee, Interval, Outcome, Report, Severity, Violation } from "./types.ts";

export function check(label: string, spec: CheckSpec, options?: { readonly severity?: Severity }): Check {
  return { label, severity: options?.severity ?? "error", spec };
}

type Body = Outcome extends infer O ? (O extends Head ? Omit<O, keyof Head> : never) : never;

type Found =
  | { readonly status: "pass"; readonly scope: Coverage }
  | { readonly status: "unknown"; readonly message: string }
  | { readonly status: "fail"; readonly violation: Violation; readonly trace: Trace; readonly solved: Solved };

const frameAt = (ir: SceneIR, trace: Trace): Frame => motionOf(ir).timeline({ inputs: trace.inputs, events: trace.events }).frame(trace.time);

const candidates = 8;

const regionCap = 2e4;

const overlap = 2;

const tries = 4;

const concretised = 16;

const replays = 48;

const replayBudget = 2e4;

const cellBudget = 2e5;

const regionBudget = 2e4;

function witnesses(fails: ReadonlyArray<Interval>): ReadonlyArray<number> {
  const ranked = fails.toSorted((a, b) => b.to - b.from - (a.to - a.from));
  const longest = ranked[0];
  const middles = ranked.slice(0, candidates).map(({ from, to }) => (from + to) / 2);
  const extra = longest === undefined || longest.to === longest.from ? [] : [0.25, 0.75, 0.125, 0.875].map((u) => longest.from + (longest.to - longest.from) * u);
  return [...middles, ...extra];
}

function concrete(ir: SceneIR, obligation: Obligation, trace: Trace, end: number): Found | undefined {
  const { holds } = obligation;
  const base = { inputs: trace.inputs, events: trace.events };
  const timeline = motionOf(ir).timeline(base, Math.max(horizon(ir, trace.events), end));
  const solved = solve(traceView(timeline), holds, 0, timeline.until, { budget: replayBudget });
  const times = [trace.time, ...witnesses(solved.fails)];
  for (const time of times) {
    const frame = timeline.frame(time);
    if (holdsAt(frame, holds)) continue;
    return { status: "fail", violation: obligation.explain(frame), trace: { ...trace, time }, solved };
  }
  return undefined;
}

function choose(ir: SceneIR, region: Region, blame: ReadonlyMap<string, number>, inputs: ReadonlyArray<string>): ReadonlyArray<Region> | undefined {
  const finite = [...blame].filter(([, weight]) => Number.isFinite(weight)).sort((a, b) => b[1] - a[1]);
  const hard = [...blame].filter(([, weight]) => !Number.isFinite(weight)).map(([dim]) => dim);
  let remaining = finite.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [dim, weight] of finite) {
    const made = refine(ir, region, dim, overlap);
    if (made !== undefined) return made;
    if (hard.length === 0 && weight >= remaining / 2) return undefined;
    remaining -= weight;
  }
  for (const dim of hard) {
    const made = refine(ir, region, dim, overlap);
    if (made !== undefined) return made;
  }
  if (blame.size > 0) return undefined;
  for (const id of inputs) {
    const made = refine(ir, region, `input:${id}`, overlap, true);
    if (made !== undefined) return made;
  }
  return undefined;
}

function complexity(region: Region): number {
  let count = 0;
  for (const state of Object.values(region.choices)) {
    for (let at: ChoiceState | Origin = state; at.kind === "moving"; at = at.from) count++;
  }
  return count;
}

function discharge(ir: SceneIR, obligation: Obligation): Found {
  const { holds } = obligation;
  const inputs = reads(ir, holds).inputs;
  const end = horizonOf(ir, inputs);
  const motion = motionOf(ir);
  type Item = { readonly region: Region; readonly spans: ReadonlyArray<Interval> };
  const levels: Item[][] = [[{ region: initialRegion(ir, inputs), spans: [{ from: 0, to: end }] }]];
  const next = (): Item | undefined => {
    for (const level of levels) if (level.length > 0) return level.pop();
    return undefined;
  };
  let regions = 0;
  let terminals = 0;
  let spent = 0;
  let replayed = 0;
  const attempt = (trace: Trace): Found | undefined => (replayed++ < replays ? concrete(ir, obligation, trace, end) : undefined);
  let bounded = false;
  for (let item = next(); item !== undefined; item = next()) {
    const { region, spans } = item;
    if (++regions > regionCap) return { status: "unknown", message: `undecided after splitting inputs into ${regionCap} regions` };
    const view = regionView(motion, region);
    const fails: Interval[] = [];
    const open: Interval[] = [];
    const blame = new Map<string, number>();
    for (const span of spans) {
      const solved = solve(view, holds, span.from, span.to, { budget: regionBudget });
      spent += solved.cells;
      fails.push(...solved.fails);
      open.push(...solved.unknown);
      for (const [dim, weight] of solved.blame) blame.set(dim, (blame.get(dim) ?? 0) + weight);
    }
    if (spent > cellBudget) return { status: "unknown", message: `undecided after ${spent} solver cells over ${regions} regions` };
    if (fails.length > 0) {
      for (const time of witnesses(fails)) {
        const found = attempt(witness(ir, region, time));
        if (found !== undefined) return found;
      }
      open.push(...fails);
    }
    if (open.length === 0) continue;
    for (const { from, to } of open.toSorted((a, b) => b.to - b.from - (a.to - a.from)).slice(0, 2)) {
      const trace = witness(ir, region, (from + to) / 2);
      if (holdsAt(frameAt(ir, trace), holds)) continue;
      const found = attempt(trace);
      if (found !== undefined) return found;
    }
    const children = choose(ir, region, blame, inputs);
    if (children === undefined) {
      if (terminals++ < concretised) {
        for (const time of witnesses(open).slice(0, tries)) {
          for (const trace of variants(ir, region, time, tries * 2)) {
            const found = attempt(trace);
            if (found !== undefined) return found;
          }
        }
      }
      bounded = true;
      continue;
    }
    const sorted = open.toSorted((a, b) => a.from - b.from);
    for (const child of children.toReversed()) {
      const level = complexity(child);
      while (levels.length <= level) levels.push([]);
      levels[level]!.push({ region: child, spans: sorted });
    }
  }
  return { status: "pass", scope: bounded ? "bounded" : "all" };
}

function proved(ir: SceneIR, spec: Exclude<CheckSpec, SpecOf<"sampled">>): readonly [Body, ReadonlyArray<string>?] {
  let unknown: string | undefined;
  let bounded = false;
  for (const obligation of lower(ir, spec)) {
    const found = discharge(ir, obligation);
    if (found.status === "fail") {
      const { violation, trace, solved } = found;
      const body: Body = {
        status: "fail",
        guarantee: "proved",
        message: violation.message,
        ...(violation.data === undefined ? {} : { data: violation.data }),
        counterexample: { trace, during: solved.fails, precision: solved.precision },
      };
      return [body, violation.nodes ?? obligation.nodes];
    }
    if (found.status === "unknown") unknown ??= found.message;
    else if (found.scope === "bounded") bounded = true;
  }
  if (unknown !== undefined) return [{ status: "unknown", message: unknown }];
  return [bounded ? { status: "pass", guarantee: "proved", scope: "bounded", overlap } : { status: "pass", guarantee: "proved", scope: "all" }];
}

function sampledBody(ir: SceneIR, spec: SpecOf<"sampled">): Body {
  const fails = (frame: Frame) => !spec.test(frame);
  for (const scenario of scenarios(ir, new Set(spec.inputs ?? Object.keys(ir.inputs)))) {
    const during = sweep(ir, scenario, fails);
    if (during.length === 0) continue;
    const trace = witnesses(during)
      .map((time): Trace => ({ time, inputs: scenario.inputs, events: scenario.events }))
      .find((each) => fails(frameAt(ir, each)));
    if (trace === undefined) continue;
    return { status: "fail", guarantee: "sampled", message: "predicate is false", counterexample: { trace, during, precision: Infinity } };
  }
  return { status: "pass", guarantee: "sampled", scope: "bounded" };
}

function run(ir: SceneIR, item: Check): Outcome {
  const { label, severity, spec } = item;
  const head: Head = { label, kind: spec.kind, severity, nodes: nodesOf(spec) };
  try {
    const [body, nodes = head.nodes] = spec.kind === "sampled" ? [sampledBody(ir, spec)] : proved(ir, spec);
    return { ...head, nodes, ...body };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ...head, status: "fail", guarantee: spec.kind === "sampled" ? "sampled" : "proved", message };
  }
}

function violationIn(ir: SceneIR, spec: CheckSpec, frame: Frame): Violation | undefined {
  if (spec.kind === "sampled") return spec.test(frame) ? undefined : { message: "predicate is false" };
  for (const obligation of lower(ir, spec)) if (!holdsAt(frame, obligation.holds)) return obligation.explain(frame);
  return undefined;
}

export function violationAt(scene: Scene, check: Check, trace: Trace): Violation | undefined {
  return violationIn(scene.ir, check.spec, frameAt(scene.ir, trace));
}

export function prove(scene: Scene, extra: ReadonlyArray<Check> = []): Report {
  const outcomes = [...scene.checks, ...extra].map((item) => run(scene.ir, item));
  const ok = !outcomes.some((o) => o.severity === "error" && o.status !== "pass");
  const allProved = outcomes.every((o) => o.status !== "unknown" && o.guarantee === "proved" && (o.status !== "pass" || o.scope === "all"));
  return { ok, proved: allProved, outcomes };
}
