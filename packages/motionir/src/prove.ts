import { reads, type Predicate } from "./ast.ts";
import { caller } from "./caller.ts";
import { horizon } from "./evaluate.ts";
import type { SceneIR, Trace } from "./ir.ts";
import { motionOf, type Motion } from "./motion.ts";
import {
  horizonOf,
  initialRegion,
  refine,
  regionView,
  variants,
  witness,
  type ChoiceState,
  type Origin,
  type Region,
} from "./region.ts";
import {
  kindOf,
  layersIn,
  lower,
  type Explanation,
  type Obligation,
} from "./rules.ts";
import { holdsAt, solve, type Solved } from "./solve.ts";
import {
  irOf,
  type Check,
  type Coverage,
  type FrameBase,
  type Head,
  type Interval,
  type Outcome,
  type Report,
  type SceneLike,
  type Severity,
} from "./types.ts";
import { traceView } from "./view.ts";

export type {
  Check,
  Counterexample,
  Coverage,
  Interval,
  Outcome,
  Report,
  Severity,
} from "./types.ts";
export type { Predicate } from "./ast.ts";

export function check(
  label: string,
  holds: Predicate,
  options?: { readonly severity?: Severity },
): Check {
  return {
    label,
    severity: options?.severity ?? "error",
    holds,
    source: caller(),
  };
}

type Body = Outcome extends infer O
  ? O extends Head
    ? Omit<O, keyof Head>
    : never
  : never;

type Found =
  | { readonly status: "pass"; readonly scope: Coverage }
  | { readonly status: "unknown"; readonly message: string }
  | {
      readonly status: "fail";
      readonly explanation: Explanation;
      readonly trace: Trace;
      readonly solved: Solved;
    };

const frameAt = (motion: Motion, trace: Trace, end: number): FrameBase =>
  motion
    .timeline(
      { params: trace.params, events: trace.events },
      Math.max(horizon(motion.ir, trace.events), end),
    )
    .frame(trace.time);

interface Budget {
  readonly ms: number;
  readonly expired: () => boolean;
}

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
  const middles = ranked
    .slice(0, candidates)
    .map(({ from, to }) => (from + to) / 2);
  const extra =
    longest === undefined || longest.to === longest.from
      ? []
      : [0.25, 0.75, 0.125, 0.875].map(
          (u) => longest.from + (longest.to - longest.from) * u,
        );
  return [...middles, ...extra];
}

function concrete(
  ir: SceneIR,
  obligation: Obligation,
  trace: Trace,
  end: number,
  expired: () => boolean,
): Found | undefined {
  const { holds } = obligation;
  const base = { params: trace.params, events: trace.events };
  const timeline = motionOf(ir).timeline(
    base,
    Math.max(horizon(ir, trace.events), end),
  );
  const solved = solve(traceView(timeline), holds, 0, timeline.until, {
    budget: replayBudget,
    expired,
  });
  const times = [trace.time, ...witnesses(solved.fails)];
  for (const time of times) {
    const frame = timeline.frame(time);
    if (holdsAt(frame, holds)) continue;
    return {
      status: "fail",
      explanation: obligation.explain(frame, (dt) => timeline.frame(time + dt)),
      trace: { ...trace, time },
      solved,
    };
  }
  return undefined;
}

function choose(
  ir: SceneIR,
  region: Region,
  blame: ReadonlyMap<string, number>,
  params: ReadonlyArray<string>,
): ReadonlyArray<Region> | undefined {
  const finite = [...blame]
    .filter(([, weight]) => Number.isFinite(weight))
    .sort((a, b) => b[1] - a[1]);
  const hard = [...blame]
    .filter(([, weight]) => !Number.isFinite(weight))
    .map(([dim]) => dim);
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
  for (const id of params) {
    const made = refine(ir, region, `param:${id}`, overlap, true);
    if (made !== undefined) return made;
  }
  return undefined;
}

function complexity(region: Region): number {
  let count = 0;
  for (const state of Object.values(region.choices)) {
    for (
      let at: ChoiceState | Origin = state;
      at.kind === "moving";
      at = at.from
    )
      count++;
  }
  return count;
}

