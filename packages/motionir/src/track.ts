import {
  clamp,
  clockParam,
  defaults,
  ease,
  isDiscrete,
  mix,
  own,
  paintChannelRange,
  sizeOf,
  textBoxOf,
  widthOf,
  type Base,
  type Mix,
} from "./evaluate.ts";
import { time as global } from "./ir.ts";
import type {
  Binding,
  Clock,
  Color,
  Ease,
  Event,
  Keyframe,
  Paint,
  Property,
  PropertyMap,
  SceneIR,
  Vec,
} from "./ir.ts";
import {
  add,
  eased,
  exact,
  hull,
  lit,
  mul,
  scale,
  sub,
  type Cell,
  type Cubic,
  type Lin,
} from "./lin.ts";
import type { Piece } from "./types.ts";

export type Shape<T> =
  | { readonly kind: "hold"; readonly value: T }
  | {
      readonly kind: "ramp";
      readonly t0: number;
      readonly t1: number;
      readonly from: T;
      readonly to: T;
    }
  | {
      readonly kind: "ease";
      readonly t0: number;
      readonly t1: number;
      readonly from: T;
      readonly to: T;
      readonly ease: Cubic;
    }
  | {
      readonly kind: "blend";
      readonly t0: number;
      readonly t1: number;
      readonly from: T;
      readonly to: Shape<T>;
      readonly ease: Ease;
    };

export type Enclosure<T> = T extends number
  ? Lin
  : T extends Paint
    ? readonly [Lin, Lin, Lin, Lin]
    : T extends ReadonlyArray<number>
      ? { readonly [K in keyof T]: Lin }
      : T;

export interface Track<T> {
  readonly knots: Float64Array;
  readonly points: ReadonlyArray<T>;
  readonly shapes: ReadonlyArray<Shape<T>>;
  readonly reads: Readonly<Record<string, string>>;
  at(t: number): T;
  over(cell: Cell): Enclosure<T>;
}

export interface Timing {
  readonly pieces: ReadonlyArray<Piece<number>>;
  readonly line: Line<number>;
  readonly driver: string | undefined;
  at(t: number): number;
}

export interface Source {
  readonly ir: SceneIR;
  readonly base: Base;
  readonly until: number;
  events(id: string): ReadonlyArray<Event>;
  timing(id: string): Timing;
}

interface Line<T> {
  readonly knots: ReadonlyArray<number>;
  readonly points: ReadonlyArray<T>;
  readonly shapes: ReadonlyArray<Shape<T>>;
}

interface Builder<T> {
  readonly knots: number[];
  readonly points: T[];
  readonly shapes: Shape<T>[];
}

type Form = "scalar" | "vector" | "discrete";

const formOf = (property: Property): Form => {
  const width = widthOf(property);
  return width === 0 ? "discrete" : width === 1 ? "scalar" : "vector";
};

const hold = <T>(value: T): Shape<T> => ({ kind: "hold", value });

const progress = (t: number, t0: number, t1: number): number =>
  t1 === t0 ? 1 : (t - t0) / (t1 - t0);

export function shapeAt<T>(shape: Shape<T>, t: number, lerp: Mix<T>): T {
  switch (shape.kind) {
    case "hold":
      return shape.value;
    case "ramp":
      return lerp(shape.from, shape.to, progress(t, shape.t0, shape.t1));
    case "ease":
      return lerp(
        shape.from,
        shape.to,
        ease(shape.ease, progress(t, shape.t0, shape.t1)),
      );
    case "blend":
      return lerp(
        shape.from,
        shapeAt(shape.to, t, lerp),
        ease(shape.ease, clamp(progress(t, shape.t0, shape.t1), 0, 1)),
      );
  }
}

export function locate(knots: ArrayLike<number>, t: number): number {
  let low = 0;
  let high = knots.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (knots[middle]! <= t) low = middle;
    else high = middle - 1;
  }
  return low;
}

const lineAt = <T>(line: Line<T>, t: number, lerp: Mix<T>): T => {
  const i = locate(line.knots, t);
  return line.knots[i] === t
    ? line.points[i]!
    : shapeAt(line.shapes[i]!, t, lerp);
};

