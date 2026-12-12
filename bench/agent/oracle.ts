import type { Binding, Param, Scene, SceneIR, Trace } from "motionir";
import type { Check } from "motionir/prove";
import { at } from "motionir/query";

export interface OracleOptions {
  readonly fuzzTraces?: number;
  readonly seed?: number;
}

export interface OracleResult {
  readonly status: "pass" | "fail";
  readonly checkedTraces: number;
  readonly violation?: Trace;
  readonly message?: string;
}

interface Scenario {
  readonly params: Readonly<Record<string, string | number>>;
  readonly denseUniform: boolean;
}

interface SceneSignals {
  readonly timeKnots: ReadonlyArray<number>;
  readonly rangeCuts: ReadonlyMap<string, ReadonlyArray<number>>;
  readonly loopKnots: ReadonlyMap<string, ReadonlyArray<number>>;
}

const EPS_SMALL = 1e-6;
const EPS_MED = 1e-4;
const DEDUP_TOL = 1e-9;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveClockOrigin(
  ir: SceneIR,
  clockId: string,
): { readonly root: string; readonly offset: number } {
  let current = clockId;
  let offset = 0;
  const seen = new Set<string>();
  while (
    current !== "time" &&
    Object.hasOwn(ir.clocks, current) &&
    !seen.has(current)
  ) {
    seen.add(current);
    const clk = ir.clocks[current]!;
    if (clk.kind !== "span") return { root: current, offset };
    offset += clk.start;
    current = clk.parent;
  }
  return { root: current, offset };
}

function collectSignals(ir: SceneIR): SceneSignals {
  const timeKnots = new Set<number>();
  const rangeCuts = new Map<string, Set<number>>();
  const loopKnots = new Map<string, Set<number>>();

  const addToMap = (
    map: Map<string, Set<number>>,
    key: string,
    value: number,
  ) => {
    let set = map.get(key);
    if (set === undefined) {
      set = new Set<number>();
      map.set(key, set);
    }
    set.add(value);
  };

  for (const [id, clk] of Object.entries(ir.clocks)) {
    if (clk.kind === "span") {
      const origin = resolveClockOrigin(ir, id);
      if (origin.root === "time") {
        timeKnots.add(origin.offset);
        timeKnots.add(origin.offset + clk.duration);
      } else if (ir.clocks[origin.root]?.kind === "loop") {
        addToMap(loopKnots, origin.root, origin.offset);
        addToMap(loopKnots, origin.root, origin.offset + clk.duration);
      }
    }
  }

  const walkBinding = (binding: Binding<unknown>) => {
    if (binding.kind === "const") return;
    if (binding.kind === "match") {
      for (const child of Object.values(binding.cases)) walkBinding(child);
      if (binding.default !== undefined) walkBinding(binding.default);
      return;
    }
    if (binding.kind === "vec") {
      walkBinding(binding.x);
      walkBinding(binding.y);
      return;
    }
    if (binding.kind === "add") {
      for (const term of binding.terms) walkBinding(term);
      return;
    }
    const driver = binding.clock;
    if (driver === "time") {
      for (const kf of binding.keyframes) timeKnots.add(kf.at);
      return;
    }
    if (Object.hasOwn(ir.params, driver)) {
      const param = ir.params[driver]!;
      if (param.kind === "range") {
        for (const kf of binding.keyframes) addToMap(rangeCuts, driver, kf.at);
      }
      return;
    }
    if (Object.hasOwn(ir.clocks, driver)) {
      const origin = resolveClockOrigin(ir, driver);
      if (origin.root === "time") {
        for (const kf of binding.keyframes) {
          timeKnots.add(origin.offset + kf.at);
        }
      } else if (ir.clocks[origin.root]?.kind === "loop") {
        for (const kf of binding.keyframes) {
          addToMap(loopKnots, origin.root, origin.offset + kf.at);
        }
      }
    }
  };

  for (const layerBindings of Object.values(ir.bindings)) {
    for (const binding of Object.values(layerBindings)) {
      if (binding !== undefined) walkBinding(binding as Binding<unknown>);
    }
  }

  const toSorted = (map: Map<string, Set<number>>) =>
    new Map(
      [...map.entries()].map(([k, v]) => [k, [...v].sort((a, b) => a - b)]),
    );

  return {
    timeKnots: [...timeKnots].sort((a, b) => a - b),
    rangeCuts: toSorted(rangeCuts),
    loopKnots: toSorted(loopKnots),
  };
}

