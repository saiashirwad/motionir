import type { Discrete, Property, SceneIR, Values } from "./ir.ts";
import { cell as makeCell, exact, lit, symbols, type Cell, type Lin } from "./lin.ts";
import type { Timeline } from "./motion.ts";
import { locate, type Enclosure, type Track } from "./track.ts";
import type { FrameBase } from "./types.ts";

export type Possible<P extends Property> = P extends Discrete ? ReadonlyArray<Values[P]> : Enclosure<Values[P]>;

export interface View {
  readonly ir: SceneIR;
  knots(node: string, property: Property): ArrayLike<number>;
  over<P extends Property>(node: string, property: P, cell: Cell): Possible<P>;
  blame(symbol: number): string | undefined;
  cell(from: number, to: number): Cell;
  readonly frame: ((time: number) => FrameBase) | undefined;
  clockKnots(id: string): ArrayLike<number>;
  clock(id: string, cell: Cell): Lin;
  changes(input: string): ArrayLike<number>;
  choices(input: string, cell: Cell): ReadonlyArray<string>;
  marks(): ArrayLike<number>;
  empty(cell: Cell): boolean;
  culprits(node: string, property: Property): ReadonlyArray<string>;
}

const discrete = (property: Property): property is Discrete => property === "visible" || property === "content";

export function values<T>(track: Track<T>, cell: Cell): ReadonlyArray<T> {
  if (!(cell.to > cell.from)) return [track.at(cell.from)];
  const { knots, points, shapes } = track;
  const i0 = locate(knots, cell.from);
  let i1 = locate(knots, cell.to);
  if (knots[i1] === cell.to && i1 > i0) i1 -= 1;
  const out: T[] = [];
  const keep = (value: T) => {
    if (!out.includes(value)) out.push(value);
  };
  for (let j = i0; j <= i1; j++) {
    const shape = shapes[j]!;
    keep(shape.kind === "hold" ? shape.value : track.at((Math.max(cell.from, knots[j]!) + Math.min(cell.to, knots[j + 1] ?? Infinity)) / 2));
    if (j > i0) keep(points[j]!);
  }
  return out;
}

const views = new WeakMap<Timeline, View>();

const none: ReadonlyArray<number> = [];
const nobody: ReadonlyArray<string> = [];

export function traceView(timeline: Timeline): View {
  const found = views.get(timeline);
  if (found !== undefined) return found;
  const table = symbols();
  const changes = new Map<string, ReadonlyArray<number>>();
  const made: View = {
    ir: timeline.ir,
    knots: (node, property) => timeline.track(node, property).knots,
    over: <P extends Property>(node: string, property: P, cell: Cell): Possible<P> => {
      const track = timeline.track(node, property);
      return (discrete(property) ? values(track, cell) : track.over(cell)) as Possible<P>;
    },
    blame: (symbol) => table.keys[symbol],
    cell: (from, to) => makeCell(from, to, table),
    frame: (time) => timeline.frame(time),
    clockKnots: (id) => timeline.timing(id).line.knots,
    clock: (id, cell) => {
      const timing = timeline.timing(id);
      const { knots, shapes } = timing.line;
      const shape = shapes[locate(knots, cell.mid)]!;
      if (shape.kind === "hold") return lit(shape.value);
      if (shape.kind !== "ramp" || shape.t1 === shape.t0) return lit(timing.at(cell.mid));
      const k = (shape.to - shape.from) / (shape.t1 - shape.t0);
      return exact(cell, shape.from + (cell.mid - shape.t0) * k, k);
    },
    changes: (input) => {
      const known = changes.get(input);
      if (known !== undefined) return known;
      const list = timeline.base.events.filter((event) => event.input === input).map((event) => event.at);
      changes.set(input, list);
      return list;
    },
    choices: (input, cell) => [String(timeline.input(input, cell.mid))],
    marks: () => none,
    empty: () => false,
    culprits: () => nobody,
  };
  views.set(timeline, made);
  return made;
}