const start = <T>(point: T, shape: Shape<T>): Builder<T> => ({
  knots: [-Infinity],
  points: [point],
  shapes: [shape],
});

function knot<T>(b: Builder<T>, t: number, point: T, shape: Shape<T>): void {
  const last = b.knots.length - 1;
  if (b.knots[last] === t) {
    b.points[last] = point;
    b.shapes[last] = shape;
    return;
  }
  b.knots.push(t);
  b.points.push(point);
  b.shapes.push(shape);
}

const gap = <T>(b: Builder<T>, shape: Shape<T>): void => {
  b.shapes[b.shapes.length - 1] = shape;
};

function copy<T>(
  b: Builder<T>,
  line: Line<T>,
  lo: number,
  hi: number,
  point: (t: number, p: T) => T,
  shape: (s: Shape<T>) => Shape<T>,
): void {
  let i = locate(line.knots, lo);
  gap(b, shape(line.shapes[i]!));
  for (i += 1; i < line.knots.length && line.knots[i]! < hi; i++)
    knot(
      b,
      line.knots[i]!,
      point(line.knots[i]!, line.points[i]!),
      shape(line.shapes[i]!),
    );
}

type PropertyValue = PropertyMap[Property];

const isTuple = (value: PropertyValue): value is Vec | Color =>
  Array.isArray(value);

const asPaint = (value: PropertyValue): Paint | undefined =>
  typeof value === "number" ||
  typeof value === "string" ||
  typeof value === "boolean" ||
  isTuple(value)
    ? undefined
    : value;

const same = (a: PropertyValue, b: PropertyValue): boolean => {
  if (a === b) return true;
  if (isTuple(a) && isTuple(b)) {
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }
  const pa = asPaint(a);
  const pb = asPaint(b);
  return (
    pa !== undefined &&
    pb !== undefined &&
    pa.kind === "solid" &&
    pb.kind === "solid" &&
    pa.color.every((x, i) => x === pb.color[i])
  );
};

function simplify<T extends PropertyValue>(line: Builder<T>): Line<T> {
  const out = start(line.points[0]!, line.shapes[0]!);
  for (let i = 1; i < line.knots.length; i++) {
    const before = out.shapes[out.shapes.length - 1]!;
    const after = line.shapes[i]!;
    if (
      before.kind === "hold" &&
      after.kind === "hold" &&
      same(before.value, after.value) &&
      same(before.value, line.points[i]!)
    )
      continue;
    knot(out, line.knots[i]!, line.points[i]!, after);
  }
  return out;
}

function rangeAt(src: Source, id: string, t: number): number {
  const param = own(src.ir.params, id);
  if (param?.kind !== "range") throw new Error(`param ${id} is not a range`);
  const events = src.events(id);
  let last: Event | undefined;
  for (const event of events) if (event.at <= t) last = event;
  const initial = src.base.params[id];
  return last?.kind === "set"
    ? last.value
    : typeof initial === "number"
      ? initial
      : param.initial;
}

function choiceAt(src: Source, id: string, t: number): string {
  const param = own(src.ir.params, id);
  if (param === undefined) throw new Error(`unknown param ${id}`);
  if (param.kind !== "choice") throw new Error(`param ${id} is not a choice`);
  let last: string | undefined;
  for (const event of src.events(id))
    if (event.at <= t && event.kind === "choose") last = event.value;
  const initial = src.base.params[id];
  return last ?? (typeof initial === "string" ? initial : param.initial);
}

export function paramAt(src: Source, id: string, t: number): string | number {
  const param = own(src.ir.params, id);
  if (param === undefined) throw new Error(`unknown param ${id}`);
  return param.kind === "range" ? rangeAt(src, id, t) : choiceAt(src, id, t);
}

export function settledAt(src: Source, id: string, t: number): boolean {
  const param = own(src.ir.params, id);
  if (param === undefined) throw new Error(`unknown param ${id}`);
  if (param.kind !== "choice") throw new Error(`param ${id} is not a choice`);
  if (param.transition === 0) return true;
  let last: number | undefined;
  for (const event of src.events(id))
    if (event.at <= t && event.kind === "choose") last = event.at;
  return last === undefined || t - last >= param.transition;
}

