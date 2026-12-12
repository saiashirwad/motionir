import { reads, type Predicate } from "./ast.ts";
import { caller } from "./caller.ts";
import { defaultChecks } from "./defaults.ts";
import { rangeDriver } from "./evaluate.ts";
import { own, type Binding, type SceneIR } from "./ir.ts";
import { motionOf, type Motion } from "./motion.ts";
import { kindOf, layersIn, lower, type Obligation } from "./rules.ts";
import {
  failingIntervals,
  gatherKnots,
  holdsAt,
  searchIntervals,
} from "./solve.ts";
import {
  irOf,
  type Check,
  type Head,
  type Interval,
  type Outcome,
  type Report,
  type SceneLike,
  type Severity,
  type Summary,
} from "./types.ts";

export type {
  Check,
  Counterexample,
  Interval,
  Outcome,
  Report,
  Severity,
  Summary,
} from "./types.ts";
export type { Predicate } from "./ast.ts";
export { defaultChecks } from "./defaults.ts";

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

const maxCartesian = 48;
const lcgCount = 16;

function collectRangeBreaks(
  ir: SceneIR,
): ReadonlyMap<string, ReadonlyArray<number>> {
  const raw = new Map<string, Set<number>>();
  const add = (id: string, value: number) => {
    let set = raw.get(id);
    if (set === undefined) {
      set = new Set();
      raw.set(id, set);
    }
    set.add(value);
  };
  const lift = (
    clockId: string,
    driver: string,
    values: ReadonlyArray<number>,
  ) => {
    const param = own(ir.params, driver);
    if (param?.kind !== "range") return;
    let current = clockId;
    let vals = [...values];
    for (let i = 0; i <= Object.keys(ir.clocks).length; i++) {
      if (current === driver) {
        for (const v of vals) add(driver, v);
        return;
      }
      const clk = own(ir.clocks, current);
      if (clk === undefined) return;
      if (clk.kind === "span") {
        vals = [
          clk.start,
          clk.start + clk.duration,
          ...vals.map((v) => clk.start + v),
        ];
      } else {
        const phase = clk.phase ?? 0;
        const minK = Math.floor((param.min + phase) / clk.period);
        const maxK = Math.ceil((param.max + phase) / clk.period);
        const next: number[] = [];
        for (let k = minK; k <= maxK && next.length < 64; k++) {
          next.push(k * clk.period - phase);
          for (const v of vals) next.push(k * clk.period + v - phase);
        }
        vals = next;
      }
      current = clk.parent;
    }
  };
  const walk = (binding: Binding<unknown>): void => {
    if (binding.kind === "const") return;
    if (binding.kind === "keyframes") {
      const driver = rangeDriver(ir, binding.clock);
      if (driver !== undefined)
        lift(
          binding.clock,
          driver,
          binding.keyframes.map((kf) => kf.at),
        );
      return;
    }
    if (binding.kind === "vec") {
      walk(binding.x);
      walk(binding.y);
      return;
    }
    if (binding.kind === "add") {
      for (const term of binding.terms) walk(term);
      return;
    }
    for (const inner of Object.values(binding.cases)) walk(inner);
    if (binding.default !== undefined) walk(binding.default);
  };
  for (const table of Object.values(ir.bindings)) {
    for (const binding of Object.values(table)) {
      if (binding !== undefined) walk(binding as Binding<unknown>);
    }
  }
  const out = new Map<string, ReadonlyArray<number>>();
  for (const [id, set] of raw)
    out.set(
      id,
      [...set].sort((a, b) => a - b),
    );
  return out;
}

