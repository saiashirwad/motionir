import {
  clamp,
  clockParam,
  cutsOf,
  defaults,
  ease as easeAt,
  isDiscrete,
  memory,
  mix,
  own,
  rangeDriver,
  sinceDriver,
  sizeOf,
  textBoxOf,
  widthOf,
  type Mix,
} from "./evaluate.ts";
import { referenced } from "./ast.ts";
import type {
  Binding,
  Clock,
  Ease,
  Event,
  Param,
  Property,
  SceneIR,
  Trace,
} from "./ir.ts";
import * as L from "./lin.ts";
import type { Cell, Lin } from "./lin.ts";
import type { Motion } from "./motion.ts";
import {
  componentLin,
  componentRange,
  keyed,
  quiet,
  reshape,
  sampleKeyframes,
  step,
  type Source,
  type Track,
} from "./track.ts";
import type { Box, Cause, Piece } from "./types.ts";
import { clockLin, sidesOf, values, type Possible, type View } from "./view.ts";

interface Span {
  readonly lo: number;
  readonly hi: number;
  readonly openLo?: boolean;
}

export type Origin =
  | { readonly kind: "free" }
  | { readonly kind: "settled"; readonly value: string }
  | {
      readonly kind: "moving";
      readonly value: string;
      readonly age: Span;
      readonly from: Origin;
    };

export type ChoiceState =
  | { readonly kind: "free"; readonly now: ReadonlyArray<string> }
  | { readonly kind: "settled"; readonly now: string }
  | {
      readonly kind: "moving";
      readonly now: string;
      readonly age: Span;
      readonly from: Origin;
    };

export interface Region {
  readonly choices: Readonly<Record<string, ChoiceState>>;
  readonly ranges: Readonly<Record<string, Span>>;
}

type Choice = Extract<Param, { kind: "choice" }>;
type Range = Extract<Param, { kind: "range" }>;
type Any = Binding<unknown>;
type Keyed = Extract<Any, { kind: "keyframes" }>;
type Match = Extract<Any, { kind: "match" }>;
type Bounds = ReadonlyArray<readonly [number, number]>;

const componentBounds = (value: unknown, width: number): Bounds =>
  Array.from({ length: width }, (_, i) => componentRange(value, i));
const componentLins = (value: unknown, width: number): ReadonlyArray<Lin> =>
  Array.from({ length: width }, (_, i) => componentLin(value, i));

const free: Origin = { kind: "free" };

type Owner = Extract<Cause, { readonly kind: "property" }>;

interface Statics {
  readonly end: number;
  readonly src: Source;
  readonly tracks: Map<Any, Map<Property, Track<unknown>>>;
  readonly ids: Map<Any, number>;
  readonly shapes: Map<string, number>;
  readonly knots: Map<string, ArrayLike<number>>;
  readonly culprits: Map<string, ReadonlyArray<string>>;
  readonly pastRange: Map<string, Bounds>;
  readonly pastSetRange: Map<string, ReadonlyArray<unknown>>;
}

const tables = new WeakMap<SceneIR, Statics>();

export function horizonOf(
  ir: SceneIR,
  params: Iterable<string> = Object.keys(ir.params),
): number {
  let longest = 0;
  for (const id of params) {
    const param = own(ir.params, id);
    if (param?.kind === "choice") longest = Math.max(longest, memory(ir, id));
  }
  return ir.duration + longest;
}

function staticsOf(ir: SceneIR): Statics {
  const found = tables.get(ir);
  if (found !== undefined) return found;
  const end = horizonOf(ir);
  const made: Statics = {
    end,
    src: quiet(ir, Math.max(end, 1e-9)),
    tracks: new Map(),
    ids: new Map(),
    shapes: new Map(),
    knots: new Map(),
    culprits: new Map(),
    pastRange: new Map(),
    pastSetRange: new Map(),
  };
  tables.set(ir, made);
  return made;
}

const choiceOf = (ir: SceneIR, id: string): Choice => {
  const param = own(ir.params, id);
  if (param?.kind !== "choice") throw new Error(`param ${id} is not a choice`);
  return param;
};

const rangeOf = (ir: SceneIR, id: string): Range => {
  const param = own(ir.params, id);
  if (param?.kind !== "range") throw new Error(`param ${id} is not a range`);
  return param;
};

function cubicYRange(curve: L.Cubic): readonly [number, number] {
  const { y1, y2 } = curve;
  let lo = 0;
  let hi = 1;
  const evalAt = (s: number) => {
    const u = 1 - s;
    return 3 * u * u * s * y1 + 3 * u * s * s * y2 + s * s * s;
  };
  const a = 3 * y1 - 3 * y2 + 1;
  const b = 2 * (y2 - 2 * y1);
  const c = y1;
  const visit = (s: number) => {
    if (!(s > 0 && s < 1)) return;
    const v = evalAt(s);
    if (v - 1e-12 < lo) lo = v - 1e-12;
    if (v + 1e-12 > hi) hi = v + 1e-12;
  };
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) visit(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const root = Math.sqrt(disc);
      visit((-b + root) / (2 * a));
      visit((-b - root) / (2 * a));
    }
  }
  return [lo, hi];
}

function overshootAmp(input: Choice): number {
  if (input.transition === 0 || input.ease.kind !== "cubic") return 1;
  const [lo, hi] = cubicYRange(input.ease);
  if (lo < 0 || hi >= 2) return Infinity;
  return hi <= 1 ? 1 : (hi / (2 - hi)) * (1 + 1e-12);
}

function progressSpan(
  curve: Ease,
  transition: number,
  age: Span,
): readonly [number, number] {
  if (transition === 0 || age.lo >= transition) return [1, 1];
  const pa = clamp(age.lo / transition, 0, 1);
  const pb = clamp(age.hi / transition, 0, 1);
  switch (curve.kind) {
    case "linear":
      return [pa, pb];
    case "step":
      return age.hi > transition ? [0, 1] : [0, 0];
    case "cubic": {
      if (pa === pb) {
        const value = easeAt(curve, pa);
        return [value, value];
      }
      const scratch = L.cell(pa, pb);
      return L.range(scratch, L.eased(scratch, 0, 1, curve, pa, pb));
    }
  }
}

function rewound(
  input: Choice,
  W: number,
  state: ChoiceState,
  by: number,
): ChoiceState {
  const all: ChoiceState = { kind: "free", now: input.values };
  const T = input.transition;
  switch (state.kind) {
    case "free":
      return all;
    case "settled":
      return W === 0 || by >= W || (input.ease.kind === "step" && W === T)
        ? all
        : {
            kind: "moving",
            now: state.now,
            age: { lo: W - by, hi: Infinity },
            from: free,
          };
    case "moving":
      return state.age.lo >= by
        ? {
            ...state,
            age: {
              lo: state.age.lo - by,
              hi: state.age.hi - by,
              ...(state.age.openLo ? { openLo: true } : {}),
            },
          }
        : all;
  }
}

function rewind(ir: SceneIR, region: Region, by: number): Region {
  if (by <= 0) return region;
  const choices: Record<string, ChoiceState> = {};
  for (const [id, state] of Object.entries(region.choices))
    choices[id] = rewound(choiceOf(ir, id), memory(ir, id), state, by);
  return { choices, ranges: region.ranges };
}

function floor(origin: Origin): number {
  return origin.kind === "moving" ? origin.age.lo + floor(origin.from) : 0;
}

function floorStrict(origin: Origin): boolean {
  return origin.kind === "moving"
    ? Boolean(origin.age.openLo) || floorStrict(origin.from)
    : false;
}

function earliest(state: ChoiceState): number {
  return state.kind === "moving" ? state.age.lo + floor(state.from) : 0;
}

