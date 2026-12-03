import type { Color, Ease, Event, Property, SceneIR, Trace, Values, Vec } from "./ir.ts";
import type { FrameInput } from "./types.ts";

export type Base = Omit<Trace, "time">;

export type Mix<T> = (a: T, b: T, u: number) => T;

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

export function verify(ir: SceneIR, event: Event): void {
  const input = own(ir.inputs, event.input);
  if (input === undefined) throw new Error(`unknown input ${event.input}`);
  if (event.kind === "choose") {
    if (input.kind !== "choice") throw new Error(`a choose event cannot target range input ${event.input}`);
    if (!input.values.includes(event.value)) throw new Error(`${event.value} is not a value of input ${event.input}`);
    return;
  }
  if (input.kind !== "range") throw new Error(`a set event cannot target choice input ${event.input}`);
}

export function horizon(ir: SceneIR, events: ReadonlyArray<Event>): number {
  return events.reduce((latest, event) => {
    const input = own(ir.inputs, event.input);
    return Math.max(latest, event.at + (input?.kind === "choice" ? input.transition : 0));
  }, ir.duration);
}