function paramDomain(
  ir: SceneIR,
  id: string,
  breaks: ReadonlyMap<string, ReadonlyArray<number>>,
): ReadonlyArray<string | number> {
  const param = own(ir.params, id)!;
  if (param.kind === "choice")
    return [param.initial, ...param.values.filter((v) => v !== param.initial)];
  const span = param.max - param.min;
  const cutsInRange = (breaks.get(id) ?? []).filter(
    (v) => v > param.min && v < param.max,
  );
  const points = [param.min, ...cutsInRange, param.max];
  const cutMidpoints =
    cutsInRange.length === 0
      ? [(param.min + param.max) / 2]
      : points.slice(1).map((hi, i) => (points[i]! + hi) / 2);
  const raw = [
    param.initial,
    param.min,
    param.max,
    param.max - span * 1e-4,
    ...cutsInRange,
    ...cutMidpoints,
  ];
  return [...new Set(raw.filter((v) => v >= param.min && v <= param.max))];
}

function settledCombos(
  depParams: ReadonlyArray<string>,
  domains: ReadonlyArray<ReadonlyArray<string | number>>,
): ReadonlyArray<Readonly<Record<string, string | number>>> {
  const n = depParams.length;
  if (n === 0) return [{}];
  let total = 1;
  for (const d of domains) {
    total *= d.length;
    if (total > maxCartesian) break;
  }
  const rows: Array<{
    readonly idxs: ReadonlyArray<number>;
    readonly diff: number;
  }> = [];
  if (total <= maxCartesian) {
    const cur = new Array<number>(n).fill(0);
    const walk = (i: number, diff: number): void => {
      if (i === n) {
        rows.push({ idxs: [...cur], diff });
        return;
      }
      for (let k = 0; k < domains[i]!.length; k++) {
        cur[i] = k;
        walk(i + 1, diff + (k > 0 ? 1 : 0));
      }
    };
    walk(0, 0);
  } else {
    const seen = new Set<string>();
    const add = (idxs: ReadonlyArray<number>) => {
      const key = idxs.join(",");
      if (seen.has(key)) return;
      seen.add(key);
      let diff = 0;
      for (const k of idxs) if (k > 0) diff++;
      rows.push({ idxs, diff });
    };
    const zero = new Array<number>(n).fill(0);
    add(zero);
    for (let i = 0; i < n; i++) {
      for (let k = 1; k < domains[i]!.length; k++) {
        const next = [...zero];
        next[i] = k;
        add(next);
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        for (let ki = 1; ki < domains[i]!.length; ki++) {
          for (let kj = 1; kj < domains[j]!.length; kj++) {
            const next = [...zero];
            next[i] = ki;
            next[j] = kj;
            add(next);
          }
        }
      }
    }
    let seed = 0x9e3779b9;
    for (let s = 0; s < lcgCount; s++) {
      const next = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        next[i] = seed % domains[i]!.length;
      }
      add(next);
    }
  }
  rows.sort((a, b) => a.diff - b.diff);
  return rows.map(({ idxs }) => {
    const params: Record<string, string | number> = {};
    for (let i = 0; i < n; i++) params[depParams[i]!] = domains[i]![idxs[i]!]!;
    return params;
  });
}

function* buildScenarios(
  motion: Motion,
  holds: Obligation["holds"],
  breaks: ReadonlyMap<string, ReadonlyArray<number>>,
): Generator<Readonly<Record<string, string | number>>> {
  const { ir } = motion;
  const depParams = reads(ir, holds).params.filter(
    (id) => own(ir.params, id) !== undefined,
  );
  const domains = depParams.map((id) => paramDomain(ir, id, breaks));
  yield* settledCombos(depParams, domains);
  const [id] = depParams;
  if (id === undefined || depParams.length !== 1) return;
  const param = own(ir.params, id);
  if (param?.kind !== "range") return;
  const interior = (breaks.get(id) ?? []).filter(
    (v) => v > param.min && v < param.max,
  );
  const knots = [param.min, ...interior, param.max];
  const base = motion.timeline({ params: {} });
  const timing = gatherKnots(base, holds, 0, ir.duration);
  const times = timing.constant ? [0] : timing.knots;
  const last = times.length - 1;
  const steps = Math.min(last, 8);
  for (let i = 0; i <= steps; i++) {
    const time = times[steps === 0 ? 0 : Math.round((i * last) / steps)]!;
    const found = searchIntervals(knots, holds, (value) =>
      motion.timeline({ params: { [id]: value } }).frame(time),
    );
    for (const value of witnesses(found.fails)) yield { [id]: value };
  }
}

