import { reads, type Predicate } from "./ast.ts";
import { caller } from "./caller.ts";
import { horizon, isOvershoot, own, rangeDriver } from "./evaluate.ts";
import type { Binding, Event, SceneIR } from "./ir.ts";
import { motionOf, type Motion } from "./motion.ts";
import { kindOf, layersIn, lower, type Obligation } from "./rules.ts";
import { failingIntervals, holdsAt } from "./solve.ts";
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

interface Scenario {
  readonly params: Readonly<Record<string, string | number>>;
  readonly events: ReadonlyArray<Event>;
}

const maxCartesian = 48;
const lcgCount = 16;
const movingBaseCap = 4;
const movingValueCap = 4;

function movingChoicesOf(ir: SceneIR, id: string): ReadonlyArray<string> {
  const param = own(ir.params, id);
  if (param?.kind !== "choice") return [];
  if (param.values.length <= movingValueCap) return param.values;
  const named = new Set<string>([param.initial]);
  const walk = (binding: Binding<unknown>): void => {
    if (binding.kind === "const" || binding.kind === "keyframes") return;
    if (binding.param === id) {
      for (const key of Object.keys(binding.cases)) named.add(key);
    }
    for (const child of Object.values(binding.cases)) walk(child);
    if (binding.default !== undefined) walk(binding.default);
  };
  for (const table of Object.values(ir.bindings))
    for (const binding of Object.values(table))
      if (binding !== undefined) walk(binding as Binding<unknown>);
  for (const clk of Object.values(ir.clocks))
    if (clk.kind === "since" && clk.param === id) named.add(clk.value);
  for (const v of param.values) {
    if (!named.has(v)) {
      named.add(v);
      break;
    }
  }
  return param.values.filter((v) => named.has(v)).slice(0, movingValueCap);
}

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
      if (clk === undefined || clk.kind === "since") return;
      if (clk.kind === "span") {
        vals = [
          clk.start,
          clk.start + clk.duration,
          ...vals.map((v) => clk.start + v),
        ];
      } else {
        const minK = Math.floor(param.min / clk.period);
        const maxK = Math.ceil(param.max / clk.period);
        const next: number[] = [];
        for (let k = minK; k <= maxK && next.length < 64; k++) {
          next.push(k * clk.period);
          for (const v of vals) next.push(k * clk.period + v);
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

function buildScenarios(
  ir: SceneIR,
  depParams: ReadonlyArray<string>,
  breaks: ReadonlyMap<string, ReadonlyArray<number>>,
  sinceParams: ReadonlySet<string>,
): ReadonlyArray<Scenario> {
  const domains = depParams.map((id) => paramDomain(ir, id, breaks));
  const settled = settledCombos(depParams, domains);
  const scenarios: Scenario[] = settled.map((params) => ({
    params,
    events: [],
  }));
  const moving = depParams.filter((id) => {
    const param = own(ir.params, id);
    return (
      param?.kind === "choice" &&
      param.values.length > 1 &&
      (param.transition > 0 || sinceParams.has(id))
    );
  });
  if (moving.length === 0) return scenarios;

  const bases = settled.slice(0, movingBaseCap);
  const midTime = ir.duration > 0 ? ir.duration * 0.5 : 0;
  const activeMap = new Map(
    moving.map((id) => [id, movingChoicesOf(ir, id)] as const),
  );
  for (let bIdx = 0; bIdx < bases.length; bIdx++) {
    const params = bases[bIdx]!;
    for (const id of moving) {
      const param = own(ir.params, id) as Extract<
        SceneIR["params"][string],
        { kind: "choice" }
      >;
      const active = activeMap.get(id)!;
      const cur = String(params[id]);
      if (!active.includes(cur)) continue;
      const others = active.filter((v) => v !== cur);
      for (const value of others) {
        scenarios.push({
          params,
          events: [{ kind: "choose", at: 0, param: id, value }],
        });
        if (bIdx === 0 && midTime > 0) {
          scenarios.push({
            params,
            events: [{ kind: "choose", at: midTime, param: id, value }],
          });
        }
      }
      if (
        bIdx === 0 &&
        (isOvershoot(param.ease) || sinceParams.has(id) || active.length > 2)
      ) {
        const dt = param.transition > 0 ? param.transition * 0.5 : 0.1;
        for (const value of others) {
          for (const value2 of active) {
            if (value2 === value) continue;
            scenarios.push({
              params,
              events: [
                { kind: "choose", at: 0, param: id, value },
                { kind: "choose", at: dt, param: id, value: value2 },
              ],
            });
          }
        }
      }
    }
  }
  for (const params of bases.slice(0, 1)) {
    for (let i = 0; i < moving.length; i++) {
      for (let j = i + 1; j < moving.length; j++) {
        const idA = moving[i]!;
        const idB = moving[j]!;
        const paramA = own(ir.params, idA) as Extract<
          SceneIR["params"][string],
          { kind: "choice" }
        >;
        const paramB = own(ir.params, idB) as Extract<
          SceneIR["params"][string],
          { kind: "choice" }
        >;
        const activeA = activeMap.get(idA)!.slice(0, 3);
        const activeB = activeMap.get(idB)!.slice(0, 3);
        const curA = String(params[idA]);
        const curB = String(params[idB]);
        if (!activeA.includes(curA) || !activeB.includes(curB)) continue;
        const dtA = paramA.transition > 0 ? paramA.transition * 0.5 : 0.1;
        for (const vA of activeA) {
          if (vA === curA) continue;
          for (const vB of activeB) {
            if (vB === curB) continue;
            scenarios.push({
              params,
              events: [
                { kind: "choose", at: 0, param: idA, value: vA },
                { kind: "choose", at: 0, param: idB, value: vB },
              ],
            });
            scenarios.push({
              params,
              events: [
                { kind: "choose", at: 0, param: idA, value: vA },
                { kind: "choose", at: dtA, param: idB, value: vB },
              ],
            });
          }
        }
      }
    }
  }
  return scenarios;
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
  sinceParams: ReadonlySet<string>,
): Extract<Outcome, { readonly status: "fail" }> extends infer F
  ? | (Omit<F, keyof Head> & { readonly layers?: ReadonlyArray<string> })
    | undefined
  : never {
  const { ir } = motion;
  const depParams = reads(ir, obligation.holds).params.filter(
    (id) => own(ir.params, id) !== undefined,
  );
  const scenarios = buildScenarios(ir, depParams, breaks, sinceParams);
  for (const { params, events } of scenarios) {
    const timeline = motion.timeline({ params, events }, horizon(ir, events));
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
          trace: { time, params, events },
          during: solved.fails,
          precision: solved.precision,
        },
      };
    }
  }
  return undefined;
}