function dedupSorted(
  values: ReadonlyArray<number>,
  pinned: ReadonlySet<number>,
): ReadonlyArray<number> {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const value of sorted) {
    if (!Number.isFinite(value)) continue;
    const prev = out[out.length - 1];
    if (prev === undefined) {
      out.push(value);
      continue;
    }
    if (value - prev > DEDUP_TOL) {
      out.push(value);
    } else if (pinned.has(value) && !pinned.has(prev)) {
      out[out.length - 1] = value;
    }
  }
  return out;
}

function sampleTimesFor(
  ir: SceneIR,
  signals: SceneSignals,
  denseUniform: boolean,
): ReadonlyArray<number> {
  const end = ir.duration;
  const raw: number[] = [0, end];
  const pinned = new Set<number>([0, end]);

  const pushClamped = (t: number) => {
    if (t >= 0 && t <= end) raw.push(t);
  };

  for (const knot of signals.timeKnots) {
    if (knot < 0 || knot > end) continue;
    pinned.add(knot);
    raw.push(knot);
    pushClamped(knot - EPS_SMALL);
    pushClamped(knot + EPS_SMALL);
    pushClamped(knot + EPS_MED);
  }

  for (const [id, clk] of Object.entries(ir.clocks)) {
    if (clk.kind !== "loop" || clk.period <= 0) continue;
    const phase = clk.phase ?? 0;
    const totalCycles = Math.ceil((end + Math.abs(phase)) / clk.period) + 2;
    const cycles = denseUniform
      ? Math.min(totalCycles, 16)
      : Math.min(totalCycles, 2);
    const localKnots = signals.loopKnots.get(id) ?? [];
    for (let k = -1; k < cycles; k++) {
      const base = k * clk.period - phase;
      pushClamped(base);
      pushClamped(base - EPS_MED);
      pushClamped(base - EPS_SMALL);
      pushClamped(base + EPS_SMALL);
      for (const local of localKnots) {
        const atTime = base + local;
        pushClamped(atTime);
        pushClamped(atTime - EPS_SMALL);
        pushClamped(atTime + EPS_SMALL);
      }
    }
  }

  if (end > 0) {
    const count = denseUniform
      ? Math.min(240, Math.max(40, Math.ceil(end / 0.05)))
      : Math.min(24, Math.max(8, Math.ceil(end / 0.25)));
    for (let i = 1; i < count; i++) {
      raw.push((end * i) / count);
    }
  }

  return dedupSorted(raw, pinned);
}

function defaultParamsOf(ir: SceneIR): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [id, param] of Object.entries(ir.params)) {
    out[id] = param.initial;
  }
  return out;
}

function compactRangeValues(
  param: Extract<Param, { readonly kind: "range" }>,
): ReadonlyArray<number> {
  const raw = [
    param.min,
    param.max,
    param.initial,
    (param.min + param.max) / 2,
  ];
  return dedupSorted(raw, new Set([param.min, param.max, param.initial]));
}

function subsampleCuts(
  cuts: ReadonlyArray<number>,
  limit: number,
): ReadonlyArray<number> {
  if (cuts.length <= limit) return cuts;
  const out: number[] = [];
  for (let i = 0; i < limit; i++) {
    const idx = Math.round((i * (cuts.length - 1)) / (limit - 1));
    out.push(cuts[idx]!);
  }
  return out;
}

function fullRangeValues(
  param: Extract<Param, { readonly kind: "range" }>,
  cuts: ReadonlyArray<number>,
): ReadonlyArray<number> {
  const raw: number[] = [param.min, param.max, param.initial];
  const pinned = new Set<number>([param.min, param.max, param.initial]);
  const span = param.max - param.min;
  if (span > 0) {
    for (let i = 1; i < 10; i++) {
      raw.push(param.min + (span * i) / 10);
    }
  }
  const inBounds = cuts.filter((c) => c >= param.min && c <= param.max);
  const picked = subsampleCuts(inBounds, 24);
  const nudged = new Set(subsampleCuts(picked, 8));
  for (let i = 0; i < picked.length; i++) {
    const cut = picked[i]!;
    pinned.add(cut);
    raw.push(cut);
    if (nudged.has(cut)) {
      if (cut - EPS_MED >= param.min) raw.push(cut - EPS_MED);
      if (cut + EPS_MED <= param.max) raw.push(cut + EPS_MED);
    }
  }
  return dedupSorted(raw, pinned);
}