function earliestStrict(state: ChoiceState): boolean {
  return state.kind === "moving"
    ? Boolean(state.age.openLo) || floorStrict(state.from)
    : false;
}

function sums(
  state: ChoiceState | Origin,
  lo: number,
  hi: number,
  into: number[],
): void {
  if (state.kind !== "moving") return;
  const [a, b] = [lo + state.age.lo, hi + state.age.hi];
  into.push(a, b);
  sums(state.from, a, b, into);
}

const caseOf = (binding: Match, value: string, property: Property): Any =>
  own(binding.cases, value) ??
  binding.default ?? { kind: "const", value: defaults[property] };

function casesOf(
  ir: SceneIR,
  binding: Match,
  property: Property,
): ReadonlyArray<Any> {
  const seen = new Set<Any>();
  for (const value of choiceOf(ir, binding.param).values)
    seen.add(caseOf(binding, value, property));
  return [...seen];
}

function chain(
  ir: SceneIR,
  id: string,
  driver: string,
  lo: number,
  hi: number,
): ReadonlyArray<Piece<number>> {
  if (id === driver) return [{ from: lo, to: hi, start: lo, end: hi }];
  const clock = own(ir.clocks, id);
  if (clock === undefined || clock.kind === "since")
    throw new Error(`unknown clock ${id}`);
  const { cuts, branch } = step(clock);
  return chain(ir, clock.parent, driver, lo, hi).flatMap((piece) =>
    reshape(
      piece,
      cuts(Math.min(piece.start, piece.end), Math.max(piece.start, piece.end)),
      branch,
    ),
  );
}

interface Sub {
  readonly a: number;
  readonly z: number;
  readonly u: (r: number) => number;
}

function subsOf(
  ir: SceneIR,
  binding: Keyed,
  driver: string,
  lo: number,
  hi: number,
): ReadonlyArray<Sub> {
  const out: Sub[] = [];
  for (const piece of chain(ir, binding.clock, driver, lo, hi)) {
    const u = (r: number) =>
      piece.to === piece.from
        ? piece.start
        : piece.start +
          ((r - piece.from) / (piece.to - piece.from)) *
            (piece.end - piece.start);
    if (!(piece.to > piece.from) || piece.start === piece.end) {
      out.push({ a: piece.from, z: piece.to, u });
      continue;
    }
    const [ul, uh] = [
      Math.min(piece.start, piece.end),
      Math.max(piece.start, piece.end),
    ];
    const r = (v: number) =>
      piece.from +
      ((v - piece.start) / (piece.end - piece.start)) * (piece.to - piece.from);
    const cuts = binding.keyframes
      .map((kf) => kf.at)
      .filter((at) => at > ul && at < uh)
      .map(r)
      .sort((x, y) => x - y);
    const bounds = [piece.from, ...cuts, piece.to];
    for (let j = 0; j + 1 < bounds.length; j++)
      if (bounds[j + 1]! >= bounds[j]!)
        out.push({ a: bounds[j]!, z: bounds[j + 1]!, u });
  }
  return out;
}

function rangeLins(
  ir: SceneIR,
  binding: Keyed,
  property: Property,
  driver: string,
  span: Span,
  rc: Cell,
): ReadonlyArray<Lin> {
  const width = widthOf(property);
  const lerp = mix[property] as Mix<unknown>;
  const { keyframes } = binding;
  const parts: Lin[][] = Array.from({ length: width }, () => []);
  const point = (u: number) =>
    componentLins(sampleKeyframes(property, keyframes, u, lerp), width).forEach(
      (v, i) => parts[i]!.push(v),
    );
  const subs = subsOf(ir, binding, driver, span.lo, span.hi);
  subs.forEach((sub, index) => {
    if (!(sub.z > sub.a)) {
      point(sub.u(sub.a));
      return;
    }
    const um = sub.u((sub.a + sub.z) / 2);
    const segment = keyframes.findLastIndex((kf) => kf.at <= um);
    if (
      segment < 0 ||
      segment >= keyframes.length - 1 ||
      keyframes[segment]!.ease.kind === "step"
    ) {
      const held =
        segment < 0
          ? keyframes[0]!.value
          : segment >= keyframes.length - 1
            ? keyframes.at(-1)!.value
            : keyframes[segment]!.value;
      const heldBounds = componentBounds(held, width);
      componentLins(held, width).forEach((v, i) => parts[i]!.push(v));
      for (const uEnd of [sub.u(sub.a), sub.u(sub.z)]) {
        const endVal = sampleKeyframes(property, keyframes, uEnd, lerp);
        for (let i = 0; i < width; i++) {
          const [eLo, eHi] = componentRange(endVal, i);
          const [hLo, hHi] = heldBounds[i]!;
          if (eLo < hLo || eHi > hHi) parts[i]!.push(componentLin(endVal, i));
        }
      }
      return;
    }
    const first = keyframes[segment]!;
    const next = keyframes[segment + 1]!;
    const fromBounds = componentBounds(first.value, width);
    const toBounds = componentBounds(next.value, width);
    const p = (r: number) => (sub.u(r) - first.at) / (next.at - first.at);
    if (first.ease.kind === "linear") {
      const [pa, pz] = [p(sub.a), p(sub.z)];
      const slope = (pz - pa) / (sub.z - sub.a);
      for (let i = 0; i < width; i++) {
        const [fLo, fHi] = fromBounds[i]!;
        const [tLo, tHi] = toBounds[i]!;
        if (fLo === fHi && tLo === tHi) {
          const d = tLo - fLo;
          const at = (q: number) => fLo + d * q;
          const x = L.exact(rc, at(pa + (rc.mid - sub.a) * slope), d * slope);
          parts[i]!.push({
            ...x,
            lo: Math.min(at(pa), at(pz)),
            hi: Math.max(at(pa), at(pz)),
          });
        } else {
          parts[i]!.push(
            L.hull(
              rc,
              componentLin(first.value, i),
              componentLin(next.value, i),
            ),
          );
        }
      }
      return;
    }
    const curve = first.ease;
    if (curve.kind !== "cubic") return;
    const [pa, pz] = [p(sub.a), p(sub.z)].sort((x, y) => x - y) as [
      number,
      number,
    ];
    const scratch = L.cell(pa, pz);
    const [e0, e1] =
      pz > pa
        ? L.range(scratch, L.eased(scratch, 0, 1, curve, pa, pz))
        : [easeAt(curve, pa), easeAt(curve, pa)];
    const e = L.interval(e0, e1, rc.symbol(`ease:${index}`));
    for (let i = 0; i < width; i++) {
      const [fLo, fHi] = fromBounds[i]!;
      const [tLo, tHi] = toBounds[i]!;
      if (fLo === fHi && tLo === tHi) {
        parts[i]!.push(L.add(L.lit(fLo), L.scale(e, tLo - fLo)));
      } else {
        const from = componentLin(first.value, i);
        const to = componentLin(next.value, i);
        parts[i]!.push(
          L.hull(
            rc,
            L.hull(rc, from, to),
            L.add(from, L.mul(rc, L.sub(to, from), e)),
          ),
        );
      }
    }
  });
  return parts.map((list, i) => {
    const joined = list
      .slice(1)
      .reduce((acc, x) => L.hull(rc, acc, x), list[0]!);
    if (subs.length <= 1 || !Number.isFinite(joined.c)) return joined;
    const [lo, hi] = L.range(rc, joined);
    return L.radius(rc, joined) > (hi - lo) / 2 + 1e-12
      ? L.interval(lo, hi, rc.symbol(`hull:${i}`))
      : joined;
  });
}