const wrap = (u: number, period: number): number =>
  ((u % period) + period) % period;

function firesOf(
  src: Source,
  clock: Extract<Clock, { kind: "since" }>,
): ReadonlyArray<number> {
  const param = own(src.ir.params, clock.param);
  if (param === undefined) throw new Error(`unknown param ${clock.param}`);
  if (param.kind !== "choice")
    throw new Error(`param ${clock.param} is not a choice`);
  const initial = own(src.base.params, clock.param);
  let prev = typeof initial === "string" ? initial : param.initial;
  const out: number[] = [];
  for (const event of src.events(clock.param)) {
    if (event.kind !== "choose") continue;
    const fired =
      clock.edge === "enter"
        ? prev !== clock.value && event.value === clock.value
        : prev === clock.value && event.value !== clock.value;
    if (fired) out.push(event.at);
    prev = event.value;
  }
  return out;
}

function clockAt(src: Source, id: string, t: number): number {
  if (id === global) return Math.max(0, t);
  const clock = own(src.ir.clocks, id);
  if (clock === undefined) {
    if (own(src.ir.params, id)?.kind === "range") return rangeAt(src, id, t);
    throw new Error(`unknown clock ${id}`);
  }
  if (clock.kind === "since") {
    let last: number | undefined;
    for (const fire of firesOf(src, clock)) if (fire <= t) last = fire;
    return last === undefined
      ? clock.duration
      : clamp(t - last, 0, clock.duration);
  }
  const parent = clockAt(src, clock.parent, t);
  if (clock.kind === "span")
    return clamp(parent - clock.start, 0, clock.duration);
  return wrap(parent, clock.period);
}

interface Step {
  readonly cuts: (low: number, high: number) => ReadonlyArray<number>;
  readonly branch: (middle: number) => (u: number) => number;
}

export function step(clock: Extract<Clock, { kind: "span" | "loop" }>): Step {
  if (clock.kind === "span") {
    const end = clock.start + clock.duration;
    return {
      cuts: () => [clock.start, end],
      branch: (middle) =>
        middle < clock.start
          ? () => 0
          : middle > end
            ? () => clock.duration
            : (u) => clamp(u - clock.start, 0, clock.duration),
    };
  }
  const { period } = clock;
  return {
    cuts: (low, high) => {
      const first = Math.ceil(low / period);
      return Array.from(
        { length: Math.max(0, Math.floor(high / period) - first + 1) },
        (_, i) => (first + i) * period,
      );
    },
    branch: (middle) => {
      const rem = wrap(middle, period);
      const base = Math.round((middle - rem) / period) * period;
      return (u) => (u === middle ? rem : clamp(u - base, 0, period));
    },
  };
}

export function reshape(
  piece: Piece<number>,
  cuts: ReadonlyArray<number>,
  branch: (middle: number) => (u: number) => number,
): ReadonlyArray<Piece<number>> {
  const { from, to, start, end } = piece;
  const u = (x: number) =>
    to === from ? start : start + ((x - from) / (to - from)) * (end - start);
  const inside = cuts
    .filter((cut) => cut > Math.min(start, end) && cut < Math.max(start, end))
    .map((cut) => from + ((cut - start) / (end - start)) * (to - from))
    .sort((a, b) => a - b);
  const bounds = [from, ...inside, to];
  return bounds.slice(1).map((x1, i) => {
    const x0 = bounds[i]!;
    const f = branch(u((x0 + x1) / 2));
    return { from: x0, to: x1, start: f(u(x0)), end: f(u(x1)) };
  });
}

const sortedUnique = (
  values: ReadonlyArray<number>,
  gap = 1e-9,
): ReadonlyArray<number> =>
  values
    .toSorted((a, b) => a - b)
    .filter((value, i, all) => i === 0 || value - all[i - 1]! > gap);