function choiceRangeValues(
  param: Extract<Param, { readonly kind: "range" }>,
  cuts: ReadonlyArray<number>,
): ReadonlyArray<number> {
  const inBounds = cuts.filter((c) => c >= param.min && c <= param.max);
  const picked = subsampleCuts(inBounds, 8);
  const raw = [
    param.min,
    param.max,
    param.initial,
    (param.min + param.max) / 2,
    ...picked,
  ];
  return dedupSorted(raw, new Set([param.min, param.max, param.initial]));
}

function cartesian<T>(
  lists: ReadonlyArray<ReadonlyArray<T>>,
): ReadonlyArray<ReadonlyArray<T>> {
  let acc: Array<ReadonlyArray<T>> = [[]];
  for (const list of lists) {
    const next: Array<ReadonlyArray<T>> = [];
    for (const prefix of acc) {
      for (const item of list) {
        next.push([...prefix, item]);
      }
    }
    acc = next;
  }
  return acc;
}

function scenarioKey(
  params: Readonly<Record<string, string | number>>,
): string {
  const sortedParams = Object.entries(params).sort(([a], [b]) => {
    if (a < b) return -1;
    return a > b ? 1 : 0;
  });
  return JSON.stringify(sortedParams);
}

function generateScenarios(
  ir: SceneIR,
  signals: SceneSignals,
  options: OracleOptions,
): ReadonlyArray<Scenario> {
  const defaults = defaultParamsOf(ir);
  const choices = Object.entries(ir.params).flatMap(([id, param]) =>
    param.kind === "choice" ? [{ id, param }] : [],
  );
  const ranges = Object.entries(ir.params).flatMap(([id, param]) =>
    param.kind === "range" ? [{ id, param }] : [],
  );

  const scenarios: Scenario[] = [];
  const indexByKey = new Map<string, number>();

  const add = (
    params: Readonly<Record<string, string | number>>,
    denseUniform: boolean,
  ) => {
    const key = scenarioKey(params);
    const existing = indexByKey.get(key);
    if (existing !== undefined) {
      if (denseUniform && !scenarios[existing]!.denseUniform) {
        scenarios[existing] = {
          ...scenarios[existing]!,
          denseUniform: true,
        };
      }
      return;
    }
    indexByKey.set(key, scenarios.length);
    scenarios.push({ params, denseUniform });
  };

  add(defaults, true);

  const choiceProduct = choices.reduce(
    (prod, item) => prod * item.param.values.length,
    1,
  );
  const compactRanges = ranges.map((r) => ({
    id: r.id,
    values: compactRangeValues(r.param),
  }));
  const rangeProduct = compactRanges.reduce(
    (prod, item) => prod * item.values.length,
    1,
  );

  if (choiceProduct * rangeProduct <= 128) {
    const ids = [
      ...choices.map((c) => c.id),
      ...compactRanges.map((r) => r.id),
    ];
    const lists: Array<ReadonlyArray<string | number>> = [
      ...choices.map((c) => c.param.values),
      ...compactRanges.map((r) => r.values),
    ];
    const allCombos = cartesian(lists);
    const denseAll = allCombos.length <= 32;
    for (const combo of allCombos) {
      const params: Record<string, string | number> = {};
      for (let i = 0; i < ids.length; i++) params[ids[i]!] = combo[i]!;
      add(params, denseAll);
    }
  } else {
    if (choiceProduct <= 128) {
      const choiceCombos = cartesian(choices.map((c) => c.param.values));
      for (const combo of choiceCombos) {
        const base: Record<string, string | number> = { ...defaults };
        for (let i = 0; i < choices.length; i++) {
          base[choices[i]!.id] = combo[i]!;
        }
        add(base, choiceCombos.length <= 32);
        if (ranges.length > 0) {
          const atMin: Record<string, string | number> = { ...base };
          const atMax: Record<string, string | number> = { ...base };
          for (const r of ranges) {
            atMin[r.id] = r.param.min;
            atMax[r.id] = r.param.max;
          }
          add(atMin, false);
          add(atMax, false);
        }
      }
    } else {
      for (const c of choices) {
        for (const v of c.param.values) {
          add({ ...defaults, [c.id]: v }, true);
        }
      }
      let pairsAdded = 0;
      for (let i = 0; i < choices.length && pairsAdded < 128; i++) {
        for (let j = i + 1; j < choices.length && pairsAdded < 128; j++) {
          const ci = choices[i]!;
          const cj = choices[j]!;
          for (const vi of ci.param.values) {
            for (const vj of cj.param.values) {
              if (pairsAdded >= 128) break;
              add({ ...defaults, [ci.id]: vi, [cj.id]: vj }, false);
              pairsAdded++;
            }
          }
        }
      }
    }
  }

  for (const c of choices) {
    for (const v of c.param.values) {
      add({ ...defaults, [c.id]: v }, true);
    }
  }

  for (const r of ranges) {
    const cuts = signals.rangeCuts.get(r.id) ?? [];
    const values = fullRangeValues(r.param, cuts);
    for (const v of values) {
      add({ ...defaults, [r.id]: v }, false);
    }
    const crossValues = choiceRangeValues(r.param, cuts);
    for (const c of choices) {
      for (const cv of c.param.values) {
        if (cv === c.param.initial) continue;
        for (const v of crossValues) {
          add({ ...defaults, [c.id]: cv, [r.id]: v }, false);
        }
      }
    }
  }

  const fuzzCount = options.fuzzTraces ?? 48;
  if (fuzzCount > 0 && (choices.length > 0 || ranges.length > 0)) {
    const rng = mulberry32(options.seed ?? 0x5eed1234);
    for (let i = 0; i < fuzzCount; i++) {
      const params: Record<string, string | number> = {};
      for (const c of choices) {
        params[c.id] =
          c.param.values[Math.floor(rng() * c.param.values.length)]!;
      }
      for (const r of ranges) {
        const cuts = signals.rangeCuts.get(r.id) ?? [];
        if (rng() < 0.5) {
          const pool = [r.param.min, r.param.max, ...cuts];
          params[r.id] = pool[Math.floor(rng() * pool.length)]!;
        } else {
          params[r.id] = r.param.min + rng() * (r.param.max - r.param.min);
        }
      }
      add(params, false);
    }
  }

  return scenarios;
}

