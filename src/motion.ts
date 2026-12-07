import { horizon, own, verify, type Base } from "./evaluate.ts";
import { buildFrame } from "./frame.ts";
import type { Binding, Event, Property, SceneIR, Trace, Values } from "./ir.ts";
import { compile, inputAt, project, timingOf, type Source, type Timing, type Track } from "./track.ts";
import type { FrameBase, Piece } from "./types.ts";

export interface Timeline {
  readonly ir: SceneIR;
  readonly base: Base;
  readonly until: number;
  track<P extends Property>(node: string, property: P): Track<Values[P]>;
  clock(id: string): ReadonlyArray<Piece<number>>;
  frame(time: number): FrameBase;
  timing(id: string): Timing;
  input(id: string, time: number): string | number;
  moments(): ReadonlyArray<number>;
}

export interface Motion {
  readonly ir: SceneIR;
  timeline(base: Base, until?: number): Timeline;
}

interface Shelf {
  readonly until: number;
  readonly ids: ReadonlyArray<string>;
  readonly signature: string;
  readonly tracks: Map<string, Track<unknown>>;
}

const capacity = 1024;

const motions = new WeakMap<SceneIR, Motion>();

export function motionOf(ir: SceneIR): Motion {
  const found = motions.get(ir);
  if (found !== undefined) return found;
  const made = createMotion(ir);
  motions.set(ir, made);
  return made;
}

const vacant = (record: object): boolean => {
  for (const _ in record) return false;
  return true;
};

const canonical = (base: Base, until: number): string =>
  base.events.length === 0 && vacant(base.inputs)
    ? `${until}`
    : JSON.stringify([
    Object.entries(base.inputs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    base.events.toSorted((a, b) => a.at - b.at).map((event) => [event.kind, event.at, event.input, event.value]),
    until,
  ]);

const grow = (until: number, time: number): number => {
  let next = Math.max(until, 1);
  while (next < time) next *= 2;
  return next;
};

function createMotion(ir: SceneIR): Motion {
  const store = new Map<string, Shelf[]>();
  const timelines = new Map<string, Timeline>();
  const recent = new WeakMap<object, WeakMap<object, Map<number, Timeline>>>();
  const motion: Motion = {
    ir,
    timeline: (base, until) => {
      const end = until ?? horizon(ir, base.events);
      const byEvents = recent.get(base.inputs) ?? new WeakMap<object, Map<number, Timeline>>();
      recent.set(base.inputs, byEvents);
      const byUntil = byEvents.get(base.events) ?? new Map<number, Timeline>();
      byEvents.set(base.events, byUntil);
      const quick = byUntil.get(end);
      if (quick !== undefined) return quick;
      const key = canonical(base, end);
      const found = timelines.get(key);
      if (found !== undefined) {
        timelines.delete(key);
        timelines.set(key, found);
        byUntil.set(end, found);
        return found;
      }
      const made = createTimeline(motion, store, base, end);
      timelines.set(key, made);
      byUntil.set(end, made);
      if (timelines.size > capacity) timelines.delete(timelines.keys().next().value!);
      return made;
    },
  };
  return motion;
}

type Keyed = Extract<Binding<unknown>, { kind: "keys" }>;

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

const sortedUnique = (values: ReadonlyArray<number>, gap = 1e-9): ReadonlyArray<number> =>
  values.toSorted((a, b) => a - b).filter((value, i, all) => i === 0 || value - all[i - 1]! > gap);

function createTimeline(motion: Motion, store: Map<string, Shelf[]>, base: Base, until: number): Timeline {
  const { ir } = motion;
  const sorted = base.events.toSorted((a, b) => a.at - b.at);
  sorted.forEach((event) => verify(ir, event));
  const byInput = new Map<string, Event[]>();
  for (const event of sorted) {
    const list = byInput.get(event.input);
    if (list === undefined) byInput.set(event.input, [event]);
    else list.push(event);
  }
  const timings = new Map<string, Timing>();
  const tracks = new Map<string, Map<Property, Track<unknown>>>();
  const projections = new Map<string, string>();
  const none: ReadonlyArray<Event> = [];
  const src: Source = {
    ir,
    base,
    until,
    events: (id) => byInput.get(id) ?? none,
    timing: (id) => {
      const found = timings.get(id);
      if (found !== undefined) return found;
      const made = timingOf(src, id);
      timings.set(id, made);
      return made;
    },
  };
  const projected = (id: string): string => {
    const found = projections.get(id);
    if (found !== undefined) return found;
    const made = project(src, id);
    projections.set(id, made);
    return made;
  };
  let marks: ReadonlyArray<number> | undefined;
  const timeline: Timeline = {
    ir,
    base,
    until,
    track: <P extends Property>(node: string, property: P): Track<Values[P]> => {
      let row = tracks.get(node);
      if (row === undefined) {
        row = new Map();
        tracks.set(node, row);
      }
      const found = row.get(property);
      if (found !== undefined) return found as Track<Values[P]>;
      const key = `${node}\u0000${property}`;
      const shelves = store.get(key) ?? [];
      let made: Track<unknown> | undefined;
      for (const shelf of shelves) {
        if (shelf.until !== until) continue;
        made = shelf.tracks.get(shelf.ids.map(projected).join("\u0001"));
        if (made !== undefined) break;
      }
      if (made === undefined) {
        const fresh = compile(src, node, property);
        const ids = Object.keys(fresh.reads).sort();
        const signature = ids.join("\u0001");
        let shelf = shelves.find((each) => each.until === until && each.signature === signature);
        if (shelf === undefined) {
          shelf = { until, ids, signature, tracks: new Map() };
          shelves.push(shelf);
          store.set(key, shelves);
        }
        shelf.tracks.set(ids.map((id) => fresh.reads[id]!).join("\u0001"), fresh);
        made = fresh;
      }
      row.set(property, made);
      return made as Track<Values[P]>;
    },
    clock: (id) => src.timing(id).pieces,
    timing: (id) => src.timing(id),
    input: (id, time) => inputAt(src, id, time),
    frame: (time) => (time > until ? motion.timeline(base, grow(until, time)).frame(time) : buildFrame(ir, timeline, time)),
    moments: () => (marks ??= momentsOf(ir, src, sorted)),
  };
  return timeline;
}

function momentsOf(ir: SceneIR, src: Source, events: ReadonlyArray<Event>): ReadonlyArray<number> {
  const { until } = src;
  const marks: number[] = [0, until];
  for (const id of Object.keys(ir.clocks)) for (const piece of src.timing(id).pieces) marks.push(piece.from, piece.to);
  for (const bindings of Object.values(ir.bindings)) {
    for (const binding of Object.values(bindings)) {
      if (binding === undefined) continue;
      for (const { clock, keys } of keyed(binding as Binding<unknown>)) {
        for (const piece of src.timing(clock).pieces) {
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
  for (const event of events) {
    const input = own(ir.inputs, event.input);
    marks.push(event.at, event.at + (input?.kind === "choice" ? input.transition : 0));
  }
  return sortedUnique(marks.filter((mark) => mark >= 0 && mark <= until));
}

export function frameOf(ir: SceneIR, trace: Trace): FrameBase {
  return motionOf(ir).timeline({ inputs: trace.inputs, events: trace.events }).frame(trace.time);
}