function witnesses(fails: ReadonlyArray<Interval>): ReadonlyArray<number> {
  const ranked = fails.toSorted((a, b) => b.to - b.from - (a.to - a.from));
  const middles = ranked.slice(0, 8).map(({ from, to }) => (from + to) / 2);
  const longest = ranked[0];
  const extra =
    longest === undefined || longest.to === longest.from
      ? []
      : [0.25, 0.75, 0.125, 0.875].map(
          (u) => longest.from + (longest.to - longest.from) * u,
        );
  const edges = ranked
    .slice(0, 8)
    .flatMap(({ from, to }) => (from === to ? [from] : [from, to]));
  return [...middles, ...extra, ...edges];
}

function discharge(
  motion: Motion,
  obligation: Obligation,
  breaks: ReadonlyMap<string, ReadonlyArray<number>>,
): Extract<Outcome, { readonly status: "fail" }> extends infer F
  ? | (Omit<F, keyof Head> & { readonly layers?: ReadonlyArray<string> })
    | undefined
  : never {
  for (const params of buildScenarios(motion, obligation.holds, breaks)) {
    const timeline = motion.timeline({ params }, motion.ir.duration);
    const solved = failingIntervals(
      timeline,
      obligation.holds,
      0,
      timeline.until,
    );
    if (solved.fails.length === 0) continue;
    for (const time of witnesses(solved.fails)) {
      const frame = timeline.frame(time);
      if (holdsAt(frame, obligation.holds)) continue;
      const explanation = obligation.explain(frame, (dt) =>
        timeline.frame(time + dt),
      );
      return {
        status: "fail",
        message: explanation.message,
        ...(explanation.data === undefined ? {} : { data: explanation.data }),
        layers: explanation.layers ?? obligation.layers,
        counterexample: {
          trace: { time, params },
          during: solved.fails,
          precision: solved.precision,
        },
      };
    }
  }
  return undefined;
}

const breaksCache = new WeakMap<
  SceneIR,
  ReadonlyMap<string, ReadonlyArray<number>>
>();

function breaksOf(ir: SceneIR): ReadonlyMap<string, ReadonlyArray<number>> {
  const hit = breaksCache.get(ir);
  if (hit !== undefined) return hit;
  const made = collectRangeBreaks(ir);
  breaksCache.set(ir, made);
  return made;
}

export function runCheck(scene: SceneLike, check: Check): Outcome {
  const ir = irOf(scene);
  const motion = motionOf(ir);
  const breaks = breaksOf(ir);
  const { label, severity, holds } = check;
  const head: Head = {
    label,
    kind: kindOf(holds),
    severity,
    layers: layersIn(holds),
    check,
  };
  for (const obligation of lower(ir, holds)) {
    const failed = discharge(motion, obligation, breaks);
    if (failed !== undefined) {
      return {
        ...head,
        ...failed,
        layers: failed.layers ?? head.layers,
      };
    }
  }
  return { ...head, status: "pass" };
}

export function summarize(outcomes: ReadonlyArray<Outcome>): Summary {
  const count = (status: Outcome["status"]) =>
    outcomes.filter((outcome) => outcome.status === status).length;
  return {
    ok: outcomes.every(
      (outcome) => outcome.status === "pass" || outcome.severity === "warning",
    ),
    pass: count("pass"),
    fail: count("fail"),
  };
}

export function runChecks(
  scene: SceneLike,
  checks: ReadonlyArray<Check> = "checks" in scene
    ? scene.checks
    : defaultChecks(scene),
): Report {
  const outcomes = checks.map((item) => runCheck(scene, item));
  return { ...summarize(outcomes), coverage: "sampled", outcomes };
}