function held(src: Source, id: string): ReadonlyArray<Piece<number>> {
  const { until } = src;
  const breaks = sortedUnique([
    0,
    ...src
      .events(id)
      .filter((event) => event.at <= until)
      .map((event) => event.at)
      .filter((at) => at > 0 && at < until),
    until,
  ]);
  if (breaks.length < 2) {
    const value = rangeAt(src, id, 0);
    return [{ from: 0, to: 0, start: value, end: value }];
  }
  return breaks.slice(1).map((to, i) => {
    const from = breaks[i]!;
    const value = rangeAt(src, id, (from + to) / 2);
    return { from, to, start: value, end: value };
  });
}

function sincePieces(
  src: Source,
  clock: Extract<Clock, { kind: "since" }>,
): ReadonlyArray<Piece<number>> {
  const { until } = src;
  const D = clock.duration;
  const fires = firesOf(src, clock).filter((f) => f <= until);
  if (fires.length === 0) return [{ from: 0, to: until, start: D, end: D }];
  const out: Piece<number>[] = [];
  if (fires[0]! > 0) out.push({ from: 0, to: fires[0]!, start: D, end: D });
  for (let i = 0; i < fires.length; i++) {
    const f = fires[i]!;
    const next = fires[i + 1] ?? Infinity;
    if (f === next) continue;
    const rampEnd = Math.min(f + D, next, until);
    if (rampEnd > f)
      out.push({ from: f, to: rampEnd, start: 0, end: rampEnd - f });
    const holdEnd = Math.min(next, until);
    if (holdEnd > rampEnd)
      out.push({ from: rampEnd, to: holdEnd, start: D, end: D });
  }
  return out.length === 0 ? [{ from: 0, to: 0, start: 0, end: 0 }] : out;
}

function piecesOf(src: Source, id: string): ReadonlyArray<Piece<number>> {
  if (id === global)
    return [{ from: 0, to: src.until, start: 0, end: src.until }];
  const clock = own(src.ir.clocks, id);
  if (clock === undefined) {
    if (own(src.ir.params, id)?.kind === "range") return held(src, id);
    throw new Error(`unknown clock ${id}`);
  }
  if (clock.kind === "since") return sincePieces(src, clock);
  const { cuts, branch } = step(clock);
  return src
    .timing(clock.parent)
    .pieces.flatMap((piece) =>
      reshape(
        piece,
        cuts(
          Math.min(piece.start, piece.end),
          Math.max(piece.start, piece.end),
        ),
        branch,
      ),
    );
}

export function timingOf(src: Source, id: string): Timing {
  const pieces = piecesOf(src, id);
  const at = (t: number) => clockAt(src, id, t);
  const b = start(at(-Infinity), hold(at(-Infinity)));
  const shapeOf = (piece: Piece<number>): Shape<number> =>
    piece.start === piece.end
      ? hold(piece.start)
      : {
          kind: "ramp",
          t0: piece.from,
          t1: piece.to,
          from: piece.start,
          to: piece.end,
        };
  for (const piece of pieces)
    if (piece.to > piece.from || piece === pieces[0])
      knot(b, piece.from, at(piece.from), shapeOf(piece));
  if (src.until > b.knots.at(-1)!)
    knot(b, src.until, at(src.until), hold(at(src.until)));
  return { pieces, line: b, driver: clockParam(src.ir, id), at };
}

interface Context {
  readonly src: Source;
  readonly reads: Map<string, string>;
}

function project(src: Source, id: string): string {
  const initial = own(src.base.params, id);
  return JSON.stringify([
    initial ?? null,
    src.events(id).map((event) => [event.at, event.value]),
  ]);
}

const read = (ctx: Context, id: string): void => {
  if (!ctx.reads.has(id)) ctx.reads.set(id, project(ctx.src, id));
};

const discreteOf = isDiscrete;