function rangeSet(
  ir: SceneIR,
  binding: Keyed,
  property: Property,
  driver: string,
  span: Span,
): ReadonlyArray<unknown> {
  const lerp = mix[property] as Mix<unknown>;
  const { keyframes } = binding;
  const out = new Set<unknown>();
  for (const sub of subsOf(ir, binding, driver, span.lo, span.hi)) {
    out.add(sampleKeyframes(property, keyframes, sub.u(sub.a), lerp));
    out.add(sampleKeyframes(property, keyframes, sub.u(sub.z), lerp));
    if (!(sub.z > sub.a)) continue;
    const um = sub.u((sub.a + sub.z) / 2);
    const segment = keyframes.findLastIndex((kf) => kf.at <= um);
    out.add(
      segment < 0
        ? keyframes[0]!.value
        : segment >= keyframes.length - 1
          ? keyframes.at(-1)!.value
          : keyframes[segment]!.ease.kind === "step"
            ? keyframes[segment]!.value
            : keyframes[segment + 1]!.value,
    );
  }
  return [...out];
}

function rangeClock(
  ir: SceneIR,
  id: string,
  driver: string,
  span: Span,
  rc: Cell,
): Lin {
  const parts = chain(ir, id, driver, span.lo, span.hi).map((piece) => {
    if (!(piece.to > piece.from)) return L.lit(piece.start);
    const k = (piece.end - piece.start) / (piece.to - piece.from);
    const x = L.exact(rc, piece.start + (rc.mid - piece.from) * k, k);
    return {
      ...x,
      lo: Math.min(piece.start, piece.end),
      hi: Math.max(piece.start, piece.end),
    };
  });
  return parts.slice(1).reduce((acc, x) => L.hull(rc, acc, x), parts[0]!);
}

function rangeCell(cell: Cell, driver: string, tag: string, span: Span): Cell {
  const symbol = (key: string) => cell.share(`range:${driver}|${tag}:${key}`);
  return {
    from: span.lo,
    to: span.hi,
    mid: (span.lo + span.hi) / 2,
    half: (span.hi - span.lo) / 2,
    shift: 0,
    symbol,
    share: symbol,
  };
}

const lift = (cell: Cell, driver: string, rc: Cell, x: Lin): Lin =>
  L.attach({ ...x, k: 0 }, cell.share(`range:${driver}|`), x.k * rc.half);

function sinceCell(
  cell: Cell,
  dim: string | undefined,
  tag: string,
  span: Span,
): Cell {
  const symbol = (key: string) =>
    cell.symbol(
      dim === undefined ? `time:${tag}:${key}` : `${dim}|${tag}:${key}`,
    );
  return {
    from: span.lo,
    to: span.hi,
    mid: (span.lo + span.hi) / 2,
    half: (span.hi - span.lo) / 2,
    shift: 0,
    symbol,
    share: symbol,
  };
}

const liftSince = (
  cell: Cell,
  dim: string | undefined,
  sinceId: string,
  rc: Cell,
  x: Lin,
): Lin =>
  L.attach(
    { ...x, k: 0 },
    cell.symbol(
      dim === undefined ? `time:since:${sinceId}` : `${dim}|since:${sinceId}`,
    ),
    x.k * rc.half,
  );

const sinceClockOf = (
  ir: SceneIR,
  id: string,
): Extract<Clock, { kind: "since" }> => {
  const clock = own(ir.clocks, id);
  if (clock?.kind !== "since")
    throw new Error(`clock ${id} is not a since trigger`);
  return clock;
};

const boundsOf = (cell: Cell, xs: ReadonlyArray<Lin>): Bounds =>
  xs.map((x) =>
    Number.isFinite(x.c) ? L.range(cell, x) : ([-Infinity, Infinity] as const),
  );

const join = (a: Bounds | undefined, b: Bounds): Bounds =>
  a === undefined
    ? b
    : a.map(
        ([lo, hi], i) =>
          [Math.min(lo, b[i]![0]), Math.max(hi, b[i]![1])] as const,
      );