export function formatTrace(trace: Trace): string {
  const parts: string[] = [`t=${Number(trace.time.toFixed(4))}s`];
  const paramEntries = Object.entries(trace.params).sort(([a], [b]) => {
    if (a < b) return -1;
    return a > b ? 1 : 0;
  });
  if (paramEntries.length > 0) {
    parts.push(
      `params={${paramEntries.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(", ")}}`,
    );
  }
  return parts.join(", ");
}

export function oracleChecks(
  scene: Scene,
  checks: ReadonlyArray<Check>,
  options: OracleOptions = {},
): ReadonlyArray<OracleResult> {
  if (checks.length === 0) return [];
  const { ir } = scene;
  const signals = collectSignals(ir);
  const scenarios = generateScenarios(ir, signals, options);

  const violations: Array<Trace | undefined> = Array.from(
    { length: checks.length },
    () => undefined,
  );
  const checkedCounts: number[] = Array.from(
    { length: checks.length },
    () => 0,
  );
  let remaining = checks.length;

  for (const scenario of scenarios) {
    if (remaining === 0) break;
    const times = sampleTimesFor(ir, signals, scenario.denseUniform);
    for (const time of times) {
      if (remaining === 0) break;
      const frame = at(scene, {
        time,
        params: scenario.params,
      });
      for (let i = 0; i < checks.length; i++) {
        if (violations[i] !== undefined) continue;
        checkedCounts[i]!++;
        if (!frame.holds(checks[i]!.holds)) {
          violations[i] = {
            time,
            params: scenario.params,
          };
          remaining--;
        }
      }
    }
  }

  return checks.map((_, i): OracleResult => {
    const violation = violations[i];
    const checkedTraces = checkedCounts[i]!;
    if (violation === undefined) {
      return { status: "pass", checkedTraces };
    }
    return {
      status: "fail",
      checkedTraces,
      violation,
      message: `oracle counterexample at ${formatTrace(violation)}`,
    };
  });
}

export function oracleCheck(
  scene: Scene,
  check: Check,
  options: OracleOptions = {},
): OracleResult {
  return oracleChecks(scene, [check], options)[0]!;
}