export function sampleKeyframes<T>(
  property: Property,
  keyframes: ReadonlyArray<Keyframe<T>>,
  u: number,
  lerp: Mix<T>,
): T {
  const segment = keyframes.findLastIndex((kf) => kf.at <= u);
  if (segment < 0) return keyframes[0]!.value;
  if (segment >= keyframes.length - 1) return keyframes.at(-1)!.value;
  const a = keyframes[segment]!;
  const b = keyframes[segment + 1]!;
  const p = clamp((u - a.at) / (b.at - a.at), 0, 1);
  return lerp(
    a.value,
    b.value,
    discreteOf(property) && a.ease.kind !== "step" ? p : ease(a.ease, p),
  );
}

function keyframesLine<P extends Property>(
  ctx: Context,
  property: P,
  binding: Extract<Binding<PropertyMap[P]>, { kind: "keyframes" }>,
): Line<PropertyMap[P]> {
  const { src } = ctx;
  const timing = src.timing(binding.clock);
  if (timing.driver !== undefined) read(ctx, timing.driver);
  const lerp = mix[property] as Mix<PropertyMap[P]>;
  const { keyframes } = binding;
  const discrete = discreteOf(property);
  const value = (u: number) => sampleKeyframes(property, keyframes, u, lerp);
  const point = (t: number) => value(timing.at(t));
  const clock = timing.line;
  const b = start(point(-Infinity), hold(value(clock.points[0]!)));
  for (let i = 1; i < clock.knots.length; i++) {
    const g0 = clock.knots[i]!;
    const g1 = clock.knots[i + 1] ?? src.until;
    const shape = clock.shapes[i]!;
    if (shape.kind !== "ramp" || g1 <= g0) {
      knot(
        b,
        g0,
        point(g0),
        hold(value(shapeAt(shape, g0 < g1 ? (g0 + g1) / 2 : g0, mix.rotate))),
      );
      continue;
    }
    const { t0, t1, from, to } = shape;
    const u = (t: number) => from + ((t - t0) / (t1 - t0)) * (to - from);
    const timeOf = (k: number) => t0 + ((k - from) / (to - from)) * (t1 - t0);
    const [low, high] = [Math.min(u(g0), u(g1)), Math.max(u(g0), u(g1))];
    const cuts = keyframes
      .map((kf) => kf.at)
      .filter((k) => k > low && k < high)
      .map(timeOf)
      .filter((t) => t > g0 && t < g1);
    const bounds = [g0, ...sortedUnique(cuts, 0), g1];
    for (let j = 0; j + 1 < bounds.length; j++) {
      const s0 = bounds[j]!;
      const s1 = bounds[j + 1]!;
      const segment = keyframes.findLastIndex(
        (kf) => kf.at <= u((s0 + s1) / 2),
      );
      const piece = ((): Shape<PropertyMap[P]> => {
        if (segment < 0) return hold(keyframes[0]!.value);
        if (segment >= keyframes.length - 1)
          return hold(keyframes.at(-1)!.value);
        const a = keyframes[segment]!;
        const next = keyframes[segment + 1]!;
        if (a.ease.kind === "step") return hold(a.value);
        if (discrete) return hold(next.value);
        if (a.ease.kind === "cubic")
          return {
            kind: "ease",
            t0: timeOf(a.at),
            t1: timeOf(next.at),
            from: a.value,
            to: next.value,
            ease: a.ease,
          };
        return {
          kind: "ramp",
          t0: timeOf(a.at),
          t1: timeOf(next.at),
          from: a.value,
          to: next.value,
        };
      })();
      knot(b, s0, point(s0), piece);
    }
  }
  return simplify(b);
}