interface ScenePlan {
  readonly breaks: ReadonlyMap<string, ReadonlyArray<number>>;
  readonly sinceParams: ReadonlySet<string>;
}

const plans = new WeakMap<SceneIR, ScenePlan>();

function planOf(ir: SceneIR): ScenePlan {
  const hit = plans.get(ir);
  if (hit !== undefined) return hit;
  const breaks = collectRangeBreaks(ir);
  const sinceParams = new Set<string>();
  for (const clock of Object.values(ir.clocks))
    if (clock.kind === "since") sinceParams.add(clock.param);
  const made: ScenePlan = { breaks, sinceParams };
  plans.set(ir, made);
  return made;
}

export function proveCheck(scene: SceneLike, check: Check): Outcome {
  const ir = irOf(scene);
  const motion = motionOf(ir);
  const { breaks, sinceParams } = planOf(ir);
  const { label, severity, holds } = check;
  const head: Head = {
    label,
    kind: kindOf(holds),
    severity,
    layers: layersIn(holds),
    check,
  };
  for (const obligation of lower(ir, holds)) {
    const failed = discharge(motion, obligation, breaks, sinceParams);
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

export function prove(scene: SceneLike, checks: ReadonlyArray<Check>): Report {
  const outcomes = checks.map((item) => proveCheck(scene, item));
  return { ...summarize(outcomes), outcomes };
}
