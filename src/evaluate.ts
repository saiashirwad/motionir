import { time as global } from "./ir.ts";
import type { Binding, Color, Ease, Event, Input, Key, Property, SceneIR, Trace, Values, Vec } from "./ir.ts";
import type { Curve, FrameInput, Piece } from "./types.ts";

export interface Tracker {
  node(id: string): void;
  input(id: string): void;
}

export type Base = Omit<Trace, "time">;

export interface Env {
  readonly ir: SceneIR;
  readonly trace: Trace;
  readonly track?: Tracker;
}

type Mix<T> = (a: T, b: T, u: number) => T;
type Choose = Extract<Event, { kind: "choose" }>;
type Choice = Extract<Input, { kind: "choice" }>;
type Keyed = Extract<Binding<unknown>, { kind: "keys" }>;

export const defaults: Values = {
  offset: [0, 0],
  rotate: 0,
  scale: [1, 1],
  opacity: 1,
  size: [0, 0],
  fill: [0, 0, 0, 0],
  radius: 0,
  strokeWidth: 0,
  strokeColor: [0, 0, 0, 0],
  visible: true,
  content: "",
};

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpVec = (a: Vec, b: Vec, u: number): Vec => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
const lerpColor = (a: Color, b: Color, u: number): Color => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u), lerp(a[3], b[3], u)];
const pick = <T>(a: T, b: T, u: number): T => (u <= 0 ? a : b);

export const mix: { readonly [P in Property]: Mix<Values[P]> } = {
  offset: lerpVec,
  rotate: lerp,
  scale: lerpVec,
  opacity: lerp,
  size: lerpVec,
  fill: lerpColor,
  radius: lerp,
  strokeWidth: lerp,
  strokeColor: lerpColor,
  visible: pick,
  content: pick,
};

const mixer = <P extends Property>(property: P): Mix<Values[P]> => mix[property] as Mix<Values[P]>;

export const clamp = (t: number, min: number, max: number) => Math.min(max, Math.max(min, t));

export const own = <V>(record: Readonly<Record<string, V>>, id: string): V | undefined => (Object.hasOwn(record, id) ? record[id] : undefined);

export function normalize(input: FrameInput): Trace {
  if (typeof input === "number") return { time: input, inputs: {}, events: [] };
  return { time: input.time ?? 0, inputs: input.inputs ?? {}, events: input.events ?? [] };
}