function matchLine<P extends Property>(
  ctx: Context,
  property: P,
  binding: Extract<Binding<PropertyMap[P]>, { kind: "match" }>,
): Line<PropertyMap[P]> {
  const { src } = ctx;
  const param = own(src.ir.params, binding.param);
  if (param === undefined) throw new Error(`unknown param ${binding.param}`);
  if (param.kind !== "choice")
    throw new Error(`param ${binding.param} is not a choice`);
  read(ctx, binding.param);
  const lerp = mix[property] as Mix<PropertyMap[P]>;
  const discrete = discreteOf(property);
  const initial = own(src.base.params, binding.param);
  const settled = typeof initial === "string" ? initial : param.initial;
  const events = src
    .events(binding.param)
    .filter((event) => event.kind === "choose");
  const lines = new Map<string, Line<PropertyMap[P]>>();
  const caseLine = (value: string): Line<PropertyMap[P]> => {
    const found = lines.get(value);
    if (found !== undefined) return found;
    const chosen = own(binding.cases, value) ?? binding.default;
    const made =
      chosen === undefined
        ? constant(defaults[property])
        : lineOf(ctx, property, chosen);
    lines.set(value, made);
    return made;
  };
  const { transition } = param;
  const curve = param.ease;
  const blendValue = (
    a: PropertyMap[P],
    b: PropertyMap[P],
    p: number,
  ): PropertyMap[P] =>
    p >= 1
      ? b
      : discrete
        ? curve.kind !== "step" && p > 0
          ? b
          : a
        : lerp(a, b, ease(curve, p));
  const frozen = new Map<number, PropertyMap[P]>();
  const foldAt = (j: number, t: number): PropertyMap[P] => {
    if (j === 0) return lineAt(caseLine(settled), t, lerp);
    const event = events[j - 1]!;
    const p = transition === 0 ? 1 : clamp((t - event.at) / transition, 0, 1);
    const target = lineAt(caseLine(event.value), t, lerp);
    if (p >= 1) return target;
    return blendValue(frozenAt(j), target, p);
  };
  const frozenAt = (j: number): PropertyMap[P] => {
    if (!frozen.has(j)) frozen.set(j, foldAt(j - 1, events[j - 1]!.at));
    return frozen.get(j)!;
  };
  const first = caseLine(settled);
  const b = start(first.points[0]!, first.shapes[0]!);
  const keep = (_: number, p: PropertyMap[P]) => p;
  const kept = (s: Shape<PropertyMap[P]>) => s;
  copy(b, first, -Infinity, events[0]?.at ?? Infinity, keep, kept);
  events.forEach((event, index) => {
    const k = index + 1;
    const a = event.at;
    const next = events[k]?.at ?? Infinity;
    const target = caseLine(event.value);
    knot(b, a, foldAt(k, a), hold(lineAt(target, a, lerp)));
    if (transition === 0) {
      copy(b, target, a, next, keep, kept);
      return;
    }
    const end = a + transition;
    const from = frozenAt(k);
    const blended = (s: Shape<PropertyMap[P]>): Shape<PropertyMap[P]> => {
      if (curve.kind === "step") return hold(from);
      if (discrete) return s;
      if (s.kind === "hold") {
        return curve.kind === "linear"
          ? { kind: "ramp", t0: a, t1: end, from, to: s.value }
          : { kind: "ease", t0: a, t1: end, from, to: s.value, ease: curve };
      }
      return { kind: "blend", t0: a, t1: end, from, to: s, ease: curve };
    };
    copy(b, target, a, Math.min(end, next), (t) => foldAt(k, t), blended);
    if (end < next) {
      knot(b, end, foldAt(k, end), hold(lineAt(target, end, lerp)));
      copy(b, target, end, next, keep, kept);
    }
  });
  return simplify(b);
}

const constant = <T>(value: T): Line<T> => start(value, hold(value));

function lineOf<P extends Property>(
  ctx: Context,
  property: P,
  binding: Binding<PropertyMap[P]>,
): Line<PropertyMap[P]> {
  switch (binding.kind) {
    case "const":
      return constant(binding.value);
    case "keyframes":
      return keyframesLine(ctx, property, binding);
    case "match":
      return matchLine(ctx, property, binding);
  }
}

function textSize(
  line: Line<string>,
  ir: SceneIR,
  id: string,
): Line<PropertyMap["size"]> {
  const size = (content: string): PropertyMap["size"] =>
    sizeOf(textBoxOf(ir, id, content));
  const b: Builder<PropertyMap["size"]> = {
    knots: [...line.knots],
    points: line.points.map(size),
    shapes: line.shapes.map((s) => {
      if (s.kind !== "hold")
        throw new Error(`${id} content is not piecewise constant`);
      return hold(size(s.value));
    }),
  };
  return simplify(b);
}

