import { inputsOf, type Checked } from "./validate.ts";
import type {
  Animatable,
  Animation,
  Clock,
  ClockId,
  Id,
  InputId,
  Interactive,
  Key,
  Lane,
  LaneOf,
  Override,
  OverrideOf,
  Property,
  Seconds,
  Vec,
} from "./model.ts";

export type InputState =
  | { readonly kind: "choice"; readonly value: string; readonly from: string; readonly since: Seconds }
  | { readonly kind: "range"; readonly value: number };

export interface Moment {
  readonly time: Seconds;
  readonly inputs: Readonly<Record<InputId, InputState>>;
}

export const rest: Animatable = { offset: [0, 0], rotate: 0, scale: [1, 1], opacity: 1 };

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpVec = (a: Vec, b: Vec, u: number): Vec => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];

const mix: { readonly [P in Property]: (a: Animatable[P], b: Animatable[P], u: number) => Animatable[P] } = {
  offset: lerpVec,
  rotate: lerp,
  scale: lerpVec,
  opacity: lerp,
};

export function valueAt<P extends Property>(motion: Checked, node: Id, property: P, moment: Moment): Animatable[P] {
  if (motion.kind === "still") return rest[property];
  const lane = motion.lanes.find((l: Lane): l is LaneOf<P> & Lane => l.node === node && l.kind === property);
  if (lane !== undefined) return sample(lane.keys, clockTime(motion, lane.clock, moment), mix[property]);
  if (motion.kind === "animation") return rest[property];

  const input = motion.variants.find((v) => v.set.some((o) => o.node === node && o.kind === property))?.input;
  if (input === undefined) return rest[property];
  const state = choice(motion, input, moment);
  const valueIn = (value: string) =>
    motion.variants
      .find((v) => v.input === input && v.value === value)
      ?.set.find((o: Override): o is OverrideOf<P> & Override => o.node === node && o.kind === property)?.value ??
    rest[property];
  const change = Object.values(motion.clocks).find(
    (c): c is Extract<Clock, { kind: "change" }> => c.kind === "change" && c.input === input,
  );
  const progress =
    change === undefined || change.duration === 0 ? 1 : clamp((moment.time - state.since) / change.duration, 0, 1);
  return mix[property](valueIn(state.from), valueIn(state.value), progress);
}

export function clockTime(motion: Checked<Animation | Interactive>, id: ClockId, moment: Moment): Seconds {
  const clock = lookup(motion.clocks, id);
  switch (clock.kind) {
    case "root":
      return clamp(moment.time, 0, clock.duration);
    case "span":
      return clamp(clockTime(motion, clock.parent, moment) - clock.start, 0, clock.duration);
    case "loop": {
      const t = clockTime(motion, clock.parent, moment);
      return ((t % clock.period) + clock.period) % clock.period;
    }
    case "input":
      return range(motion, clock.input, moment);
    case "change":
      return clamp(moment.time - choice(motion, clock.input, moment).since, 0, clock.duration);
  }
}

function sample<T>(keys: ReadonlyArray<Key<T>>, t: Seconds, between: (a: T, b: T, u: number) => T): T {
  const next = keys.findIndex((key) => key.t > t);
  if (next === 0) return keys[0]!.value;
  if (next === -1) return keys.at(-1)!.value;
  const a = keys[next - 1]!;
  const b = keys[next]!;
  return between(a.value, b.value, (t - a.t) / (b.t - a.t));
}

function choice(motion: Checked<Animation | Interactive>, id: InputId, moment: Moment) {
  const state = moment.inputs[id];
  if (state?.kind === "choice") return state;
  const input = lookup(inputsOf(motion), id);
  if (state !== undefined || input.kind !== "choice") throw new Error(`input ${id} is not a choice`);
  const first = input.values[0] ?? "";
  return { kind: "choice", value: first, from: first, since: -Infinity } as const;
}

function range(motion: Checked<Animation | Interactive>, id: InputId, moment: Moment): number {
  const state = moment.inputs[id];
  if (state?.kind === "range") return state.value;
  const input = lookup(inputsOf(motion), id);
  if (state !== undefined || input.kind !== "range") throw new Error(`input ${id} is not a range`);
  return input.min;
}

const clamp = (t: number, min: number, max: number) => Math.min(max, Math.max(min, t));

function lookup<T>(table: Readonly<Record<string, T>>, id: string): T {
  const found = table[id];
  if (found === undefined) throw new Error(`unknown id ${id}`);
  return found;
}