function discharge(ir: SceneIR, obligation: Obligation, budget: Budget): Found {
  const { holds } = obligation;
  const params = reads(ir, holds).params;
  const end = horizonOf(ir, params);
  const motion = motionOf(ir);
  type Item = {
    readonly region: Region;
    readonly spans: ReadonlyArray<Interval>;
  };
  const levels: Item[][] = [
    [{ region: initialRegion(ir, params), spans: [{ from: 0, to: end }] }],
  ];
  const next = (): Item | undefined => {
    for (const level of levels) if (level.length > 0) return level.pop();
    return undefined;
  };
  let regions = 0;
  let terminals = 0;
  let spent = 0;
  let replayed = 0;
  const attempt = (trace: Trace): Found | undefined =>
    replayed++ < replays
      ? concrete(ir, obligation, trace, end, budget.expired)
      : undefined;
  let bounded = false;
  for (let item = next(); item !== undefined; item = next()) {
    const { region, spans } = item;
    if (budget.expired())
      return {
        status: "unknown",
        message: `undecided within the ${budget.ms} ms budget, after ${regions} regions`,
      };
    if (++regions > regionCap)
      return {
        status: "unknown",
        message: `undecided after splitting params into ${regionCap} regions`,
      };
    const view = regionView(motion, region);
    const fails: Interval[] = [];
    const open: Interval[] = [];
    const blame = new Map<string, number>();
    for (const span of spans) {
      const solved = solve(view, holds, span.from, span.to, {
        budget: regionBudget,
        expired: budget.expired,
      });
      spent += solved.cells;
      fails.push(...solved.fails);
      open.push(...solved.unknown);
      for (const [dim, weight] of solved.blame)
        blame.set(dim, (blame.get(dim) ?? 0) + weight);
    }
    if (spent > cellBudget)
      return {
        status: "unknown",
        message: `undecided after ${spent} solver cells over ${regions} regions`,
      };
    if (fails.length > 0) {
      for (const time of witnesses(fails)) {
        const found = attempt(witness(ir, region, time));
        if (found !== undefined) return found;
      }
      open.push(...fails);
    }
    if (open.length === 0) continue;
    for (const { from, to } of open
      .toSorted((a, b) => b.to - b.from - (a.to - a.from))
      .slice(0, 2)) {
      const trace = witness(ir, region, (from + to) / 2);
      if (holdsAt(frameAt(motion, trace, end), holds)) continue;
      const found = attempt(trace);
      if (found !== undefined) return found;
    }
    const children = choose(ir, region, blame, params);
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

function proved(
  ir: SceneIR,
  predicate: Predicate,
  budget: Budget,
): readonly [Body, ReadonlyArray<string>?] {
  let unknown: string | undefined;
  let bounded = false;
  for (const obligation of lower(ir, predicate)) {
    const found = discharge(ir, obligation, budget);
    if (found.status === "fail") {
      const { explanation, trace, solved } = found;
      const body: Body = {
        status: "fail",
        message: explanation.message,
        ...(explanation.data === undefined ? {} : { data: explanation.data }),
        counterexample: {
          trace,
          during: solved.fails,
          precision: solved.precision,
        },
      };
      return [body, explanation.layers ?? obligation.layers];
    }
    if (found.status === "unknown") unknown ??= found.message;
    else if (found.scope === "bounded") bounded = true;
  }
  if (unknown !== undefined) return [{ status: "unknown", message: unknown }];
  return [
    bounded
      ? { status: "pass", scope: "bounded", overlap }
      : { status: "pass", scope: "all" },
  ];
}

function run(ir: SceneIR, item: Check, budgetMs: number): Outcome {
  const { label, severity, holds } = item;
  const started = performance.now();
  const elapsed = () => performance.now() - started;
  const head = (): Head => ({
    label,
    kind: kindOf(holds),
    severity,
    layers: layersIn(holds),
    check: item,
    ms: Math.round(elapsed() * 100) / 100,
  });
  try {
    const [body, layers] = proved(ir, holds, {
      ms: budgetMs,
      expired: () => elapsed() >= budgetMs,
    });
    const done = head();
    return { ...done, layers: layers ?? done.layers, ...body };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ...head(), status: "fail", message };
  }
}

export interface ProveOptions {
  readonly budgetMs?: number;
}

export function prove(
  scene: SceneLike,
  checks: ReadonlyArray<Check>,
  options: ProveOptions = {},
): Report {
  const ir = irOf(scene);
  const budgetMs = options.budgetMs ?? Infinity;
  const outcomes = checks.map((item) => run(ir, item, budgetMs));
  const ok = !outcomes.some(
    (o) => o.severity === "error" && o.status !== "pass",
  );
  const allProved = outcomes.every(
    (o) => o.status !== "unknown" && (o.status !== "pass" || o.scope === "all"),
  );
  return { ok, proved: allProved, outcomes };
}