export function componentRange(
  value: unknown,
  i: number,
): readonly [number, number] {
  if (typeof value === "number") return [value, value];
  if (Array.isArray(value)) {
    const n = (value as ReadonlyArray<number>)[i]!;
    return [n, n];
  }
  return paintChannelRange(value as Paint, i);
}

export function componentLin(value: unknown, i: number): Lin {
  const [lo, hi] = componentRange(value, i);
  return lo === hi
    ? lit(lo)
    : { c: (lo + hi) / 2, k: 0, e: [], r: (hi - lo) / 2, lo, hi };
}

function clip(x: Lin, a: number, b: number): Lin {
  return {
    ...x,
    lo: Math.max(x.lo, Math.min(a, b)),
    hi: Math.min(x.hi, Math.max(a, b)),
  };
}

function shapeLin<T extends PropertyValue>(
  shape: Shape<T>,
  cell: Cell,
  a: number,
  b: number,
  i: number,
): Lin {
  switch (shape.kind) {
    case "hold":
      return componentLin(shape.value, i);
    case "ramp": {
      const [fLo, fHi] = componentRange(shape.from, i);
      const [tLo, tHi] = componentRange(shape.to, i);
      if (fLo === fHi && tLo === tHi) {
        if (shape.t1 === shape.t0) return lit(tLo);
        const k = (tLo - fLo) / (shape.t1 - shape.t0);
        const at = (t: number) => fLo + (t - shape.t0) * k;
        return clip(exact(cell, at(cell.mid), k), at(a), at(b));
      }
      return hull(cell, componentLin(shape.from, i), componentLin(shape.to, i));
    }
    case "ease": {
      const [fLo, fHi] = componentRange(shape.from, i);
      const [tLo, tHi] = componentRange(shape.to, i);
      const p = eased(cell, shape.t0, shape.t1, shape.ease, a, b);
      if (fLo === fHi && tLo === tHi) return add(lit(fLo), scale(p, tLo - fLo));
      const from = componentLin(shape.from, i);
      const to = componentLin(shape.to, i);
      return hull(
        cell,
        hull(cell, from, to),
        add(from, mul(cell, sub(to, from), p)),
      );
    }
    case "blend": {
      const from = componentLin(shape.from, i);
      const target = shapeLin(shape.to, cell, a, b, i);
      const p = progressLin(shape.t0, shape.t1, shape.ease, cell, a, b);
      const mixed = add(from, mul(cell, sub(target, from), p));
      const fromPaint = asPaint(shape.from);
      return fromPaint !== undefined && fromPaint.kind !== "solid"
        ? hull(cell, hull(cell, from, target), mixed)
        : mixed;
    }
  }
}

function progressLin(
  t0: number,
  t1: number,
  curve: Ease,
  cell: Cell,
  a: number,
  b: number,
): Lin {
  if (curve.kind === "cubic") return eased(cell, t0, t1, curve, a, b);
  if (curve.kind === "step")
    return { c: 0.5, k: 0, e: [], r: 0.5, lo: 0, hi: 1 };
  const k = 1 / (t1 - t0);
  const at = (t: number) => clamp((t - t0) * k, 0, 1);
  return clip(exact(cell, (cell.mid - t0) * k, k), at(a), at(b));
}

