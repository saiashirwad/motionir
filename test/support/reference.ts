import { time as global } from "../../packages/motionir/src/ir.ts";
import type {
  Binding,
  Color,
  Ease,
  Event,
  Keyframe,
  Param,
  Property,
  PropertyMap,
  SceneIR,
  Trace,
  Vec,
} from "../../packages/motionir/src/ir.ts";
import {
  mixPaint,
  transparentPaint,
} from "../../packages/motionir/src/evaluate.ts";
import type {
  Box,
  FrameBase,
  FrameInput,
  LayerState,
  Matrix,
} from "../../packages/motionir/src/types.ts";
import {
  apply,
  centered,
  covers,
  coversEllipse,
  coversRoundedRect,
  intersect,
  intersects,
  invert,
  local,
  multiply,
  pathBounds,
  transform,
  union,
} from "../../packages/motionir/src/space.ts";
import {
  clipsOf,
  isContainer,
  parentsOf,
} from "../../packages/motionir/src/tree.ts";

interface Tracker {
  layer(id: string): void;
  param(id: string): void;
}

export type Base = Omit<Trace, "time">;

export interface Env {
  readonly ir: SceneIR;
  readonly trace: Trace;
  readonly track?: Tracker;
}

type Mix<T> = (a: T, b: T, u: number) => T;
type Choose = Extract<Event, { kind: "choose" }>;
type Choice = Extract<Param, { kind: "choice" }>;

export const defaults: PropertyMap = {
  offset: [0, 0],
  rotate: 0,
  scale: [1, 1],
  opacity: 1,
  size: [0, 0],
  fill: transparentPaint,
  radius: 0,
  strokeWidth: 0,
  strokeColor: [0, 0, 0, 0],
  visible: true,
  content: "",
};

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpVec = (a: Vec, b: Vec, u: number): Vec => [
  lerp(a[0], b[0], u),
  lerp(a[1], b[1], u),
];
const lerpColor = (a: Color, b: Color, u: number): Color => [
  lerp(a[0], b[0], u),
  lerp(a[1], b[1], u),
  lerp(a[2], b[2], u),
  lerp(a[3], b[3], u),
];
const pick = <T>(a: T, b: T, u: number): T => (u <= 0 ? a : b);

export const mix: { readonly [P in Property]: Mix<PropertyMap[P]> } = {
  offset: lerpVec,
  rotate: lerp,
  scale: lerpVec,
  opacity: lerp,
  size: lerpVec,
  fill: mixPaint,
  radius: lerp,
  strokeWidth: lerp,
  strokeColor: lerpColor,
  visible: pick,
  content: pick,
};

const mixer = <P extends Property>(property: P): Mix<PropertyMap[P]> =>
  mix[property] as Mix<PropertyMap[P]>;

export const clamp = (t: number, min: number, max: number) =>
  Math.min(max, Math.max(min, t));

export const own = <V>(
  record: Readonly<Record<string, V>>,
  id: string,
): V | undefined => (Object.hasOwn(record, id) ? record[id] : undefined);

export function normalize(input: FrameInput): Trace {
  if (typeof input === "number") return { time: input, params: {}, events: [] };
  return {
    time: input.time ?? 0,
    params: input.params ?? {},
    events: input.events ?? [],
  };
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
      const bezier = (a: number, b: number, t: number) =>
        3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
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
  readonly byParam: ReadonlyMap<string, ReadonlyArray<Event>>;
}

const prepared = new WeakMap<
  SceneIR,
  WeakMap<ReadonlyArray<Event>, Prepared>
>();

function verify(ir: SceneIR, event: Event): void {
  const param = own(ir.params, event.param);
  if (param === undefined) throw new Error(`unknown param ${event.param}`);
  if (event.kind === "choose") {
    if (param.kind !== "choice")
      throw new Error(
        `a choose event cannot target range param ${event.param}`,
      );
    if (!param.values.includes(event.value))
      throw new Error(`${event.value} is not a value of param ${event.param}`);
    return;
  }
  if (param.kind !== "range")
    throw new Error(`a set event cannot target choice param ${event.param}`);
}

export function prepare(ir: SceneIR, events: ReadonlyArray<Event>): Prepared {
  const byEvents =
    prepared.get(ir) ?? new WeakMap<ReadonlyArray<Event>, Prepared>();
  prepared.set(ir, byEvents);
  const found = byEvents.get(events);
  if (found !== undefined) return found;
  const sorted = events.toSorted((a, b) => a.at - b.at);
  sorted.forEach((event) => verify(ir, event));
  const byParam = new Map<string, Event[]>();
  for (const event of sorted)
    byParam.set(event.param, [...(byParam.get(event.param) ?? []), event]);
  const made = { byParam };
  byEvents.set(events, made);
  return made;
}

