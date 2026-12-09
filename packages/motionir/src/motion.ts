import { horizon, memory, own, rangeDriver, type Base } from "./evaluate.ts";
import { buildFrame } from "./frame.ts";
import type {
  Binding,
  Event,
  Property,
  PropertyMap,
  SceneIR,
  Trace,
} from "./ir.ts";
import {
  compile,
  paramAt,
  settledAt,
  timingOf,
  type Source,
  type Timing,
  type Track,
} from "./track.ts";
import type { FrameBase, Piece } from "./types.ts";
import { traceIssues } from "./validate.ts";

export interface Timeline {
  readonly ir: SceneIR;
  readonly base: Base;
  readonly until: number;
  track<P extends Property>(layer: string, property: P): Track<PropertyMap[P]>;
  timing(id: string): Timing;
  clock(id: string): ReadonlyArray<Piece<number>>;
  param(id: string, time: number): string | number;
  settled(id: string, time: number): boolean;
  frame(time: number): FrameBase;
  moments(): ReadonlyArray<number>;
}

export interface Motion {
  readonly ir: SceneIR;
  timeline(base: Base, until?: number): Timeline;
}

const none: ReadonlyArray<Event> = [];
const empty: Base = { params: {}, events: none };

const capacity = 512;
const frameCapacity = 512;

const grow = (current: number, target: number): number =>
  Math.max(target, current > 0 ? current * 2 : target);

const vacant = (record: Readonly<Record<string, unknown>>): boolean => {
  for (const key in record) if (Object.hasOwn(record, key)) return false;
  return true;
};

const motions = new WeakMap<SceneIR, Motion>();

export function motionOf(ir: SceneIR): Motion {
  const found = motions.get(ir);
  if (found !== undefined) return found;

  const timelines = new Map<string, Timeline>();
  const quiet = new Map<number, Timeline>();
  const recent = new WeakMap<object, WeakMap<object, Map<number, Timeline>>>();
  const shared = new Map<string, Track<unknown>>();
  const timings = new Map<string, Timing>();

  const signature = (base: Base, until: number): string =>
    base.events.length === 0 && vacant(base.params)
      ? `|${until}`
      : JSON.stringify([
          until,
          Object.entries(base.params).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
          base.events,
        ]);

  const motion: Motion = {
    ir,
    timeline(base: Base, until?: number): Timeline {
      const end = until ?? horizon(ir, base.events);
      if (base.events.length === 0 && vacant(base.params)) {
        const hit = quiet.get(end);
        if (hit !== undefined) return hit;
        const made = makeTimeline(motion, empty, end, shared, timings);
        quiet.set(end, made);
        return made;
      }
      const fast = recent.get(base.params)?.get(base.events)?.get(end);
      if (fast !== undefined) return fast;
      const key = signature(base, end);
      const hit = timelines.get(key);
      const remember = (entry: Timeline) => {
        const byEvents =
          recent.get(base.params) ??
          new WeakMap<object, Map<number, Timeline>>();
        recent.set(base.params, byEvents);
        const byEnd = byEvents.get(base.events) ?? new Map<number, Timeline>();
        byEvents.set(base.events, byEnd);
        byEnd.set(end, entry);
      };
      if (hit !== undefined) {
        timelines.delete(key);
        timelines.set(key, hit);
        remember(hit);
        return hit;
      }
      const made = makeTimeline(motion, base, end, shared, timings);
      timelines.set(key, made);
      if (timelines.size > capacity)
        timelines.delete(timelines.keys().next().value!);
      remember(made);
      return made;
    },
  };

  motions.set(ir, motion);
  return motion;
}

type Keyed = Extract<Binding<unknown>, { kind: "keyframes" }>;

function keyed(binding: Binding<unknown>): ReadonlyArray<Keyed> {
  switch (binding.kind) {
    case "const":
      return [];
    case "keyframes":
      return [binding];
    case "match":
      return [
        ...Object.values(binding.cases),
        ...(binding.default === undefined ? [] : [binding.default]),
      ].flatMap(keyed);
  }
}

