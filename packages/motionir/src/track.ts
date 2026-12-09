import {
  clamp,
  defaults,
  ease,
  isDiscrete,
  mix,
  own,
  rangeDriver,
  sizeOf,
  textBoxOf,
  type Base,
  type Mix,
} from "./evaluate.ts";
import { rootClock as global } from "./ir.ts";
import type {
  Binding,
  Clock,
  Color,
  Ease,
  Keyframe,
  Paint,
  Property,
  PropertyMap,
  SceneIR,
  Vec,
} from "./ir.ts";
import type { Piece } from "./types.ts";

type Cubic = Extract<Ease, { kind: "cubic" }>;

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
    };

export interface Track<T> {
  readonly knots: Float64Array;
  readonly points: ReadonlyArray<T>;
  readonly shapes: ReadonlyArray<Shape<T>>;
  readonly reads: Readonly<Record<string, string>>;
  at(t: number): T;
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

export function paramAt(src: Source, id: string): string | number {
  const param = own(src.ir.params, id);
  if (param === undefined) throw new Error(`unknown param ${id}`);
  return own(src.base.params, id) ?? param.initial;
}

const wrap = (u: number, period: number): number =>
  ((u % period) + period) % period;

function clockAt(src: Source, id: string, t: number): number {
  if (id === global) return Math.max(0, t);
  const clock = own(src.ir.clocks, id);
  if (clock === undefined) {
    if (own(src.ir.params, id)?.kind === "range")
      return Number(paramAt(src, id));
    throw new Error(`unknown clock ${id}`);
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

function step(clock: Clock): Step {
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

function reshape(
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

function piecesOf(src: Source, id: string): ReadonlyArray<Piece<number>> {
  if (id === global)
    return [{ from: 0, to: src.until, start: 0, end: src.until }];
  const clock = own(src.ir.clocks, id);
  if (clock === undefined) {
    if (own(src.ir.params, id)?.kind === "range") {
      const value = Number(paramAt(src, id));
      return [{ from: 0, to: src.until, start: value, end: value }];
    }
    throw new Error(`unknown clock ${id}`);
  }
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
  return { pieces, line: b, driver: rangeDriver(src.ir, id), at };
}

interface Context {
  readonly src: Source;
  readonly reads: Map<string, string>;
}

const read = (ctx: Context, id: string): void => {
  if (!ctx.reads.has(id)) ctx.reads.set(id, String(paramAt(ctx.src, id)));
};

const discreteOf = isDiscrete;

function sampleKeyframes<T>(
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
  const chosen = String(paramAt(src, binding.param));
  ctx.reads.set(binding.param, chosen);
  const branch = own(binding.cases, chosen) ?? binding.default;
  return branch === undefined
    ? constant(defaults[property])
    : lineOf(ctx, property, branch);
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

function seal<P extends Property>(
  line: Line<PropertyMap[P]>,
  property: P,
  reads: ReadonlyMap<string, string>,
): Track<PropertyMap[P]> {
  type T = PropertyMap[P];
  const lerp = mix[property] as Mix<T>;
  const knots = Float64Array.from(line.knots);
  const { points, shapes } = line;
  const only = knots.length === 1 ? points[0]! : undefined;
  const at = (t: number): T => {
    if (only !== undefined) return only;
    const i = locate(knots, t);
    return knots[i] === t ? points[i]! : shapeAt(shapes[i]!, t, lerp);
  };
  return { knots, points, shapes, reads: Object.fromEntries(reads), at };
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