const applied = (env: Env, id: string, t: number): ReadonlyArray<Event> =>
  prepare(env.ir, env.trace.events)
    .byParam.get(id)
    ?.filter((event) => event.at <= t) ?? [];

function choiceOf(env: Env, id: string): Choice {
  const param = own(env.ir.params, id);
  if (param === undefined) throw new Error(`unknown param ${id}`);
  if (param.kind !== "choice") throw new Error(`param ${id} is not a choice`);
  return param;
}

const chosen = (env: Env, id: string, t: number): ReadonlyArray<Choose> =>
  applied(env, id, t).filter(
    (event): event is Choose => event.kind === "choose",
  );

function settled(env: Env, id: string, param: Choice): string {
  const value = env.trace.params[id];
  return typeof value === "string" ? value : param.initial;
}

export function rangeValue(env: Env, id: string, t: number): number {
  const param = own(env.ir.params, id);
  if (param === undefined) throw new Error(`unknown param ${id}`);
  if (param.kind !== "range") throw new Error(`param ${id} is not a range`);
  env.track?.param(id);
  const last = applied(env, id, t).at(-1);
  const start = env.trace.params[id];
  const raw =
    last?.kind === "set"
      ? last.value
      : typeof start === "number"
        ? start
        : param.initial;
  return clamp(raw, param.min, param.max);
}

export function choiceValue(env: Env, id: string, t: number): string {
  const param = choiceOf(env, id);
  env.track?.param(id);
  return chosen(env, id, t).at(-1)?.value ?? settled(env, id, param);
}

export function settledAt(env: Env, id: string, t: number): boolean {
  const param = choiceOf(env, id);
  if (param.transition === 0) return true;
  const last = chosen(env, id, t).at(-1);
  return last === undefined || t - last.at >= param.transition;
}

export function paramValue(env: Env, id: string, t: number): string | number {
  const param = own(env.ir.params, id);
  if (param === undefined) throw new Error(`unknown param ${id}`);
  return param.kind === "range"
    ? rangeValue(env, id, t)
    : choiceValue(env, id, t);
}

function fires(
  env: Env,
  clock: Extract<SceneIR["clocks"][string], { kind: "since" }>,
  t: number,
): ReadonlyArray<number> {
  const param = choiceOf(env, clock.param);
  env.track?.param(clock.param);
  let prev = settled(env, clock.param, param);
  const out: number[] = [];
  for (const event of chosen(env, clock.param, t)) {
    const hit =
      clock.edge === "enter"
        ? prev !== clock.value && event.value === clock.value
        : prev === clock.value && event.value !== clock.value;
    if (hit) out.push(event.at);
    prev = event.value;
  }
  return out;
}

export function clockTime(env: Env, id: string, t: number): number {
  if (id === global) return Math.max(0, t);
  const clock = own(env.ir.clocks, id);
  if (clock === undefined) {
    if (own(env.ir.params, id)?.kind === "range") return rangeValue(env, id, t);
    throw new Error(`unknown clock ${id}`);
  }
  if (clock.kind === "since") {
    const last = fires(env, clock, t).at(-1);
    return last === undefined
      ? clock.duration
      : clamp(t - last, 0, clock.duration);
  }
  const parent = clockTime(env, clock.parent, t);
  if (clock.kind === "span")
    return clamp(parent - clock.start, 0, clock.duration);
  return ((parent % clock.period) + clock.period) % clock.period;
}

const segmentOf = <T>(
  keyframes: ReadonlyArray<Keyframe<T>>,
  u: number,
): number => keyframes.findLastIndex((key) => key.at <= u);

const discrete = (property: Property): boolean =>
  property === "visible" || property === "content";

const shaped = (property: Property, curve: Ease, p: number): number =>
  discrete(property) && curve.kind !== "step" ? p : ease(curve, p);

function sampleIn<T>(
  property: Property,
  keyframes: ReadonlyArray<Keyframe<T>>,
  segment: number,
  u: number,
  between: Mix<T>,
): T {
  if (segment < 0) return keyframes[0]!.value;
  if (segment >= keyframes.length - 1) return keyframes.at(-1)!.value;
  const a = keyframes[segment]!;
  const b = keyframes[segment + 1]!;
  return between(
    a.value,
    b.value,
    shaped(property, a.ease, clamp((u - a.at) / (b.at - a.at), 0, 1)),
  );
}