function makeTimeline(
  motion: Motion,
  base: Base,
  until: number,
  shared: Map<string, Track<unknown>>,
  sharedTimings: Map<string, Timing>,
): Timeline {
  const { ir } = motion;
  const issues = traceIssues(ir, base);
  if (issues.length > 0)
    throw new Error(
      issues.map(({ path, message }) => `${path}: ${message}`).join("\n"),
    );
  const byParam = new Map<string, Event[]>();
  for (const event of base.events) {
    const list = byParam.get(event.param);
    if (list === undefined) byParam.set(event.param, [event]);
    else list.push(event);
  }
  for (const list of byParam.values()) list.sort((a, b) => a.at - b.at);

  const localTimings = new Map<string, Timing>();
  const tracks = new Map<string, Track<unknown>>();
  const frames = new Map<number, FrameBase>();
  let marks: ReadonlyArray<number> | undefined;

  const src: Source = {
    ir,
    base,
    until,
    events: (id) => byParam.get(id) ?? none,
    timing: (id) => {
      const hit = localTimings.get(id);
      if (hit !== undefined) return hit;
      const made = timingOf(src, id);
      if (made.driver === undefined) {
        const key = `${id}\u0000${until}`;
        const cached = sharedTimings.get(key);
        if (cached !== undefined) {
          localTimings.set(id, cached);
          return cached;
        }
        sharedTimings.set(key, made);
      }
      localTimings.set(id, made);
      return made;
    },
  };

  const timeline: Timeline = {
    ir,
    base,
    until,
    track: <P extends Property>(
      layer: string,
      property: P,
    ): Track<PropertyMap[P]> => {
      const key = `${layer}\u0000${property}`;
      const hit = tracks.get(key);
      if (hit !== undefined) return hit as Track<PropertyMap[P]>;

      const freeKey = `${key}\u0000${until}`;
      const found = shared.get(freeKey);
      if (found !== undefined) {
        tracks.set(key, found);
        return found as Track<PropertyMap[P]>;
      }

      const fresh = compile(src, layer, property);
      const ids = Object.keys(fresh.reads).sort();
      const cacheKey =
        ids.length === 0
          ? freeKey
          : `${freeKey}\u0000${ids.map((id) => `${id}=${fresh.reads[id]}`).join("\u0001")}`;
      const existing = shared.get(cacheKey);
      if (existing !== undefined) {
        tracks.set(key, existing);
        return existing as Track<PropertyMap[P]>;
      }
      shared.set(cacheKey, fresh as Track<unknown>);
      if (ids.length === 0) shared.set(freeKey, fresh as Track<unknown>);
      tracks.set(key, fresh as Track<unknown>);
      return fresh;
    },
    timing: (id) => src.timing(id),
    clock: (id) => src.timing(id).pieces,
    param: (id, time) => paramAt(src, id, time),
    settled: (id, time) => settledAt(src, id, time),
    frame: (time) => {
      if (time > until)
        return motion.timeline(base, grow(until, time)).frame(time);
      const hit = frames.get(time);
      if (hit !== undefined) return hit;
      const made = buildFrame(ir, timeline, time);
      if (frames.size >= frameCapacity)
        frames.delete(frames.keys().next().value!);
      frames.set(time, made);
      return made;
    },
    moments: () => {
      marks ??= collectMoments(ir, src, until);
      return marks;
    },
  };

  return timeline;
}

function collectMoments(
  ir: SceneIR,
  src: Source,
  until: number,
): ReadonlyArray<number> {
  const marks: number[] = [0, until];
  for (const id of Object.keys(ir.clocks))
    for (const piece of src.timing(id).pieces) marks.push(piece.from, piece.to);
  for (const bindings of Object.values(ir.bindings)) {
    for (const binding of Object.values(bindings)) {
      if (binding === undefined) continue;
      for (const { clock, keyframes } of keyed(binding as Binding<unknown>)) {
        if (rangeDriver(ir, clock) !== undefined) continue;
        const timing = src.timing(clock);
        for (const piece of timing.pieces) {
          marks.push(piece.from, piece.to);
          const low = Math.min(piece.start, piece.end);
          const high = Math.max(piece.start, piece.end);
          if (low === high) continue;
          for (const kf of keyframes) {
            if (kf.at > low && kf.at < high) {
              marks.push(
                piece.from +
                  ((kf.at - piece.start) / (piece.end - piece.start)) *
                    (piece.to - piece.from),
              );
            }
          }
        }
      }
    }
  }
  for (const event of src.base.events) {
    const param = own(ir.params, event.param);
    marks.push(event.at);
    if (param?.kind === "choice") {
      if (param.transition > 0) marks.push(event.at + param.transition);
      const mem = memory(ir, event.param);
      if (mem > param.transition) marks.push(event.at + mem);
    }
  }
  return [...new Set(marks.filter((t) => t >= 0 && t <= until))].sort(
    (a, b) => a - b,
  );
}

export function frameOf(ir: SceneIR, trace: Trace): FrameBase {
  return motionOf(ir)
    .timeline({ params: trace.params, events: trace.events })
    .frame(trace.time);
}
