import {
  timeline,
  type Animatable,
  type Clock,
  type ClockId,
  type Color,
  type Ease,
  type Event,
  type Id,
  type InputId,
  type Key,
  type Property,
  type Seconds,
  type Trace,
  type Vec,
} from "./model.ts";
import { clocksOf, inputsOf, ownerOf } from "./tables.ts";
import type { Checked } from "./validate.ts";

export const defaults: Animatable = {
  offset: [0, 0],
  rotate: 0,
  scale: [1, 1],
  opacity: 1,
  size: [0, 0],
  fill: [0, 0, 0, 0],
};

export const properties = Object.keys(defaults) as ReadonlyArray<Property>;

export type Driver = { readonly kind: "time" } | { readonly kind: "range"; readonly input: InputId };

export interface Piece<T> {
  readonly from: number;
  readonly to: number;
  readonly start: T;
  readonly end: T;
}

export type Curve<T> =
  | { readonly kind: "rest"; readonly value: T }
  | { readonly kind: "track"; readonly driver: Driver; readonly exact: boolean; readonly pieces: ReadonlyArray<Piece<T>> }
  | { readonly kind: "choice"; readonly input: InputId; readonly values: Readonly<Record<string, T>> };

type Mix<T> = (a: T, b: T, u: number) => T;

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpVec = (a: Vec, b: Vec, u: number): Vec => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
const lerpColor = (a: Color, b: Color, u: number): Color => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u), lerp(a[3], b[3], u)];

export const mix: { readonly [P in Property]: Mix<Animatable[P]> } = {
  offset: lerpVec,
  rotate: lerp,
  scale: lerpVec,
  opacity: lerp,
  size: lerpVec,
  fill: lerpColor,
};

export const clamp = (t: number, min: number, max: number) => Math.min(max, Math.max(min, t));

const flattening = 16;

export function restOf<P extends Property>(motion: Checked, node: Id, property: P): Animatable[P] {
  return motion.rest[node]?.[property] ?? defaults[property];
}

export function curve<P extends Property>(motion: Checked, node: Id, property: P, until?: Seconds): Curve<Animatable[P]> {
  const owner = ownerOf(motion, node, property);
  switch (owner.kind) {
    case "rest":
      return { kind: "rest", value: restOf(motion, node, property) };
    case "choice":
      return {
        kind: "choice",
        input: owner.input,
        values: Object.fromEntries(
          Object.entries(owner.values).map(([value, choice]) => [value, choice.set[node]?.[property] ?? restOf(motion, node, property)]),
        ),
      };
    case "track": {
      const { keys } = owner.track;
      const { driver, pieces } = clockPieces(motion, owner.track.clock, until);
      const cuts = keys.flatMap((key, i) => {
        const next = keys[i + 1];
        if (next === undefined || key.ease.kind !== "cubic") return [key.at];
        return Array.from({ length: flattening }, (_, k) => key.at + ((next.at - key.at) * k) / flattening);
      });
      return {
        kind: "track",
        driver,
        exact: keys.every((key, i) => key.ease.kind !== "cubic" || i === keys.length - 1),
        pieces: pieces.flatMap((piece) =>
          reshape(piece, cuts, () => (u) => u).map(({ from, to, start, end }) => {
            const segment = segmentOf(keys, (start + end) / 2);
            return { from, to, start: sampleIn(keys, segment, start, mix[property]), end: sampleIn(keys, segment, end, mix[property]) };
          }),
        ),
      };
    }
  }
}

export function valueAt<P extends Property>(motion: Checked, node: Id, property: P, trace: Trace): Animatable[P] {
  const owner = ownerOf(motion, node, property);
  switch (owner.kind) {
    case "rest":
      return restOf(motion, node, property);
    case "track":
      return sample(owner.track.keys, clockTime(motion, owner.track.clock, trace), mix[property]);
    case "choice": {
      const { from, to, since } = choiceState(owner.input, owner.initial, trace);
      const transition = owner.values[to]?.transition ?? 0;
      const progress = transition === 0 ? 1 : clamp((trace.time - since) / transition, 0, 1);
      const valueIn = (value: string) => owner.values[value]?.set[node]?.[property] ?? restOf(motion, node, property);
      return mix[property](valueIn(from), valueIn(to), progress);
    }
  }
}

const poses = new WeakMap<Trace, WeakMap<Checked, Map<Id, Animatable>>>();

export function poseAt(motion: Checked, node: Id, trace: Trace): Animatable {
  const byMotion = poses.get(trace) ?? new WeakMap<Checked, Map<Id, Animatable>>();
  poses.set(trace, byMotion);
  const byNode = byMotion.get(motion) ?? new Map<Id, Animatable>();
  byMotion.set(motion, byNode);
  const cached = byNode.get(node);
  if (cached !== undefined) return cached;
  const at = <P extends Property>(property: P) => valueAt(motion, node, property, trace);
  const pose = { offset: at("offset"), rotate: at("rotate"), scale: at("scale"), opacity: at("opacity"), size: at("size"), fill: at("fill") };
  byNode.set(node, pose);
  return pose;
}

interface Step {
  readonly cuts: (low: number, high: number) => ReadonlyArray<number>;
  readonly branch: (middle: number) => (u: number) => number;
}