const sample = <T>(
  property: Property,
  keyframes: ReadonlyArray<Keyframe<T>>,
  u: number,
  between: Mix<T>,
): T => sampleIn(property, keyframes, segmentOf(keyframes, u), u, between);

export function evalBinding<P extends Property>(
  env: Env,
  property: P,
  binding: Binding<PropertyMap[P]>,
  t: number,
): PropertyMap[P] {
  switch (binding.kind) {
    case "const":
      return binding.value;
    case "keyframes":
      return sample(
        property,
        binding.keyframes,
        clockTime(env, binding.clock, t),
        mixer(property),
      );
    case "match":
      return matched(env, property, binding, t);
  }
}

function matched<P extends Property>(
  env: Env,
  property: P,
  binding: Extract<Binding<PropertyMap[P]>, { kind: "match" }>,
  t: number,
): PropertyMap[P] {
  const param = choiceOf(env, binding.param);
  env.track?.param(binding.param);
  const events = chosen(env, binding.param, t);
  const start = settled(env, binding.param, param);
  const branch = (value: string, at: number): PropertyMap[P] => {
    const found = own(binding.cases, value) ?? binding.default;
    return found === undefined
      ? defaults[property]
      : evalBinding(env, property, found, at);
  };
  const fold = (count: number, at: number): PropertyMap[P] => {
    const event = events[count - 1];
    if (event === undefined) return branch(start, at);
    const progress =
      param.transition === 0
        ? 1
        : clamp((at - event.at) / param.transition, 0, 1);
    const target = branch(event.value, at);
    return progress >= 1
      ? target
      : mixer(property)(
          fold(count - 1, event.at),
          target,
          shaped(property, param.ease, progress),
        );
  };
  return fold(events.length, t);
}

export function valueOf<P extends Property>(
  env: Env,
  id: string,
  property: P,
  t: number,
): PropertyMap[P] {
  env.track?.layer(id);
  const binding = own(env.ir.bindings, id)?.[property] as
    | Binding<PropertyMap[P]>
    | undefined;
  if (binding !== undefined) return evalBinding(env, property, binding, t);
  const layer = own(env.ir.layers, id);
  if (property === "size" && layer?.kind === "text") {
    const { min, max } = layer.metrics[valueOf(env, id, "content", t)]!;
    return [max[0] - min[0], max[1] - min[1]] as unknown as PropertyMap[P];
  }
  return defaults[property];
}

export function horizon(ir: SceneIR, events: ReadonlyArray<Event>): number {
  return events.reduce((latest, event) => {
    const param = own(ir.params, event.param);
    if (param?.kind !== "choice") return latest;
    let longest = param.transition;
    for (const clock of Object.values(ir.clocks))
      if (clock.kind === "since" && clock.param === event.param)
        longest = Math.max(longest, clock.duration);
    return Math.max(latest, event.at + longest);
  }, ir.duration);
}

const idOf = (like: { readonly id: string } | string): string =>
  typeof like === "string" ? like : like.id;