export function ease(curve: Ease, p: number): number {
  switch (curve.kind) {
    case "linear":
      return p;
    case "step":
      return p >= 1 ? 1 : 0;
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

interface Prepared {
  readonly byInput: ReadonlyMap<string, ReadonlyArray<Event>>;
}

const prepared = new WeakMap<SceneIR, WeakMap<ReadonlyArray<Event>, Prepared>>();

function verify(ir: SceneIR, event: Event): void {
  const input = own(ir.inputs, event.input);
  if (input === undefined) throw new Error(`unknown input ${event.input}`);
  if (event.kind === "choose") {
    if (input.kind !== "choice") throw new Error(`a choose event cannot target range input ${event.input}`);
    if (!input.values.includes(event.value)) throw new Error(`${event.value} is not a value of input ${event.input}`);
    return;
  }
  if (input.kind !== "range") throw new Error(`a set event cannot target choice input ${event.input}`);
}

export function prepare(ir: SceneIR, events: ReadonlyArray<Event>): Prepared {
  const byEvents = prepared.get(ir) ?? new WeakMap<ReadonlyArray<Event>, Prepared>();
  prepared.set(ir, byEvents);
  const found = byEvents.get(events);
  if (found !== undefined) return found;
  const sorted = events.toSorted((a, b) => a.at - b.at);
  sorted.forEach((event) => verify(ir, event));
  const byInput = new Map<string, Event[]>();
  for (const event of sorted) byInput.set(event.input, [...(byInput.get(event.input) ?? []), event]);
  const made = { byInput };
  byEvents.set(events, made);
  return made;
}

const applied = (env: Env, id: string, t: number): ReadonlyArray<Event> =>
  prepare(env.ir, env.trace.events)
    .byInput.get(id)
    ?.filter((event) => event.at <= t) ?? [];

function choiceOf(env: Env, id: string): Choice {
  const input = own(env.ir.inputs, id);
  if (input === undefined) throw new Error(`unknown input ${id}`);
  if (input.kind !== "choice") throw new Error(`input ${id} is not a choice`);
  return input;
}

const chosen = (env: Env, id: string, t: number): ReadonlyArray<Choose> =>
  applied(env, id, t).filter((event): event is Choose => event.kind === "choose");

function settled(env: Env, id: string, input: Choice): string {
  const value = env.trace.inputs[id];
  return typeof value === "string" ? value : input.initial;
}

export function rangeValue(env: Env, id: string, t: number): number {
  const input = own(env.ir.inputs, id);
  if (input === undefined) throw new Error(`unknown input ${id}`);
  if (input.kind !== "range") throw new Error(`input ${id} is not a range`);
  env.track?.input(id);
  const last = applied(env, id, t).at(-1);
  const start = env.trace.inputs[id];
  const raw = last?.kind === "set" ? last.value : typeof start === "number" ? start : input.initial;
  return clamp(raw, input.min, input.max);
}

export function choiceValue(env: Env, id: string, t: number): string {
  const input = choiceOf(env, id);
  env.track?.input(id);
  return chosen(env, id, t).at(-1)?.value ?? settled(env, id, input);
}

export function inputValue(env: Env, id: string, t: number): string | number {
  const input = own(env.ir.inputs, id);
  if (input === undefined) throw new Error(`unknown input ${id}`);
  return input.kind === "range" ? rangeValue(env, id, t) : choiceValue(env, id, t);
}

export function clockTime(env: Env, id: string, t: number): number {
  if (id === global) return Math.max(0, t);
  const clock = own(env.ir.clocks, id);
  if (clock === undefined) {
    if (own(env.ir.inputs, id)?.kind === "range") return rangeValue(env, id, t);
    throw new Error(`unknown clock ${id}`);
  }
  const parent = clockTime(env, clock.parent, t);
  if (clock.kind === "span") return clamp(parent - clock.start, 0, clock.duration);
  return ((parent % clock.period) + clock.period) % clock.period;
}

const segmentOf = <T>(keys: ReadonlyArray<Key<T>>, u: number): number => keys.findLastIndex((key) => key.at <= u);

function sampleIn<T>(keys: ReadonlyArray<Key<T>>, segment: number, u: number, between: Mix<T>): T {
  if (segment < 0) return keys[0]!.value;
  if (segment >= keys.length - 1) return keys.at(-1)!.value;
  const a = keys[segment]!;
  const b = keys[segment + 1]!;
  return between(a.value, b.value, ease(a.ease, clamp((u - a.at) / (b.at - a.at), 0, 1)));
}

const sample = <T>(keys: ReadonlyArray<Key<T>>, u: number, between: Mix<T>): T => sampleIn(keys, segmentOf(keys, u), u, between);

export function evalBinding<P extends Property>(env: Env, property: P, binding: Binding<Values[P]>, t: number): Values[P] {
  switch (binding.kind) {
    case "const":
      return binding.value;
    case "keys":
      return sample(binding.keys, clockTime(env, binding.clock, t), mixer(property));
    case "match":
      return matched(env, property, binding, t);
  }
}

function matched<P extends Property>(env: Env, property: P, binding: Extract<Binding<Values[P]>, { kind: "match" }>, t: number): Values[P] {
  const input = choiceOf(env, binding.input);
  env.track?.input(binding.input);
  const events = chosen(env, binding.input, t);
  const start = settled(env, binding.input, input);
  const branch = (value: string, at: number): Values[P] => {
    const found = own(binding.cases, value) ?? binding.default;
    return found === undefined ? defaults[property] : evalBinding(env, property, found, at);
  };
  const fold = (count: number, at: number): Values[P] => {
    const event = events[count - 1];
    if (event === undefined) return branch(start, at);
    const progress = input.transition === 0 ? 1 : clamp((at - event.at) / input.transition, 0, 1);
    const target = branch(event.value, at);
    return progress >= 1 ? target : mixer(property)(fold(count - 1, event.at), target, ease(input.ease, progress));
  };
  return fold(events.length, t);
}

export function valueOf<P extends Property>(env: Env, id: string, property: P, t: number): Values[P] {
  env.track?.node(id);
  const binding = own(env.ir.bindings, id)?.[property] as Binding<Values[P]> | undefined;
  if (binding !== undefined) return evalBinding(env, property, binding, t);
  const node = own(env.ir.nodes, id);
  if (property === "size" && node?.kind === "text") {
    const content = valueOf(env, id, "content", t);
    return [content.length * node.fontSize * 0.56, node.fontSize * 1.25] as unknown as Values[P];
  }
  return defaults[property];
}

export function horizon(ir: SceneIR, events: ReadonlyArray<Event>): number {
  return events.reduce((latest, event) => {
    const input = own(ir.inputs, event.input);
    return Math.max(latest, event.at + (input?.kind === "choice" ? input.transition : 0));
  }, ir.duration);
}

interface Step {
  readonly cuts: (low: number, high: number) => ReadonlyArray<number>;
  readonly branch: (middle: number) => (u: number) => number;
}

function step(clock: Extract<SceneIR["clocks"][string], { kind: "span" | "loop" }>): Step {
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

const sortedUnique = (values: ReadonlyArray<number>, gap = 1e-9): ReadonlyArray<number> =>
  values.toSorted((a, b) => a - b).filter((value, i, all) => i === 0 || value - all[i - 1]! > gap);

function held(env: Env, id: string, until: number): ReadonlyArray<Piece<number>> {
  const breaks = sortedUnique([
    0,
    ...applied(env, id, until)
      .map((event) => event.at)
      .filter((at) => at > 0 && at < until),
    until,
  ]);
  if (breaks.length < 2) {
    const value = rangeValue(env, id, 0);
    return [{ from: 0, to: 0, start: value, end: value }];
  }
  return breaks.slice(1).map((to, i) => {
    const from = breaks[i]!;
    const value = rangeValue(env, id, (from + to) / 2);
    return { from, to, start: value, end: value };
  });
}

export function clockPieces(env: Env, id: string, until: number): ReadonlyArray<Piece<number>> {
  if (id === global) return [{ from: 0, to: until, start: 0, end: until }];
  const clock = own(env.ir.clocks, id);
  if (clock === undefined) {
    if (own(env.ir.inputs, id)?.kind === "range") return held(env, id, until);
    throw new Error(`unknown clock ${id}`);
  }
  const { cuts, branch } = step(clock);
  return clockPieces(env, clock.parent, until).flatMap((piece) =>
    reshape(piece, cuts(Math.min(piece.start, piece.end), Math.max(piece.start, piece.end)), branch),
  );
}

function keyed(binding: Binding<unknown>): ReadonlyArray<Keyed> {
  switch (binding.kind) {
    case "const":
      return [];
    case "keys":
      return [binding];
    case "match":
      return [...Object.values(binding.cases), ...(binding.default === undefined ? [] : [binding.default])].flatMap(keyed);
  }
}

export function moments(ir: SceneIR, base: Base, until: number): ReadonlyArray<number> {
  prepare(ir, base.events);
  const env: Env = { ir, trace: { ...base, time: until } };
  const pieces = new Map<string, ReadonlyArray<Piece<number>>>();
  const piecesOf = (id: string) => {
    const found = pieces.get(id) ?? clockPieces(env, id, until);
    pieces.set(id, found);
    return found;
  };
  const marks: number[] = [0, until];
  for (const id of Object.keys(ir.clocks)) for (const piece of piecesOf(id)) marks.push(piece.from, piece.to);
  for (const bindings of Object.values(ir.bindings)) {
    for (const binding of Object.values(bindings)) {
      if (binding === undefined) continue;
      for (const { clock, keys } of keyed(binding)) {
        for (const piece of piecesOf(clock)) {
          const low = Math.min(piece.start, piece.end);
          const high = Math.max(piece.start, piece.end);
          if (low === high) continue;
          for (const key of keys) {
            if (key.at > low && key.at < high) marks.push(piece.from + ((key.at - piece.start) / (piece.end - piece.start)) * (piece.to - piece.from));
          }
        }
      }
    }
  }
  for (const event of base.events) marks.push(event.at, event.at + (own(ir.inputs, event.input)?.kind === "choice" ? choiceOf(env, event.input).transition : 0));
  return sortedUnique(marks.filter((mark) => mark >= 0 && mark <= until));
}

function straight(ir: SceneIR, binding: Binding<unknown>, base: Base): boolean {
  switch (binding.kind) {
    case "const":
      return true;
    case "keys":
      return binding.keys.every((key, i) => key.ease.kind !== "cubic" || i === binding.keys.length - 1);
    case "match": {
      const children = [...Object.values(binding.cases), ...(binding.default === undefined ? [] : [binding.default])];
      const input = own(ir.inputs, binding.input);
      const moving = input?.kind === "choice" && input.transition > 0 && base.events.some((event) => event.input === binding.input);
      const flat = !moving || (input?.kind === "choice" && input.ease.kind !== "cubic" && children.every((child) => child.kind === "const"));
      return flat && children.every((child) => straight(ir, child, base));
    }
  }
}

const parts = (value: unknown): ReadonlyArray<number> => (typeof value === "number" ? [value] : (value as ReadonlyArray<number>));
const rebuild = <T>(like: T, numbers: ReadonlyArray<number>): T => (typeof like === "number" ? numbers[0] : numbers) as T;

function segment<T>(f: (t: number) => T, from: number, to: number): Piece<T> {
  const a = f(from);
  const b = f(to);
  if (to <= from) return { from, to, start: a, end: b };
  const middle = parts(f((from + to) / 2));
  const first = parts(a);
  const last = parts(b);
  if (first.every((x, i) => Math.abs(middle[i]! - (x + last[i]!) / 2) <= 1e-9 * (1 + Math.abs(middle[i]!)))) return { from, to, start: a, end: b };
  const inset = 1e-3;
  const near = parts(f(from + inset * (to - from)));
  const far = parts(f(to - inset * (to - from)));
  const lean = inset / (1 - 2 * inset);
  return {
    from,
    to,
    start: rebuild(a, near.map((x, i) => x - (far[i]! - x) * lean)),
    end: rebuild(b, far.map((x, i) => x + (x - near[i]!) * lean)),
  };
}

const flattening = 16;

export function curveOf<P extends Property>(ir: SceneIR, base: Base, id: string, property: P, until?: number): Curve<Values[P]> {
  if (own(ir.nodes, id) === undefined) throw new Error(`unknown node ${id}`);
  const end = until ?? horizon(ir, base.events);
  const env: Env = { ir, trace: { ...base, time: end } };
  const f = (t: number) => valueOf(env, id, property, t);
  const marks = moments(ir, base, end);
  const first = marks[0] ?? 0;
  const spans = marks.length < 2 ? [[first, first] as const] : marks.slice(1).map((to, i) => [marks[i]!, to] as const);
  if (property === "visible" || property === "content") {
    const raw = spans.map(([from, to]) => ({ from, to, start: f(from < to ? (from + to) / 2 : from), end: f(from < to ? (from + to) / 2 : from) }));
    const pieces = raw.reduce<Array<Piece<Values[P]>>>((all, piece) => {
      const last = all.at(-1);
      if (last !== undefined && last.start === piece.start) return [...all.slice(0, -1), { ...last, to: piece.to }];
      return [...all, piece];
    }, []);
    return { exact: true, pieces };
  }
  const binding = own(ir.bindings, id)?.[property];
  const exact = binding === undefined || straight(ir, binding, base);
  if (exact) return { exact, pieces: spans.map(([from, to]) => segment(f, from, to)) };
  return {
    exact,
    pieces: spans.flatMap(([from, to]) =>
      from === to
        ? [{ from, to, start: f(from), end: f(to) }]
        : Array.from({ length: flattening }, (_, k) => {
            const x0 = from + ((to - from) * k) / flattening;
            const x1 = from + ((to - from) * (k + 1)) / flattening;
            return { from: x0, to: x1, start: f(x0), end: f(x1) };
          }),
    ),
  };
}
