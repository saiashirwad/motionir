import {
  timeline,
  type Animatable,
  type ClockId,
  type Event,
  type Id,
  type InputId,
  type Key,
  type Property,
  type Seconds,
  type Trace,
  type Vec,
} from "./model.ts";
import { clocksOf, inputsOf, tracksOf, type Checked } from "./validate.ts";

export const rest: Animatable = { offset: [0, 0], rotate: 0, scale: [1, 1], opacity: 1 };

export type Driver = { readonly kind: "time" } | { readonly kind: "range"; readonly input: InputId };

export interface Piece<T> {
  readonly from: number;
  readonly to: number;
  readonly start: T;
  readonly end: T;
}

export type Curve<T> =
  | { readonly kind: "rest"; readonly value: T }
  | { readonly kind: "track"; readonly driver: Driver; readonly pieces: ReadonlyArray<Piece<T>> }
  | { readonly kind: "choice"; readonly input: InputId; readonly values: Readonly<Record<string, T>> };

type Mix<T> = (a: T, b: T, u: number) => T;

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpVec = (a: Vec, b: Vec, u: number): Vec => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
const mix: { readonly [P in Property]: Mix<Animatable[P]> } = { offset: lerpVec, rotate: lerp, scale: lerpVec, opacity: lerp };

const clamp = (t: number, min: number, max: number) => Math.min(max, Math.max(min, t));

export function curve<P extends Property>(motion: Checked, node: Id, property: P): Curve<Animatable[P]> {
  const track = tracksOf(motion)[node]?.[property];
  if (track !== undefined) {
    const { driver, pieces } = mapping(motion, track.clock);
    const at = track.keys.map((key) => key.at);
    return {
      kind: "track",
      driver,
      pieces: pieces.flatMap((piece) =>
        reshape(piece, at, () => (u) => u).map(({ from, to, start, end }) => ({
          from,
          to,
          start: sample(track.keys, start, mix[property]),
          end: sample(track.keys, end, mix[property]),
        })),
      ),
    };
  }
  const owner = choiceOwner(motion, node, property);
  if (owner === undefined) return { kind: "rest", value: rest[property] };
  const [input, values] = owner;
  return {
    kind: "choice",
    input,
    values: Object.fromEntries(Object.entries(values).map(([value, choice]) => [value, choice.set[node]?.[property] ?? rest[property]])),
  };
}

export function valueAt<P extends Property>(motion: Checked, node: Id, property: P, trace: Trace): Animatable[P] {
  const found = curve(motion, node, property);
  switch (found.kind) {
    case "rest":
      return found.value;
    case "track": {
      const x = found.driver.kind === "time" ? trace.time : rangeValue(motion, found.driver.input, trace);
      const first = found.pieces[0]!;
      const last = found.pieces.at(-1)!;
      const within = clamp(x, first.from, last.to);
      const piece = found.pieces.findLast((p) => p.from <= within && within <= p.to) ?? last;
      const u = piece.to === piece.from ? 0 : (within - piece.from) / (piece.to - piece.from);
      return mix[property](piece.start, piece.end, u);
    }
    case "choice": {
      const input = inputsOf(motion)[found.input];
      if (input?.kind !== "choice") throw new Error(`input ${found.input} is not a choice`);
      const { from, to, since } = choiceState(found.input, input.initial, trace);
      const transition = input.values[to]?.transition ?? 0;
      const progress = transition === 0 ? 1 : clamp((trace.time - since) / transition, 0, 1);
      return mix[property](found.values[from] ?? rest[property], found.values[to] ?? rest[property], progress);
    }
  }
}

function choiceOwner(motion: Checked, node: Id, property: Property) {
  for (const [input, found] of Object.entries(inputsOf(motion))) {
    if (found.kind === "choice" && Object.values(found.values).some((choice) => choice.set[node]?.[property] !== undefined)) {
      return [input, found.values] as const;
    }
  }
  return undefined;
}

function mapping(motion: Checked, clock: ClockId): { readonly driver: Driver; readonly pieces: ReadonlyArray<Piece<number>> } {
  if (clock === timeline) {
    const duration = motion.kind === "still" ? 0 : motion.duration;
    return { driver: { kind: "time" }, pieces: [{ from: 0, to: duration, start: 0, end: duration }] };
  }
  const found = clocksOf(motion)[clock];
  if (found === undefined) throw new Error(`unknown clock ${clock}`);
  if (found.kind === "input") {
    const input = inputsOf(motion)[found.input];
    if (input?.kind !== "range") throw new Error(`input ${found.input} is not a range`);
    return { driver: { kind: "range", input: found.input }, pieces: [{ from: input.min, to: input.max, start: input.min, end: input.max }] };
  }
  const parent = mapping(motion, found.parent);
  if (found.kind === "span") {
    const local = (u: number) => clamp(u - found.start, 0, found.duration);
    const cuts = [found.start, found.start + found.duration];
    return { driver: parent.driver, pieces: parent.pieces.flatMap((piece) => reshape(piece, cuts, () => local)) };
  }
  const { period } = found;
  return {
    driver: parent.driver,
    pieces: parent.pieces.flatMap((piece) => {
      const low = Math.min(piece.start, piece.end);
      const high = Math.max(piece.start, piece.end);
      const cuts = Array.from({ length: Math.max(0, Math.floor(high / period) - Math.ceil(low / period) + 1) }, (_, i) => (Math.ceil(low / period) + i) * period);
      return reshape(piece, cuts, (middle) => (u) => u - Math.floor(middle / period) * period);
    }),
  };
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

function sample<T>(keys: ReadonlyArray<Key<T>>, u: number, between: Mix<T>): T {
  const next = keys.findIndex((key) => key.at > u);
  if (next === 0) return keys[0]!.value;
  if (next === -1) return keys.at(-1)!.value;
  const a = keys[next - 1]!;
  const b = keys[next]!;
  return between(a.value, b.value, (u - a.at) / (b.at - a.at));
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

function rangeValue(motion: Checked, input: InputId, trace: Trace): number {
  const found = inputsOf(motion)[input];
  if (found?.kind !== "range") throw new Error(`input ${input} is not a range`);
  return clamp(eventsFor(input, "set", trace).at(-1)?.value ?? found.initial, found.min, found.max);
}