function seal<P extends Property>(
  line: Line<PropertyMap[P]>,
  property: P,
  reads: ReadonlyMap<string, string>,
): Track<PropertyMap[P]> {
  type T = PropertyMap[P];
  const lerp = mix[property] as Mix<T>;
  const form = formOf(property);
  const knots = Float64Array.from(line.knots);
  const { points, shapes } = line;
  const only = knots.length === 1 ? points[0]! : undefined;
  const at = (t: number): T => {
    if (only !== undefined) return only;
    const i = locate(knots, t);
    return knots[i] === t ? points[i]! : shapeAt(shapes[i]!, t, lerp);
  };
  const width = widthOf(property);
  const near = (x: T, y: T): boolean => {
    for (let i = 0; i < width; i++) {
      const [pLo, pHi] = componentRange(x, i);
      const [qLo, qHi] = componentRange(y, i);
      if (
        Math.abs(pLo - qLo) > 1e-12 * (1 + Math.abs(pLo)) ||
        Math.abs(pHi - qHi) > 1e-12 * (1 + Math.abs(pHi))
      )
        return false;
    }
    return true;
  };
  const over = (cell: Cell): Enclosure<T> => {
    if (!(cell.to > cell.from)) {
      const value = at(cell.from);
      if (form === "discrete") return value as Enclosure<T>;
      if (form === "scalar") return lit(value as number) as Enclosure<T>;
      return Array.from({ length: width }, (_, i) =>
        componentLin(value, i),
      ) as unknown as Enclosure<T>;
    }
    const i0 = locate(knots, cell.from);
    let i1 = locate(knots, cell.to);
    if (knots[i1] === cell.to && i1 > i0) i1 -= 1;
    if (form === "discrete") {
      const value = (shapes[i0] as Extract<Shape<T>, { kind: "hold" }>).value;
      for (let j = i0 + 1; j <= i1; j++) {
        const s = shapes[j]!;
        if (!(
          s.kind === "hold" &&
          same(s.value, value) &&
          same(points[j]!, value)
        ))
          throw new Error("a discrete track changes inside the cell");
      }
      return value as Enclosure<T>;
    }
    const parts = Array.from({ length: width }, (_, c) => {
      let out: Lin | undefined;
      const join = (x: Lin) => {
        out = out === undefined ? x : hull(cell, out, x);
      };
      for (let j = i0; j <= i1; j++) {
        const a = Math.max(cell.from, knots[j]!);
        const b = Math.min(cell.to, knots[j + 1] ?? Infinity);
        join(shapeLin(shapes[j]!, cell, a, b, c));
        if (j > i0) {
          const t = knots[j]!;
          const p = points[j]!;
          if (
            !near(p, shapeAt(shapes[j - 1]!, t, lerp)) &&
            !near(p, shapeAt(shapes[j]!, t, lerp))
          )
            join(componentLin(p, c));
        }
      }
      return out!;
    });
    return (form === "scalar" ? parts[0]! : parts) as Enclosure<T>;
  };
  return { knots, points, shapes, reads: Object.fromEntries(reads), at, over };
}

export function quiet(ir: SceneIR, until: number): Source {
  const timings = new Map<string, Timing>();
  const none: ReadonlyArray<Event> = [];
  const src: Source = {
    ir,
    base: { params: {}, events: none },
    until,
    events: () => none,
    timing: (id) => {
      const found = timings.get(id);
      if (found !== undefined) return found;
      const made = timingOf(src, id);
      timings.set(id, made);
      return made;
    },
  };
  return src;
}

export function keyed<P extends Property>(
  src: Source,
  property: P,
  binding: Extract<Binding<PropertyMap[P]>, { kind: "keyframes" }>,
): Track<PropertyMap[P]> {
  const ctx: Context = { src, reads: new Map() };
  return seal(keyframesLine(ctx, property, binding), property, ctx.reads);
}

export function compile<P extends Property>(
  src: Source,
  id: string,
  property: P,
): Track<PropertyMap[P]> {
  const layer = own(src.ir.layers, id);
  if (layer === undefined) throw new Error(`unknown layer ${id}`);
  const ctx: Context = { src, reads: new Map() };
  const binding = own(src.ir.bindings, id)?.[property] as
    | Binding<PropertyMap[P]>
    | undefined;
  if (binding !== undefined)
    return seal(lineOf(ctx, property, binding), property, ctx.reads);
  if (property === "size" && layer.kind === "text") {
    const content = own(src.ir.bindings, id)?.content;
    const line =
      content === undefined
        ? constant(defaults.content)
        : lineOf(ctx, "content", content);
    return seal(
      textSize(line, src.ir, id) as Line<PropertyMap[P]>,
      property,
      ctx.reads,
    );
  }
  return seal(constant(defaults[property]), property, ctx.reads);
}