export function regionView(motion: Motion, region: Region): View {
  const { ir } = motion;
  const S = staticsOf(ir);
  const table = L.symbols();
  const sources: Owner[] = [];
  const loose = new Map<string, Owner>();
  const states = new Map<number, Region>([[0, region]]);
  const minTimes = new Map<number, readonly [number, boolean]>();
  const rangeNowCache = new Map<string, ReadonlyArray<Lin>>();
  const rangePastCache = new Map<string, Bounds>();
  const progressCache = new Map<string, readonly [number, number]>();
  const regionAt = (shift: number): Region => {
    const found = states.get(shift);
    if (found !== undefined) return found;
    const made = rewind(ir, region, shift);
    states.set(shift, made);
    return made;
  };
  const minTimeAt = (shift: number): readonly [number, boolean] => {
    const found = minTimes.get(shift);
    if (found !== undefined) return found;
    let limit = -Infinity;
    let strict = false;
    for (const state of Object.values(regionAt(shift).choices)) {
      const value = earliest(state);
      const open = earliestStrict(state);
      if (value > limit) {
        limit = value;
        strict = open;
      } else if (value === limit) {
        strict ||= open;
      }
    }
    const made = [limit, strict] as const;
    minTimes.set(shift, made);
    return made;
  };
  const idOf = (binding: Any): number => {
    const found = S.ids.get(binding);
    if (found !== undefined) return found;
    const key = JSON.stringify(binding);
    const same = S.shapes.get(key);
    const made = same ?? S.shapes.size;
    if (same === undefined) S.shapes.set(key, made);
    S.ids.set(binding, made);
    return made;
  };
  const trackOf = (binding: Keyed, property: Property): Track<unknown> => {
    let row = S.tracks.get(binding);
    if (row === undefined) {
      row = new Map();
      S.tracks.set(binding, row);
    }
    const found = row.get(property);
    if (found !== undefined) return found;
    const made = keyed(S.src, property, binding as never) as Track<unknown>;
    row.set(property, made);
    return made;
  };
  const stateOf = (r: Region, id: string): ChoiceState =>
    own(r.choices, id) ?? { kind: "free", now: choiceOf(ir, id).values };
  const spanOf = (r: Region, id: string): Span => {
    const found = own(r.ranges, id);
    if (found !== undefined) return found;
    const param = rangeOf(ir, id);
    return { lo: param.min, hi: param.max };
  };

  const sinceSpan = (
    r: Region,
    id: string,
  ): { readonly span: Span; readonly dim: string | undefined } => {
    const clock = sinceClockOf(ir, id);
    const D = clock.duration;
    const fires = (current: string, before: string): boolean =>
      clock.edge === "enter"
        ? current === clock.value && before !== clock.value
        : before === clock.value && current !== clock.value;
    const state = stateOf(r, clock.param);
    if (state.kind === "settled")
      return { span: { lo: D, hi: D }, dim: undefined };
    if (state.kind === "free")
      return { span: { lo: 0, hi: D }, dim: `choice:${clock.param}:0` };
    let current = state.now;
    let age = state.age;
    let prior = state.from;
    let depth = 0;
    let lo = 0;
    let hi = 0;
    let widest = 0;
    let widestWidth = -1;
    for (;;) {
      const width = age.hi - age.lo;
      if (width > widestWidth) {
        widestWidth = width;
        widest = depth;
      }
      lo += age.lo;
      hi += age.hi;
      if (prior.kind === "free") {
        if (lo >= D) return { span: { lo: D, hi: D }, dim: undefined };
        return {
          span: { lo: Math.min(lo, D), hi: D },
          dim: `choice:${clock.param}:${depth + 1}`,
        };
      }
      if (fires(current, prior.value)) {
        if (lo >= D) return { span: { lo: D, hi: D }, dim: undefined };
        return {
          span: { lo: Math.min(lo, D), hi: Math.min(hi, D) },
          dim: `age:${clock.param}:${widest}`,
        };
      }
      if (lo >= D || prior.kind === "settled")
        return { span: { lo: D, hi: D }, dim: undefined };
      current = prior.value;
      age = prior.age;
      prior = prior.from;
      depth++;
    }
  };

  const past = (
    binding: Any,
    property: Property,
    from: number,
    to: number,
    lens?: Region,
    top?: string,
  ): Bounds => {
    const width = widthOf(property);
    switch (binding.kind) {
      case "const":
        return componentBounds(binding.value, width);
      case "keyframes": {
        const driver = rangeDriver(ir, binding.clock);
        const scratch = L.cell(from, to);
        if (driver !== undefined) {
          const param = rangeOf(ir, driver);
          const span =
            lens === undefined
              ? { lo: param.min, hi: param.max }
              : spanOf(lens, driver);
          const cache = lens === undefined ? S.pastRange : rangePastCache;
          const key = `${idOf(binding)}\u0000${property}\u0000${span.lo}\u0000${span.hi}`;
          const cached = cache.get(key);
          if (cached !== undefined) return cached;
          const rc = rangeCell(scratch, driver, "past", span);
          const made = boundsOf(
            rc,
            rangeLins(ir, binding, property, driver, span, rc),
          );
          cache.set(key, made);
          return made;
        }
        const trigger = sinceDriver(ir, binding.clock);
        if (trigger !== undefined) {
          const clock = sinceClockOf(ir, trigger);
          const span: Span = { lo: 0, hi: clock.duration };
          const key = `since:${idOf(binding)}\u0000${property}`;
          const cached = S.pastRange.get(key);
          if (cached !== undefined) return cached;
          const rc = sinceCell(scratch, undefined, "past", span);
          const made = boundsOf(
            rc,
            rangeLins(ir, binding, property, trigger, span, rc),
          );
          S.pastRange.set(key, made);
          return made;
        }
        const track = trackOf(binding, property);
        const x = track.over(scratch) as Lin | ReadonlyArray<Lin>;
        let out = boundsOf(
          scratch,
          width === 1 ? [x as Lin] : (x as ReadonlyArray<Lin>),
        );
        if (to > from) {
          out = join(out, componentBounds(track.at(from), width));
          out = join(out, componentBounds(track.at(to), width));
        }
        return out;
      }
      case "match": {
        const param = choiceOf(ir, binding.param);
        const state =
          lens === undefined || binding.param === top
            ? undefined
            : own(lens.choices, binding.param);
        if (state?.kind === "settled")
          return past(
            caseOf(binding, state.now, property),
            property,
            from,
            to,
            lens,
            top,
          );
        const amp = overshootAmp(param);
        const start = param.transition === 0 ? from : Math.min(0, from);
        let out: Bounds | undefined;
        for (const each of casesOf(ir, binding, property))
          out = join(out, past(each, property, start, to, lens, top));
        if (amp === 1) return out!;
        return out!.map(([lo, hi]) => {
          if (lo === hi) return [lo, hi] as const;
          if (
            !Number.isFinite(lo) ||
            !Number.isFinite(hi) ||
            !Number.isFinite(amp)
          )
            return [-Infinity, Infinity] as const;
          const mid = (lo + hi) / 2;
          const half = ((hi - lo) / 2) * amp;
          return [mid - half, mid + half] as const;
        });
      }
    }
  };

  const pastSet = (
    binding: Any,
    property: Property,
    from: number,
    to: number,
    into: Set<unknown>,
  ): void => {
    switch (binding.kind) {
      case "const":
        into.add(binding.value);
        return;
      case "keyframes": {
        const driver = rangeDriver(ir, binding.clock);
        if (driver !== undefined) {
          const param = rangeOf(ir, driver);
          const key = `${idOf(binding)}\u0000${property}`;
          let vals = S.pastSetRange.get(key);
          if (vals === undefined) {
            vals = rangeSet(ir, binding, property, driver, {
              lo: param.min,
              hi: param.max,
            });
            S.pastSetRange.set(key, vals);
          }
          for (const value of vals) into.add(value);
          return;
        }
        const trigger = sinceDriver(ir, binding.clock);
        if (trigger !== undefined) {
          const clock = sinceClockOf(ir, trigger);
          const key = `since:${idOf(binding)}\u0000${property}`;
          let vals = S.pastSetRange.get(key);
          if (vals === undefined) {
            vals = rangeSet(ir, binding, property, trigger, {
              lo: 0,
              hi: clock.duration,
            });
            S.pastSetRange.set(key, vals);
          }
          for (const value of vals) into.add(value);
          return;
        }
        const track = trackOf(binding, property);
        for (const value of values(track, L.cell(from, to))) into.add(value);
        if (to > from) {
          into.add(track.at(from));
          into.add(track.at(to));
        }
        return;
      }
      case "match": {
        const start =
          choiceOf(ir, binding.param).transition === 0
            ? from
            : Math.min(0, from);
        for (const each of casesOf(ir, binding, property))
          pastSet(each, property, start, to, into);
      }
    }
  };

  const nestings = new Map<Any, ReadonlyArray<string>>();
  const nested = (binding: Any): ReadonlyArray<string> => {
    const found = nestings.get(binding);
    if (found !== undefined) return found;
    const into = new Set<string>();
    if (binding.kind === "match")
      for (const each of casesOf(ir, binding, "opacity"))
        referenced(ir, each, into);
    else referenced(ir, binding, into);
    const made = [...into].sort();
    nestings.set(binding, made);
    return made;
  };

  const fixed = (
    cell: Cell,
    binding: Any,
    property: Property,
    lo0: number,
    hi0: number,
    key: string,
    top: string,
  ): ReadonlyArray<Lin> => {
    const bounds = past(binding, property, lo0, hi0);
    const others = nested(binding).filter((id) => id !== top);
    const own =
      others.length === 0
        ? undefined
        : past(binding, property, lo0, hi0, region, top);
    return bounds.map(([lo, hi], i) => {
      if (!(Number.isFinite(lo) && Number.isFinite(hi))) return L.unbounded;
      const x = L.interval(lo, hi, cell.symbol(`${key}:${i}`));
      if (own === undefined || x.e.length === 0) return x;
      const whole = (hi - lo) / 2;
      const mine = Math.min(whole, (own[i]![1] - own[i]![0]) / 2);
      const rest = (whole - mine) / others.length;
      if (!(rest > 0)) return x;
      const base: Lin = { c: x.c, k: 0, e: [], r: 0, lo, hi };
      const source = key.slice(0, key.indexOf("|"));
      return others.reduce(
        (acc, id) =>
          L.attach(acc, cell.symbol(`past:${id}@${source}|${key}:${i}`), rest),
        L.attach(base, cell.symbol(`${key}:${i}`), mine),
      );
    });
  };

  const progress = (
    cell: Cell,
    input: string,
    depth: number,
    age: Span,
  ): Lin => {
    const key = `${input}\u0000${age.lo}\u0000${age.hi}`;
    let span = progressCache.get(key);
    if (span === undefined) {
      const choice = choiceOf(ir, input);
      span = progressSpan(choice.ease, choice.transition, age);
      progressCache.set(key, span);
    }
    return L.interval(span[0], span[1], cell.symbol(`age:${input}:${depth}|`));
  };

  const blend = (
    cell: Cell,
    from: ReadonlyArray<Lin>,
    to: ReadonlyArray<Lin>,
    e: Lin,
  ): ReadonlyArray<Lin> =>
    to.map((t, i) => {
      const f = from[i]!;
      if (!Number.isFinite(f.c) || !Number.isFinite(t.c)) return L.unbounded;
      return L.add(f, L.mul(cell, L.sub(t, f), e));
    });

  const sharedChoice = (
    cell: Cell,
    binding: Match,
    property: Property,
    depth: number,
  ): ReadonlyArray<Lin> | undefined => {
    const param = choiceOf(ir, binding.param);
    const consts: unknown[] = [];
    for (const value of param.values) {
      const each = caseOf(binding, value, property);
      if (each.kind !== "const") return undefined;
      consts.push(each.value);
    }
    const width = widthOf(property);
    for (const value of consts) {
      for (let i = 0; i < width; i++) {
        const [lo, hi] = componentRange(value, i);
        if (lo !== hi) return undefined;
      }
    }
    const amp = overshootAmp(param);
    const wLo = 0.5 - 0.5 * amp;
    const wHi = 0.5 + 0.5 * amp;
    return Array.from({ length: width }, (_, i) => {
      const vals = consts.map((v) => componentRange(v, i)[0]);
      const vMin = Math.min(...vals);
      const vMax = Math.max(...vals);
      if (vMin === vMax) return L.lit(vMin);
      if (!Number.isFinite(amp)) return L.unbounded;
      const span = vMax - vMin;
      const raw = vals.map((v) => (v - vMin) / span);
      const first = raw.find((q) => q !== 0.5);
      const flip = first !== undefined && first > 0.5;
      const canon = flip ? raw.map((q) => 1 - q) : raw;
      const u = L.interval(
        wLo,
        wHi,
        cell.symbol(`choice:${binding.param}:${depth}|n:${canon.join(",")}`),
      );
      return flip
        ? L.sub(L.lit(vMax), L.scale(u, span))
        : L.add(L.lit(vMin), L.scale(u, span));
    });
  };

  const origin = (
    cell: Cell,
    binding: Match,
    property: Property,
    state: Origin,
    s0: number,
    s1: number,
    depth: number,
  ): ReadonlyArray<Lin> => {
    const lo = Math.max(0, s0);
    const hi = Math.max(lo, s1);
    const id = idOf(binding);
    const param = binding.param;
    switch (state.kind) {
      case "settled":
        return fixed(
          cell,
          caseOf(binding, state.value, property),
          property,
          lo,
          hi,
          `age:${param}:${depth - 1}|${id}`,
          param,
        );
      case "free":
        return (
          sharedChoice(cell, binding, property, depth) ??
          fixed(
            cell,
            binding,
            property,
            lo,
            hi,
            `choice:${param}:${depth}|${id}`,
            param,
          )
        );
      case "moving": {
        const target = fixed(
          cell,
          caseOf(binding, state.value, property),
          property,
          lo,
          hi,
          `age:${param}:${depth - 1}|${id}`,
          param,
        );
        const choice = choiceOf(ir, param);
        if (choice.transition === 0 || state.age.lo >= choice.transition)
          return target;
        const before = origin(
          cell,
          binding,
          property,
          state.from,
          lo - state.age.hi,
          hi - state.age.lo,
          depth + 1,
        );
        return blend(
          cell,
          before,
          target,
          progress(cell, param, depth, state.age),
        );
      }
    }
  };

  const originSet = (
    binding: Match,
    property: Property,
    state: Origin,
    s0: number,
    s1: number,
    into: Set<unknown>,
  ): void => {
    const lo = Math.max(0, s0);
    const hi = Math.max(lo, s1);
    switch (state.kind) {
      case "settled":
        return pastSet(
          caseOf(binding, state.value, property),
          property,
          lo,
          hi,
          into,
        );
      case "free":
        return pastSet(binding, property, lo, hi, into);
      case "moving": {
        const param = choiceOf(ir, binding.param);
        if (param.transition === 0 || state.age.lo >= param.transition)
          return pastSet(
            caseOf(binding, state.value, property),
            property,
            lo,
            hi,
            into,
          );
        const shows = movingShows(param, state.age);
        if (shows.target)
          pastSet(
            caseOf(binding, state.value, property),
            property,
            lo,
            hi,
            into,
          );
        if (shows.origin)
          originSet(
            binding,
            property,
            state.from,
            lo - state.age.hi,
            hi - state.age.lo,
            into,
          );
      }
    }
  };

  const now = (
    cell: Cell,
    r: Region,
    binding: Any,
    property: Property,
  ): ReadonlyArray<Lin> => {
    const width = widthOf(property);
    switch (binding.kind) {
      case "const":
        return componentLins(binding.value, width);
      case "keyframes": {
        const driver = rangeDriver(ir, binding.clock);
        if (driver !== undefined) {
          const span = spanOf(r, driver);
          const id = idOf(binding);
          const key = `${id}\u0000${property}\u0000${span.lo}\u0000${span.hi}`;
          const cached = rangeNowCache.get(key);
          if (cached !== undefined) return cached;
          const rc = rangeCell(cell, driver, String(id), span);
          const made = rangeLins(ir, binding, property, driver, span, rc).map(
            (x) => lift(cell, driver, rc, x),
          );
          rangeNowCache.set(key, made);
          return made;
        }
        const trigger = sinceDriver(ir, binding.clock);
        if (trigger !== undefined) {
          const { span, dim } = sinceSpan(r, trigger);
          const id = idOf(binding);
          const key = `since:${id}\u0000${property}\u0000${cell.shift}\u0000${span.lo}\u0000${span.hi}\u0000${dim ?? ""}`;
          const cached = rangeNowCache.get(key);
          if (cached !== undefined) return cached;
          const rc = sinceCell(cell, dim, String(id), span);
          const made = rangeLins(ir, binding, property, trigger, span, rc).map(
            (x) => liftSince(cell, dim, trigger, rc, x),
          );
          rangeNowCache.set(key, made);
          return made;
        }
        const x = trackOf(binding, property).over(cell) as
          | Lin
          | ReadonlyArray<Lin>;
        return width === 1 ? [x as Lin] : (x as ReadonlyArray<Lin>);
      }
      case "match": {
        const state = stateOf(r, binding.param);
        switch (state.kind) {
          case "settled":
            return now(cell, r, caseOf(binding, state.now, property), property);
          case "free":
            return (
              sharedChoice(cell, binding, property, 0) ??
              fixed(
                cell,
                binding,
                property,
                cell.from,
                cell.to,
                `choice:${binding.param}:0|${idOf(binding)}`,
                binding.param,
              )
            );
          case "moving": {
            const target = now(
              cell,
              r,
              caseOf(binding, state.now, property),
              property,
            );
            const choice = choiceOf(ir, binding.param);
            if (choice.transition === 0 || state.age.lo >= choice.transition)
              return target;
            const before = origin(
              cell,
              binding,
              property,
              state.from,
              cell.from - state.age.hi,
              cell.to - state.age.lo,
              1,
            );
            return blend(
              cell,
              before,
              target,
              progress(cell, binding.param, 0, state.age),
            );
          }
        }
      }
    }
  };

  const nowSet = (
    cell: Cell,
    r: Region,
    binding: Any,
    property: Property,
    into: Set<unknown>,
  ): void => {
    switch (binding.kind) {
      case "const":
        into.add(binding.value);
        return;
      case "keyframes": {
        const driver = rangeDriver(ir, binding.clock);
        if (driver !== undefined) {
          for (const value of rangeSet(
            ir,
            binding,
            property,
            driver,
            spanOf(r, driver),
          ))
            into.add(value);
          return;
        }
        const trigger = sinceDriver(ir, binding.clock);
        if (trigger !== undefined) {
          for (const value of rangeSet(
            ir,
            binding,
            property,
            trigger,
            sinceSpan(r, trigger).span,
          ))
            into.add(value);
          return;
        }
        for (const value of values(trackOf(binding, property), cell))
          into.add(value);
        return;
      }
      case "match": {
        const state = stateOf(r, binding.param);
        switch (state.kind) {
          case "settled":
            return nowSet(
              cell,
              r,
              caseOf(binding, state.now, property),
              property,
              into,
            );
          case "free":
            return pastSet(binding, property, cell.from, cell.to, into);
          case "moving": {
            const param = choiceOf(ir, binding.param);
            if (param.transition === 0 || state.age.lo >= param.transition)
              return nowSet(
                cell,
                r,
                caseOf(binding, state.now, property),
                property,
                into,
              );
            const shows = movingShows(param, state.age);
            if (shows.target)
              nowSet(
                cell,
                r,
                caseOf(binding, state.now, property),
                property,
                into,
              );
            if (shows.origin)
              originSet(
                binding,
                property,
                state.from,
                cell.from - state.age.hi,
                cell.to - state.age.lo,
                into,
              );
          }
        }
      }
    }
  };

  const bindingOf = (layer: string, property: Property): Any | undefined =>
    own(ir.bindings, layer)?.[property] as Any | undefined;

  const derived = (layer: string, property: Property): boolean => {
    const found = own(ir.layers, layer);
    if (found === undefined) throw new Error(`unknown layer ${layer}`);
    return property === "size" && found.kind === "text";
  };

  const culprits = (
    layer: string,
    property: Property,
  ): ReadonlyArray<string> => {
    const key = `${layer}\u0000${property}`;
    const cached = S.culprits.get(key);
    if (cached !== undefined) return cached;
    const binding = bindingOf(
      layer,
      derived(layer, property) ? "content" : property,
    );
    if (binding === undefined) {
      S.culprits.set(key, []);
      return [];
    }
    const found = new Set<string>();
    referenced(ir, binding, found);
    const made = [...found].sort();
    S.culprits.set(key, made);
    return made;
  };

  const memo = new WeakMap<Cell, Map<string, unknown>>();
  const remember = <V>(cell: Cell, key: string, make: () => V): V => {
    let row = memo.get(cell);
    if (row === undefined) {
      row = new Map();
      memo.set(cell, row);
    }
    if (row.has(key)) return row.get(key) as V;
    const made = make();
    row.set(key, made);
    return made;
  };

  const contentOf = (cell: Cell, layer: string): ReadonlyArray<string> =>
    remember(cell, `${layer}\u0000content`, () => {
      const binding = bindingOf(layer, "content");
      if (binding === undefined) return [defaults.content];
      const into = new Set<unknown>();
      nowSet(cell, regionAt(cell.shift), binding, "content", into);
      return [...into] as ReadonlyArray<string>;
    });

  const textBoxes = (cell: Cell, layer: string): ReadonlyArray<Box> =>
    contentOf(cell, layer).map((content) => textBoxOf(ir, layer, content));

  const spread = (
    cell: Cell,
    lo: number,
    hi: number,
    layer: string,
    tag: string,
  ): Lin => {
    const blamed = culprits(layer, "content");
    const keys =
      blamed.length === 0
        ? [`time:${tag}`]
        : blamed.map((id) => `param:${id}|${tag}`);
    const w = (hi - lo) / 2 / keys.length;
    return keys.reduce<Lin>(
      (acc, key) => {
        const symbol = cell.symbol(key);
        sources[symbol] ??= { kind: "property", layer, property: "content" };
        return L.attach(acc, symbol, w);
      },
      { c: (lo + hi) / 2, k: 0, e: [], r: 0, lo, hi },
    );
  };

  const textSize = (cell: Cell, layer: string): ReadonlyArray<Lin> => {
    const sizes = textBoxes(cell, layer).map(sizeOf);
    return [0, 1].map((i) => {
      const vals = sizes.map((size) => size[i]!);
      const [lo, hi] = [Math.min(...vals), Math.max(...vals)];
      return lo === hi
        ? L.lit(lo)
        : spread(cell, lo, hi, layer, `size:${layer}:${i}`);
    });
  };

  const over = <P extends Property>(
    layer: string,
    property: P,
    cell: Cell,
  ): Possible<P> =>
    remember(cell, `${layer}\u0000${property}`, () => {
      if (property === "content") return contentOf(cell, layer);
      const binding = bindingOf(layer, property);
      const r = regionAt(cell.shift);
      if (isDiscrete(property)) {
        if (binding === undefined) return [defaults[property]];
        const into = new Set<unknown>();
        nowSet(cell, r, binding, property, into);
        return [...into];
      }
      const xs = derived(layer, property)
        ? textSize(cell, layer)
        : binding === undefined
          ? componentLins(defaults[property], widthOf(property))
          : now(cell, r, binding, property);
      for (const x of xs) {
        if (!Number.isFinite(x.c) || (x.r > 0 && x.e.length === 0))
          loose.set(`${layer}\u0000${property}`, {
            kind: "property",
            layer,
            property,
          });
        for (let i = 0; i < x.e.length; i += 2)
          sources[x.e[i]!] ??= { kind: "property", layer, property };
      }
      return widthOf(property) === 1 ? xs[0]! : xs;
    }) as Possible<P>;

  const knotsOf = (layer: string, property: Property): ArrayLike<number> => {
    const key = `${layer}\u0000${property}`;
    const found = S.knots.get(key);
    if (found !== undefined) return found;
    const target = derived(layer, property) ? "content" : property;
    const marks: number[] = [];
    const walk = (binding: Any) => {
      if (binding.kind === "keyframes") {
        if (clockParam(ir, binding.clock) === undefined)
          for (const k of Array.from(trackOf(binding, target).knots))
            marks.push(k);
      } else if (binding.kind === "match")
        casesOf(ir, binding, target).forEach(walk);
    };
    const binding = bindingOf(layer, target);
    if (binding !== undefined) walk(binding);
    const made = Float64Array.from(new Set(marks)).sort();
    S.knots.set(key, made);
    return made;
  };

  const thresholds: number[] = [];
  for (const state of Object.values(region.choices))
    sums(state, 0, 0, thresholds);

  const view: View = {
    ir,
    knots: knotsOf,
    over,
    blame: (symbol) => table.keys[symbol],
    cause: (symbol) => {
      const dim = dimOf(table.keys[symbol]!);
      const param = dim === undefined ? undefined : parseDim(dim)?.id;
      const source = sources[symbol];
      if (param === undefined) return source;
      return source === undefined
        ? { kind: "param", param }
        : { ...source, param };
    },
    loose: () =>
      [...loose.values()].flatMap((source): ReadonlyArray<Cause> => {
        const params = culprits(source.layer, source.property);
        return params.length === 0
          ? [source]
          : params.map((param) => ({ ...source, param }));
      }),
    cell: (from, to) => L.cell(from, to, table),
    frame: undefined,
    clockKnots: (id) =>
      clockParam(ir, id) === undefined ? S.src.timing(id).line.knots : [],
    clock: (id, cell) => {
      const driver = rangeDriver(ir, id);
      if (driver !== undefined) {
        const span = spanOf(regionAt(cell.shift), driver);
        const rc = rangeCell(cell, driver, `clock:${id}`, span);
        return lift(cell, driver, rc, rangeClock(ir, id, driver, span, rc));
      }
      const trigger = sinceDriver(ir, id);
      if (trigger !== undefined) {
        const { span, dim } = sinceSpan(regionAt(cell.shift), trigger);
        const rc = sinceCell(cell, dim, `clock:${id}`, span);
        return liftSince(
          cell,
          dim,
          trigger,
          rc,
          rangeClock(ir, id, trigger, span, rc),
        );
      }
      return clockLin(S.src.timing(id), cell);
    },
    changes: () => [],
    choices: (input, cell) => {
      const state = stateOf(regionAt(cell.shift), input);
      return state.kind === "free" ? state.now : [state.now];
    },
    settled: (input, cell) => {
      const T = choiceOf(ir, input).transition;
      const state = stateOf(regionAt(cell.shift), input);
      if (T === 0 || state.kind === "settled") return [true];
      if (state.kind === "free") return [true, false];
      return state.age.lo >= T
        ? [true]
        : state.age.hi <= T
          ? [false]
          : [true, false];
    },
    marks: () => thresholds,
    empty: (cell) => {
      const [limit, strict] = minTimeAt(cell.shift);
      return limit > cell.to || (strict && limit === cell.to);
    },
    culprits,
    textBox: (layer, cell) =>
      remember(cell, `${layer}\u0000textBox`, () =>
        sidesOf(textBoxes(cell, layer), (lo, hi, side) =>
          spread(cell, lo, hi, layer, `box:${layer}:${side}`),
        ),
      ),
  };
  return view;
}