export function referenceFrame(
  ir: SceneIR,
  trace: Trace,
  track?: Tracker,
): FrameBase {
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
  const states = new Map<string, LayerState>();

  const cached = <K, V>(store: Map<K, V>, key: K, make: () => V): V => {
    if (store.has(key)) return store.get(key) as V;
    const made = make();
    store.set(key, made);
    return made;
  };

  const layerOf = (id: string) => {
    const layer = own(ir.layers, id);
    if (layer === undefined) throw new Error(`unknown layer ${id}`);
    track?.layer(id);
    return layer;
  };

  const value = <P extends Property>(
    id: string,
    property: P,
  ): PropertyMap[P] => {
    layerOf(id);
    return cached(values, `${id}\u0000${property}`, () =>
      valueOf(env, id, property, t),
    ) as PropertyMap[P];
  };

  const localOf = (id: string): Matrix =>
    cached(locals, id, () =>
      local({
        offset: value(id, "offset"),
        rotate: value(id, "rotate"),
        scale: value(id, "scale"),
      }),
    );

  const worldOf = (id: string): Matrix =>
    cached(matrices, id, () => {
      const parent = parents.get(id);
      return parent === undefined
        ? localOf(id)
        : multiply(worldOf(parent), localOf(id));
    });

  const opacityOf = (id: string): number =>
    cached(alphas, id, () => {
      const parent = parents.get(id);
      return (
        value(id, "opacity") * (parent === undefined ? 1 : opacityOf(parent))
      );
    });

  const visibleOf = (id: string): boolean =>
    cached(shown, id, () => {
      const parent = parents.get(id);
      return (
        value(id, "visible") &&
        opacityOf(id) > 0 &&
        (parent === undefined || visibleOf(parent))
      );
    });

  const apertureOf = (id: string): Box | undefined => {
    const layer = layerOf(id);
    if (layer.kind !== "clip") return undefined;
    const box =
      layer.shape.kind === "path"
        ? pathBounds(layer.shape.segments)
        : centered(value(id, "size"));
    return box === undefined ? undefined : transform(worldOf(id), box);
  };

  const clipWorld = (id: string, box: Box | undefined): Box | undefined => {
    let current = box;
    for (const clipId of clipsOf(ir, id)) {
      if (current === undefined) return undefined;
      const aperture = apertureOf(clipId);
      if (aperture === undefined) return undefined;
      current = intersect(current, aperture);
    }
    return current;
  };

  const localBox = (id: string): Box | undefined => {
    const layer = layerOf(id);
    switch (layer.kind) {
      case "group":
      case "clip":
        return undefined;
      case "path":
        return pathBounds(layer.segments);
      case "text":
        return layer.metrics[value(id, "content")];
      default:
        return centered(value(id, "size"));
    }
  };

  const boundsOf = (id: string): Box | undefined =>
    cached(boxes, id, () => {
      const layer = layerOf(id);
      if (isContainer(layer)) {
        const merged = union(
          layer.children
            .filter(visibleOf)
            .map(boundsOf)
            .filter((box): box is Box => box !== undefined),
        );
        const ownClip =
          layer.kind === "clip"
            ? merged === undefined
              ? undefined
              : (() => {
                  const a = apertureOf(id);
                  return a === undefined ? undefined : intersect(merged, a);
                })()
            : merged;
        return clipWorld(id, ownClip);
      }
      const box = localBox(id);
      return clipWorld(
        id,
        box === undefined ? undefined : transform(worldOf(id), box),
      );
    });

  const state = (id: string): LayerState =>
    cached(states, id, () => {
      const layer = layerOf(id);
      return {
        id,
        kind: layer.kind,
        local: localOf(id),
        world: worldOf(id),
        bounds: boundsOf(id),
        localOpacity: value(id, "opacity"),
        opacity: opacityOf(id),
        visible: visibleOf(id),
        size: value(id, "size"),
        fill: value(id, "fill"),
        radius: value(id, "radius"),
        stroke: {
          width: value(id, "strokeWidth"),
          color: value(id, "strokeColor"),
        },
        content: layer.kind === "text" ? value(id, "content") : undefined,
      };
    });

  const leaves = (id: string): ReadonlyArray<string> => {
    const layer = layerOf(id);
    return isContainer(layer) ? layer.children.flatMap(leaves) : [id];
  };

  const param = (like: { readonly id: string } | string): string | number =>
    paramValue(env, idOf(like), t);

  const overlaps = (a: string, b: string): boolean => {
    if (!visibleOf(a) || !visibleOf(b)) return false;
    const boxA = boundsOf(a);
    const boxB = boundsOf(b);
    return boxA !== undefined && boxB !== undefined && intersects(boxA, boxB);
  };

  const passesClip = (clipId: string, point: Vec): boolean => {
    const layer = layerOf(clipId);
    if (layer.kind !== "clip") return true;
    const localPt = apply(invert(worldOf(clipId)), point);
    if (layer.shape.kind === "rect")
      return coversRoundedRect(
        value(clipId, "size"),
        value(clipId, "radius"),
        localPt,
      );
    if (layer.shape.kind === "ellipse")
      return coversEllipse(value(clipId, "size"), localPt);
    const box = pathBounds(layer.shape.segments);
    return box !== undefined && covers(box, localPt);
  };

  const hit = (point: Vec): string | undefined =>
    leaves(ir.root)
      .toReversed()
      .find((id) => {
        if (!visibleOf(id)) return false;
        const box = localBox(id);
        if (
          box === undefined ||
          !covers(box, apply(invert(worldOf(id)), point))
        )
          return false;
        return clipsOf(ir, id).every((clipId) => passesClip(clipId, point));
      });

  const frame: FrameBase = {
    scene: ir,
    time: t,
    trace,
    layer: (id) => state(idOf(id)),
    bounds: (id) => boundsOf(idOf(id)),
    opacity: (id) => opacityOf(idOf(id)),
    visible: (id) => visibleOf(idOf(id)),
    value: (id, property) => value(idOf(id), property),
    clock: (id) => clockTime(env, idOf(id), t),
    param: param as FrameBase["param"],
    settled: (id) => settledAt(env, idOf(id), t),
    overlaps: (a, b) => overlaps(idOf(a), idOf(b)),
    hit,
  };
  return frame;
}
