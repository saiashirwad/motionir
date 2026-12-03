import { time as global } from "../../src/ir.ts";
import type { Binding, Color, Ease, Event, Input, Key, Property, SceneIR, Trace, Values, Vec } from "../../src/ir.ts";
import type { Box, Frame, FrameInput, Matrix, NodeState } from "../../src/types.ts";
import { apply, centered, covers, hull, intersects, invert, local, multiply, transform, union } from "../../src/space.ts";

interface Tracker {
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

const discrete = (property: Property): boolean => property === "visible" || property === "content";

const shaped = (property: Property, curve: Ease, p: number): number => (discrete(property) && curve.kind !== "step" ? p : ease(curve, p));

function sampleIn<T>(property: Property, keys: ReadonlyArray<Key<T>>, segment: number, u: number, between: Mix<T>): T {
  if (segment < 0) return keys[0]!.value;
  if (segment >= keys.length - 1) return keys.at(-1)!.value;
  const a = keys[segment]!;
  const b = keys[segment + 1]!;
  return between(a.value, b.value, shaped(property, a.ease, clamp((u - a.at) / (b.at - a.at), 0, 1)));
}

const sample = <T>(property: Property, keys: ReadonlyArray<Key<T>>, u: number, between: Mix<T>): T => sampleIn(property, keys, segmentOf(keys, u), u, between);

export function evalBinding<P extends Property>(env: Env, property: P, binding: Binding<Values[P]>, t: number): Values[P] {
  switch (binding.kind) {
    case "const":
      return binding.value;
    case "keys":
      return sample(property, binding.keys, clockTime(env, binding.clock, t), mixer(property));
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
    return progress >= 1 ? target : mixer(property)(fold(count - 1, event.at), target, shaped(property, input.ease, progress));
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


const idOf = (like: { readonly id: string } | string): string => (typeof like === "string" ? like : like.id);

const parentTables = new WeakMap<SceneIR, ReadonlyMap<string, string>>();

function parentsOf(ir: SceneIR): ReadonlyMap<string, string> {
  const found = parentTables.get(ir);
  if (found !== undefined) return found;
  const table = new Map<string, string>();
  for (const [id, node] of Object.entries(ir.nodes)) if (node.kind === "group") for (const child of node.children) table.set(child, id);
  parentTables.set(ir, table);
  return table;
}

export function referenceFrame(ir: SceneIR, trace: Trace, track?: Tracker): Frame {
  prepare(ir, trace.events);
  const env: Env = track === undefined ? { ir, trace } : { ir, trace, track };
  const t = trace.time;
  const parents = parentsOf(ir);
  const values = new Map<string, unknown>();
  const matrices = new Map<string, Matrix>();
  const locals = new Map<string, Matrix>();
  const alphas = new Map<string, number>();
  const shown = new Map<string, boolean>();
  const boxes = new Map<string, Box | undefined>();
  const states = new Map<string, NodeState>();

  const cached = <K, V>(store: Map<K, V>, key: K, make: () => V): V => {
    if (store.has(key)) return store.get(key) as V;
    const made = make();
    store.set(key, made);
    return made;
  };

  const nodeOf = (id: string) => {
    const node = own(ir.nodes, id);
    if (node === undefined) throw new Error(`unknown node ${id}`);
    track?.node(id);
    return node;
  };

  const value = <P extends Property>(id: string, property: P): Values[P] => {
    nodeOf(id);
    return cached(values, `${id}\u0000${property}`, () => valueOf(env, id, property, t)) as Values[P];
  };

  const localOf = (id: string): Matrix =>
    cached(locals, id, () => local({ offset: value(id, "offset"), rotate: value(id, "rotate"), scale: value(id, "scale") }));

  const worldOf = (id: string): Matrix =>
    cached(matrices, id, () => {
      const parent = parents.get(id);
      return parent === undefined ? localOf(id) : multiply(worldOf(parent), localOf(id));
    });

  const opacityOf = (id: string): number =>
    cached(alphas, id, () => {
      const parent = parents.get(id);
      return value(id, "opacity") * (parent === undefined ? 1 : opacityOf(parent));
    });

  const visibleOf = (id: string): boolean =>
    cached(shown, id, () => {
      const parent = parents.get(id);
      return value(id, "visible") && opacityOf(id) > 0 && (parent === undefined || visibleOf(parent));
    });

  const localBox = (id: string): Box | undefined => {
    const node = nodeOf(id);
    switch (node.kind) {
      case "group":
        return undefined;
      case "path":
        return hull(node.points);
      default:
        return centered(value(id, "size"));
    }
  };

  const boundsOf = (id: string): Box | undefined =>
    cached(boxes, id, () => {
      const node = nodeOf(id);
      if (node.kind === "group") {
        return union(
          node.children
            .filter(visibleOf)
            .map(boundsOf)
            .filter((box): box is Box => box !== undefined),
        );
      }
      const box = localBox(id);
      return box === undefined ? undefined : transform(worldOf(id), box);
    });

  const state = (id: string): NodeState =>
    cached(states, id, () => {
      const node = nodeOf(id);
      return {
        id,
        kind: node.kind,
        local: localOf(id),
        world: worldOf(id),
        bounds: boundsOf(id),
        localOpacity: value(id, "opacity"),
        opacity: opacityOf(id),
        visible: visibleOf(id),
        size: value(id, "size"),
        fill: value(id, "fill"),
        radius: value(id, "radius"),
        stroke: { width: value(id, "strokeWidth"), color: value(id, "strokeColor") },
        content: node.kind === "text" ? value(id, "content") : undefined,
      };
    });

  const leaves = (id: string): ReadonlyArray<string> => {
    const node = nodeOf(id);
    return node.kind === "group" ? node.children.flatMap(leaves) : [id];
  };

  const input = (like: { readonly id: string } | string): string | number => inputValue(env, idOf(like), t);

  const overlaps = (a: string, b: string): boolean => {
    if (!visibleOf(a) || !visibleOf(b)) return false;
    const boxA = boundsOf(a);
    const boxB = boundsOf(b);
    return boxA !== undefined && boxB !== undefined && intersects(boxA, boxB);
  };

  const hit = (point: Vec): string | undefined =>
    leaves(ir.root)
      .toReversed()
      .find((id) => {
        if (!visibleOf(id)) return false;
        const box = localBox(id);
        return box !== undefined && covers(box, apply(invert(worldOf(id)), point));
      });

  const frame: Frame = {
    scene: ir,
    time: t,
    trace,
    node: (id) => state(idOf(id)),
    bounds: (id) => boundsOf(idOf(id)),
    opacity: (id) => opacityOf(idOf(id)),
    visible: (id) => visibleOf(idOf(id)),
    value: (id, property) => value(idOf(id), property),
    clock: (id) => clockTime(env, idOf(id), t),
    input: input as Frame["input"],
    overlaps: (a, b) => overlaps(idOf(a), idOf(b)),
    hit,
    shift: (dt) => referenceFrame(ir, { ...trace, time: t + dt }, track),
  };
  return frame;
}