function movingShows(
  input: Choice,
  age: Span,
): {
  readonly target: boolean;
  readonly origin: boolean;
} {
  if (input.ease.kind === "step")
    return {
      target: age.hi > input.transition,
      origin: age.lo < input.transition,
    };
  return {
    target: age.hi > 0,
    origin: age.lo <= 0 && !age.openLo,
  };
}

export function initialRegion(ir: SceneIR, params: Iterable<string>): Region {
  const choices: Record<string, ChoiceState> = {};
  const ranges: Record<string, Span> = {};
  for (const id of params) {
    const param = own(ir.params, id);
    if (param === undefined) continue;
    if (param.kind === "choice")
      choices[id] = { kind: "free", now: param.values };
    else ranges[id] = { lo: param.min, hi: param.max };
  }
  return { choices, ranges };
}

export function witness(ir: SceneIR, region: Region, time: number): Trace {
  const params: Record<string, string | number> = {};
  const events: Event[] = [];
  for (const [id, span] of Object.entries(region.ranges))
    params[id] = (span.lo + span.hi) / 2;
  for (const [id, state] of Object.entries(region.choices)) {
    const param = choiceOf(ir, id);
    const settle = (value: string) => {
      params[id] = value;
    };
    const realise = (value: string, age: Span, from: Origin, t: number) => {
      const room = t - floor(from);
      const mid = (age.lo + age.hi) / 2;
      const cap =
        floorStrict(from) && room > age.lo ? (age.lo + room) / 2 : room;
      const a = Math.max(age.lo, Math.min(mid, cap));
      const at = t - a;
      events.push({ kind: "choose", at, param: id, value });
      if (from.kind === "settled") settle(from.value);
      else if (from.kind === "moving")
        realise(from.value, from.age, from.from, at);
      else settle(param.initial);
    };
    if (state.kind === "free")
      settle(state.now.includes(param.initial) ? param.initial : state.now[0]!);
    else if (state.kind === "settled") settle(state.now);
    else realise(state.now, state.age, state.from, time);
  }
  return { time, params, events: events.toSorted((a, b) => a.at - b.at) };
}

