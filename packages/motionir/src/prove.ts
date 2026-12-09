import { reads, referenced, type Bool, type Predicate } from "./ast.ts";
import { caller } from "./caller.ts";
import { horizon, own } from "./evaluate.ts";
import type { Property, SceneIR, Trace } from "./ir.ts";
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
import { absorb, holdsAt, solve, type Causes, type Solved } from "./solve.ts";
import {
  irOf,
  type Cause,
  type Check,
  type FrameBase,
  type Head,
  type Interval,
  type Outcome,
  type Reason,
  type Report,
  type SceneLike,
  type Severity,
  type Summary,
} from "./types.ts";
import { traceView } from "./view.ts";

export type {
  Cause,
  Check,
  Counterexample,
  Interval,
  Outcome,
  Reason,
  Report,
  Severity,
  Summary,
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
  | { readonly status: "pass" }
  | {
      readonly status: "unknown";
      readonly message: string;
      readonly reason: Reason;
    }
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

const candidates = 8;
const regionCap = 2e4;
const overlap = 2;
const tries = 4;
const concretised = 16;
const replays = 48;
const replayBudget = 2e4;
const cellBudget = 2e5;
const regionBudget = 2e4;
const named = 3;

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
  stop: () => boolean,
): Found | undefined {
  const { holds } = obligation;
  const base = { params: trace.params, events: trace.events };
  const timeline = motionOf(ir).timeline(
    base,
    Math.max(horizon(ir, trace.events), end),
  );
  const solved = solve(traceView(timeline), holds, 0, timeline.until, {
    budget: replayBudget,
    expired: stop,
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
  unblamed: number,
  params: ReadonlyArray<string>,
): ReadonlyArray<Region> | undefined {
  const finite = [...blame]
    .filter(([, weight]) => Number.isFinite(weight))
    .sort((a, b) => b[1] - a[1]);
  const hard = [...blame]
    .filter(([, weight]) => !Number.isFinite(weight))
    .map(([dim]) => dim);
  let remaining = finite.reduce((sum, [, weight]) => sum + weight, unblamed);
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

function depth(state: ChoiceState): number {
  let count = 0;
  for (let at: ChoiceState | Origin = state; at.kind === "moving"; at = at.from)
    count++;
  return count;
}

const complexity = (ir: SceneIR, region: Region): number => {
  const transitions = Object.values(region.choices).reduce(
    (sum, state) => sum + depth(state),
    0,
  );
  if (transitions > 0) return transitions + 1;
  for (const [id, span] of Object.entries(region.ranges)) {
    const param = own(ir.params, id);
    if (param?.kind === "range" && (span.lo > param.min || span.hi < param.max))
      return 1;
  }
  return 0;
};

export function showCause(cause: Cause): string {
  if (cause.kind === "param") return cause.param;
  const { layer, property, param } = cause;
  return param === undefined
    ? `${layer}.${property}`
    : `${layer}.${property} driven by ${param}`;
}

const count = (regions: number) =>
  `${regions} region${regions === 1 ? "" : "s"}`;

function messageOf(reason: Reason): string {
  const { limit, obligation, regions, undecided, replayed, causes } = reason;
  const why = {
    stopped: `when stopped after ${count(regions)}`,
    regions: `after splitting params into ${count(regions)}`,
    cells: `after ${cellBudget} solver cells over ${count(regions)}`,
    overlap: `past ${overlap} overlapping transitions`,
    resolution: "at the finest split of their params",
  }[limit];
  return [
    `${obligation}: ${count(undecided)} undecided ${why}`,
    ...(replayed > 0 ? [`${replayed} concrete traces held`] : []),
    ...(causes.length > 0
      ? [`loosest: ${causes.map(showCause).join(", ")}`]
      : []),
  ].join("; ");
}

function fallbackCauses(ir: SceneIR, holds: Bool): ReadonlyArray<Cause> {
  const { pairs, params } = reads(ir, holds);
  const dynamic: Cause[] = [];
  const staticBound: Cause[] = [];
  const rest: Cause[] = [];
  const seen = new Set<string>();
  const add = (into: Cause[], cause: Cause) => {
    const key = JSON.stringify(cause);
    if (seen.has(key)) return;
    seen.add(key);
    into.push(cause);
  };
  for (const [layer, property] of pairs) {
    const node = own(ir.layers, layer);
    const target: Property =
      property === "size" && node?.kind === "text" ? "content" : property;
    const binding = own(ir.bindings, layer)?.[target];
    if (binding !== undefined) {
      const refs = new Set<string>();
      referenced(ir, binding, refs);
      const param = [...refs].sort()[0];
      const cause: Cause =
        param === undefined
          ? { kind: "property", layer, property: target }
          : { kind: "property", layer, property: target, param };
      if (binding.kind !== "const") add(dynamic, cause);
      else add(staticBound, cause);
    } else {
      add(rest, { kind: "property", layer, property });
    }
  }
  const paramCauses: Cause[] = params.map((param) => ({
    kind: "param",
    param,
  }));
  return [...dynamic, ...paramCauses, ...staticBound, ...rest].slice(0, named);
}

function discharge(
  ir: SceneIR,
  obligation: Obligation,
  stop: () => boolean,
): Found {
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
  const causes: Causes = new Map();
  let regions = 0;
  let terminals = 0;
  let overlapped = false;
  let spent = 0;
  let replayed = 0;
  const attempt = (trace: Trace): Found | undefined => {
    if (replayed === replays) return undefined;
    replayed++;
    return concrete(ir, obligation, trace, end, stop);
  };
  const halt = (limit: Reason["limit"], undecided: number): Found => {
    const ranked = [...causes.values()]
      .toSorted((a, b) => b[1] - a[1] || 0)
      .slice(0, named)
      .map(([cause]) => cause);
    const reason: Reason = {
      limit,
      obligation: obligation.name,
      regions,
      undecided,
      replayed,
      causes: ranked.length > 0 ? ranked : fallbackCauses(ir, holds),
    };
    return { status: "unknown", message: messageOf(reason), reason };
  };
  const left = () =>
    levels.reduce((sum, level) => sum + level.length, terminals + 1);
  for (let item = next(); item !== undefined; item = next()) {
    const { region, spans } = item;
    if (stop()) return halt("stopped", left());
    if (regions === regionCap) return halt("regions", left());
    regions++;
    const view = regionView(motion, region);
    const fails: Interval[] = [];
    const open: Interval[] = [];
    const blame = new Map<string, number>();
    let unblamed = 0;
    for (const span of spans) {
      const solved = solve(view, holds, span.from, span.to, {
        budget: regionBudget,
        expired: stop,
      });
      spent += solved.cells;
      fails.push(...solved.fails);
      open.push(...solved.unknown);
      absorb(blame, causes, solved);
      unblamed += solved.unblamed;
    }
    if (spent > cellBudget) return halt("cells", left());
    if (fails.length > 0) {
      for (const time of witnesses(fails)) {
        const found = attempt(witness(ir, region, time));
        if (found !== undefined) return found;
      }
      open.push(...fails);
    }
    if (open.length === 0) continue;
    if (stop()) return halt("stopped", left());
    for (const { from, to } of open
      .toSorted((a, b) => b.to - b.from - (a.to - a.from))
      .slice(0, 2)) {
      const trace = witness(ir, region, (from + to) / 2);
      if (holdsAt(frameAt(motion, trace, end), holds)) continue;
      const found = attempt(trace);
      if (found !== undefined) return found;
    }
    const children = choose(ir, region, blame, unblamed, params);
    if (children === undefined) {
      overlapped ||= Object.values(region.choices).some(
        (state) => depth(state) > overlap,
      );
      if (terminals++ < concretised) {
        for (const time of witnesses(open).slice(0, tries)) {
          for (const trace of variants(ir, region, time, tries * 2)) {
            const found = attempt(trace);
            if (found !== undefined) return found;
          }
        }
      }
      continue;
    }
    const sorted = open.toSorted((a, b) => a.from - b.from);
    for (const child of children.toReversed()) {
      const level = complexity(ir, child);
      while (levels.length <= level) levels.push([]);
      levels[level]!.push({ region: child, spans: sorted });
    }
  }
  return terminals > 0
    ? halt(overlapped ? "overlap" : "resolution", terminals)
    : { status: "pass" };
}

function proved(
  ir: SceneIR,
  predicate: Predicate,
  stop: () => boolean,
): readonly [Body, ReadonlyArray<string>?] {
  let unknown: Body | undefined;
  for (const obligation of lower(ir, predicate)) {
    const found = discharge(ir, obligation, stop);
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
    if (found.status === "unknown") unknown ??= found;
  }
  return [unknown ?? { status: "pass" }];
}

export interface ProveOptions {
  readonly stop?: () => boolean;
}

export function proveCheck(
  scene: SceneLike,
  check: Check,
  options: ProveOptions = {},
): Outcome {
  const { label, severity, holds } = check;
  const [body, layers = layersIn(holds)] = proved(
    irOf(scene),
    holds,
    options.stop ?? (() => false),
  );
  return { label, kind: kindOf(holds), severity, layers, check, ...body };
}

export function summarize(outcomes: ReadonlyArray<Outcome>): Summary {
  const count = (status: Outcome["status"]) =>
    outcomes.filter((outcome) => outcome.status === status).length;
  return {
    ok: outcomes.every(
      (outcome) => outcome.status === "pass" || outcome.severity === "warning",
    ),
    proved: outcomes.every((outcome) => outcome.status === "pass"),
    pass: count("pass"),
    fail: count("fail"),
    unknown: count("unknown"),
  };
}

export function prove(
  scene: SceneLike,
  checks: ReadonlyArray<Check>,
  options: ProveOptions = {},
): Report {
  const outcomes = checks.map((check) => proveCheck(scene, check, options));
  return { ...summarize(outcomes), outcomes };
}