function step(clock: Extract<Clock, { kind: "span" | "loop" }>): Step {
  if (clock.kind === "span") {
    return { cuts: () => [clock.start, clock.start + clock.duration], branch: () => (u) => clamp(u - clock.start, 0, clock.duration) };
  }
  const { period } = clock;
  return {
    cuts: (low, high) => {
      const first = Math.ceil(low / period);
      return Array.from({ length: Math.max(0, Math.floor(high / period) - first + 1) }, (_, i) => (first + i) * period);
    },
    branch: (middle) => (u) => u - Math.floor(middle / period) * period,
  };
}

export function clockTime(motion: Checked, clock: ClockId, trace: Trace): Seconds {
  if (clock === timeline) return Math.max(0, trace.time);
  const found = clocksOf(motion)[clock];
  if (found === undefined) throw new Error(`unknown clock ${clock}`);
  if (found.kind === "input") return rangeValue(motion, found.input, trace);
  const u = clockTime(motion, found.parent, trace);
  return step(found).branch(u)(u);
}

export function clockPieces(motion: Checked, clock: ClockId, until?: Seconds): { readonly driver: Driver; readonly pieces: ReadonlyArray<Piece<number>> } {
  if (clock === timeline) {
    const end = until ?? (motion.kind === "still" ? 0 : motion.duration);
    return { driver: { kind: "time" }, pieces: [{ from: 0, to: end, start: 0, end }] };
  }
  const found = clocksOf(motion)[clock];
  if (found === undefined) throw new Error(`unknown clock ${clock}`);
  if (found.kind === "input") {
    const input = inputsOf(motion)[found.input];
    if (input?.kind !== "range") throw new Error(`input ${found.input} is not a range`);
    return { driver: { kind: "range", input: found.input }, pieces: [{ from: input.min, to: input.max, start: input.min, end: input.max }] };
  }
  const parent = clockPieces(motion, found.parent, until);
  const { cuts, branch } = step(found);
  return {
    driver: parent.driver,
    pieces: parent.pieces.flatMap((piece) => reshape(piece, cuts(Math.min(piece.start, piece.end), Math.max(piece.start, piece.end)), branch)),
  };
}

export function ease(curve: Ease, p: number): number {
  switch (curve.kind) {
    case "linear":
      return p;
    case "step":
      return 0;
    case "cubic": {
      if (p <= 0 || p >= 1) return p <= 0 ? 0 : 1;
      const { x1, y1, x2, y2 } = curve;
      const bezier = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
      let low = 0;
      let high = 1;
      for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2;
        if (bezier(x1, x2, middle) < p) low = middle;
        else high = middle;
      }
      return bezier(y1, y2, (low + high) / 2);
    }
  }
}

function reshape(
  piece: Piece<number>,
  cuts: ReadonlyArray<number>,
  branch: (middle: number) => (u: number) => number,
): ReadonlyArray<Piece<number>> {
  const { from, to, start, end } = piece;
  const u = (x: number) => (to === from ? start : start + ((x - from) / (to - from)) * (end - start));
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

function segmentOf<T>(keys: ReadonlyArray<Key<T>>, u: number): number {
  return keys.findLastIndex((key) => key.at <= u);
}

function sampleIn<T>(keys: ReadonlyArray<Key<T>>, segment: number, u: number, between: Mix<T>): T {
  if (segment < 0) return keys[0]!.value;
  if (segment >= keys.length - 1) return keys.at(-1)!.value;
  const a = keys[segment]!;
  const b = keys[segment + 1]!;
  return between(a.value, b.value, ease(a.ease, clamp((u - a.at) / (b.at - a.at), 0, 1)));
}

function sample<T>(keys: ReadonlyArray<Key<T>>, u: number, between: Mix<T>): T {
  return sampleIn(keys, segmentOf(keys, u), u, between);
}

function eventsFor<K extends Event["kind"]>(input: InputId, kind: K, trace: Trace): ReadonlyArray<Extract<Event, { kind: K }>> {
  const events = trace.events.filter((event) => event.input === input && event.at <= trace.time);
  const wrong = events.find((event) => event.kind !== kind);
  if (wrong !== undefined) throw new Error(`a ${wrong.kind} event cannot target input ${input}`);
  return events.filter((event): event is Extract<Event, { kind: K }> => event.kind === kind).toSorted((a, b) => a.at - b.at);
}

function choiceState(input: InputId, initial: string, trace: Trace): { readonly from: string; readonly to: string; readonly since: Seconds } {
  const changes = eventsFor(input, "choose", trace);
  const last = changes.at(-1);
  if (last === undefined) return { from: initial, to: initial, since: -Infinity };
  return { from: changes.at(-2)?.value ?? initial, to: last.value, since: last.at };
}

export function inputValue(motion: Checked, input: InputId, trace: Trace): string | number {
  const found = inputsOf(motion)[input];
  if (found === undefined) throw new Error(`unknown input ${input}`);
  return found.kind === "range" ? rangeValue(motion, input, trace) : choiceState(input, found.initial, trace).to;
}

function rangeValue(motion: Checked, input: InputId, trace: Trace): number {
  const found = inputsOf(motion)[input];
  if (found?.kind !== "range") throw new Error(`input ${input} is not a range`);
  return clamp(eventsFor(input, "set", trace).at(-1)?.value ?? found.initial, found.min, found.max);
}