export function variants(
  ir: SceneIR,
  region: Region,
  time: number,
  limit: number,
): ReadonlyArray<Trace> {
  const base = witness(ir, region, time);
  const out: Trace[] = [base];
  for (const [id, span] of Object.entries(region.ranges)) {
    for (const value of [span.lo, span.hi]) {
      if (out.length >= limit || value === base.params[id]) continue;
      out.push({
        time,
        params: { ...base.params, [id]: value },
        events: base.events,
      });
    }
  }
  for (const clock of Object.values(ir.clocks)) {
    if (clock.kind !== "since" || out.length >= limit) continue;
    if (!Object.hasOwn(region.choices, clock.param)) continue;
    const param = choiceOf(ir, clock.param);
    const other = param.values.find((v) => v !== clock.value);
    if (other === undefined) continue;
    const fire = Math.max(0, time - clock.duration / 2);
    const prep = Math.max(0, fire - 1e-4);
    const [first, second] =
      clock.edge === "enter" ? [other, clock.value] : [clock.value, other];
    const extra: Event[] = [
      { kind: "choose", at: prep, param: clock.param, value: first },
      { kind: "choose", at: fire, param: clock.param, value: second },
    ];
    out.push({
      time,
      params: base.params,
      events: [...base.events, ...extra].toSorted((a, b) => a.at - b.at),
    });
  }
  const starts = base.events
    .filter((event) => event.at <= time)
    .map((event) => event.at);
  for (const start of starts) {
    const at = (start + time) / 2;
    for (const [id, state] of Object.entries(region.choices)) {
      if (state.kind === "moving") continue;
      const param = choiceOf(ir, id);
      const current =
        state.kind === "settled"
          ? state.now
          : state.now.includes(param.initial)
            ? param.initial
            : state.now[0]!;
      for (const value of param.values) {
        if (value === current || out.length >= limit) continue;
        const events: Event[] = [
          ...base.events,
          { kind: "choose", at, param: id, value: current },
        ];
        out.push({
          time,
          params: { ...base.params, [id]: value },
          events: events.toSorted((a, b) => a.at - b.at),
        });
      }
    }
    for (const [id, span] of Object.entries(region.ranges)) {
      const param = rangeOf(ir, id);
      for (const value of [param.min, param.max]) {
        if (out.length >= limit) continue;
        const events: Event[] = [
          ...base.events,
          { kind: "set", at, param: id, value: (span.lo + span.hi) / 2 },
        ];
        out.push({
          time,
          params: { ...base.params, [id]: value },
          events: events.toSorted((a, b) => a.at - b.at),
        });
      }
    }
  }
  return out;
}

interface Dim {
  readonly kind: "choice" | "age" | "range" | "param";
  readonly id: string;
  readonly depth: number;
}

export function dimOf(key: string): string | undefined {
  if (key.startsWith("time:") || key.startsWith("mix:")) return undefined;
  const bar = key.indexOf("|");
  return bar < 0 ? undefined : key.slice(0, bar);
}

function parseDim(dim: string): Dim | undefined {
  const colon = dim.indexOf(":");
  if (colon < 0) return undefined;
  const kind = dim.slice(0, colon);
  const rest = dim.slice(colon + 1);
  if (kind === "range" || kind === "param") return { kind, id: rest, depth: 0 };
  if (kind !== "choice" && kind !== "age") return undefined;
  const last = rest.lastIndexOf(":");
  if (last < 0) return undefined;
  return { kind, id: rest.slice(0, last), depth: Number(rest.slice(last + 1)) };
}

const ageSplits = 64;
const rangeSplits = 1024;

const halves = (span: Span): ReadonlyArray<Span> => {
  const mid = (span.lo + span.hi) / 2;
  return [
    { lo: span.lo, hi: mid, ...(span.openLo ? { openLo: true } : {}) },
    { lo: mid, hi: span.hi },
  ];
};

function at(
  state: ChoiceState | Origin,
  depth: number,
): ChoiceState | Origin | undefined {
  let current: ChoiceState | Origin = state;
  for (let i = 0; i < depth; i++) {
    if (current.kind !== "moving") return undefined;
    current = current.from;
  }
  return current;
}

function replace(
  state: ChoiceState,
  depth: number,
  make: (old: Origin) => Origin,
): ChoiceState {
  if (state.kind !== "moving") return state;
  const swap = (o: Origin, d: number): Origin =>
    d === 0
      ? make(o)
      : o.kind === "moving"
        ? { ...o, from: swap(o.from, d - 1) }
        : o;
  return depth === 1
    ? { ...state, from: make(state.from) }
    : { ...state, from: swap(state.from, depth - 1) };
}

function retime(state: ChoiceState, depth: number, age: Span): ChoiceState {
  if (depth === 0) return state.kind === "moving" ? { ...state, age } : state;
  return replace(state, depth, (o) =>
    o.kind === "moving" ? { ...o, age } : o,
  );
}

function cutInside(age: Span, cuts: ReadonlyArray<number>): number | undefined {
  const mid = (age.lo + age.hi) / 2;
  let best: number | undefined;
  let bestDist = Infinity;
  for (const c of cuts) {
    if (c > age.lo && c < age.hi) {
      const dist = Math.abs(c - mid);
      if (dist < bestDist) {
        best = c;
        bestDist = dist;
      }
    }
  }
  return best;
}

const zeroSplit = (input: Choice, age: Span): boolean =>
  input.transition > 0 &&
  input.ease.kind !== "step" &&
  age.lo === 0 &&
  age.hi > 0 &&
  !age.openLo;

function splitAge(
  input: Choice,
  age: Span,
  cuts: ReadonlyArray<number>,
  discrete: boolean,
): ReadonlyArray<Span> {
  if (discrete && zeroSplit(input, age))
    return [
      { lo: 0, hi: 0 },
      { lo: 0, hi: age.hi, openLo: true },
    ];
  const c = cutInside(age, cuts);
  if (c !== undefined)
    return [
      { lo: age.lo, hi: c, ...(age.openLo ? { openLo: true } : {}) },
      { lo: c, hi: age.hi },
    ];
  return halves(age);
}

function hasSince(ir: SceneIR, param: string): boolean {
  for (const clock of Object.values(ir.clocks))
    if (clock.kind === "since" && clock.param === param) return true;
  return false;
}

function hasDiscrete(ir: SceneIR, param: string): boolean {
  const found = new Set<string>();
  for (const bindings of Object.values(ir.bindings)) {
    for (const property of ["visible", "content"] as const) {
      const binding = bindings[property];
      if (binding === undefined) continue;
      found.clear();
      referenced(ir, binding, found);
      if (found.has(param)) return true;
    }
  }
  return false;
}

function refineChoice(
  input: Choice,
  W: number,
  cutPoints: ReadonlyArray<number>,
  triggers: boolean,
  discrete: boolean,
  state: ChoiceState,
  dim: Dim | undefined,
  overlap: number,
  coarse: boolean,
): ReadonlyArray<ChoiceState> | undefined {
  const opening = (): ReadonlyArray<ChoiceState> | undefined => {
    if (state.kind !== "free") return undefined;
    if (W === 0)
      return state.now.map((value): ChoiceState => ({
        kind: "settled",
        now: value,
      }));
    if (state.now.length > 1)
      return state.now.map((value): ChoiceState => ({
        kind: "free",
        now: [value],
      }));
    const value = state.now[0]!;
    return [
      { kind: "settled", now: value },
      { kind: "moving", now: value, age: { lo: 0, hi: W }, from: free },
    ];
  };
  const deepen = (depth: number): ReadonlyArray<ChoiceState> | undefined => {
    if (depth < 1 || depth > overlap || at(state, depth)?.kind !== "free")
      return undefined;
    const parent = at(state, depth - 1);
    const skipZero =
      !triggers &&
      input.ease.kind !== "step" &&
      parent?.kind === "moving" &&
      parent.age.lo === 0 &&
      parent.age.hi === 0;
    const settled = input.values.map((value) =>
      replace(state, depth, (): Origin => ({ kind: "settled", value })),
    );
    const moving = input.values.map((value) =>
      replace(state, depth, (): Origin => ({
        kind: "moving",
        value,
        age: skipZero ? { lo: 0, hi: W, openLo: true } : { lo: 0, hi: W },
        from: free,
      })),
    );
    return [...settled, ...moving];
  };
  const bisect = (depth: number): ReadonlyArray<ChoiceState> | undefined => {
    const found = at(state, depth);
    if (depth >= overlap || found?.kind !== "moving") return undefined;
    const splitZero = discrete && zeroSplit(input, found.age);
    const special = splitZero || cutInside(found.age, cutPoints) !== undefined;
    if (!special && !(found.age.hi - found.age.lo > W / ageSplits))
      return undefined;
    return splitAge(input, found.age, cutPoints, discrete).map((age) =>
      retime(state, depth, age),
    );
  };
  if (
    dim?.kind === "choice" &&
    (dim.depth === 0
      ? state.kind === "free"
      : at(state, dim.depth)?.kind === "free")
  )
    return dim.depth === 0 ? opening() : deepen(dim.depth);
  if (dim?.kind === "age" && at(state, dim.depth)?.kind === "moving")
    return bisect(dim.depth);
  const first = opening();
  if (first !== undefined) return first;
  if (
    state.kind === "moving" &&
    ((discrete && zeroSplit(input, state.age)) ||
      cutInside(state.age, cutPoints) !== undefined)
  )
    return bisect(0);
  const levels: number[] = [];
  for (let d = 0; at(state, d) !== undefined; d++) levels.push(d);
  for (const d of levels) {
    const made = deepen(d);
    if (made !== undefined) return made;
  }
  for (const d of levels) {
    const found = at(state, d);
    if (
      d < overlap &&
      found?.kind === "moving" &&
      ((discrete && zeroSplit(input, found.age)) ||
        cutInside(found.age, cutPoints) !== undefined)
    )
      return bisect(d);
  }
  if (coarse) return undefined;
  const widest = levels
    .filter((d) => bisect(d) !== undefined)
    .sort((a, b) => {
      const [x, y] = [at(state, a), at(state, b)];
      const width = (o: ChoiceState | Origin | undefined) =>
        o?.kind === "moving" ? o.age.hi - o.age.lo : 0;
      return width(y) - width(x);
    })[0];
  return widest === undefined ? undefined : bisect(widest);
}

export function refine(
  ir: SceneIR,
  region: Region,
  dim: string,
  overlap: number,
  coarse = false,
): ReadonlyArray<Region> | undefined {
  if (dim.startsWith("past:")) {
    const source = dim.slice(dim.indexOf("@") + 1);
    return source.startsWith("choice:")
      ? refine(ir, region, source, overlap, coarse)
      : undefined;
  }
  const parsed = parseDim(dim);
  if (parsed === undefined) return undefined;
  const param = own(ir.params, parsed.id);
  if (param === undefined) return undefined;
  if (param.kind === "range") {
    const span = own(region.ranges, parsed.id);
    if (
      coarse ||
      span === undefined ||
      !(span.hi - span.lo > (param.max - param.min) / rangeSplits)
    )
      return undefined;
    return halves(span).map((each) => ({
      choices: region.choices,
      ranges: { ...region.ranges, [parsed.id]: each },
    }));
  }
  const state = own(region.choices, parsed.id);
  if (state === undefined) return undefined;
  const made = refineChoice(
    param,
    memory(ir, parsed.id),
    cutsOf(ir, parsed.id),
    hasSince(ir, parsed.id),
    hasDiscrete(ir, parsed.id),
    state,
    parsed.kind === "param" ? undefined : parsed,
    overlap,
    coarse || parsed.kind === "param",
  );
  return made?.map((each) => ({
    choices: { ...region.choices, [parsed.id]: each },
    ranges: region.ranges,
  }));
}
