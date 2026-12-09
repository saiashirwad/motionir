import { isDiscrete, own, textBoxOf } from "./evaluate.ts";
import type { Box, Discrete, Property, PropertyMap, SceneIR } from "./ir.ts";
import {
  cell as makeCell,
  exact,
  interval,
  lit,
  symbols,
  type Cell,
  type Lin,
} from "./lin.ts";
import type { Timeline } from "./motion.ts";
import { locate, type Enclosure, type Timing, type Track } from "./track.ts";
import type { Cause, FrameBase } from "./types.ts";

export type Possible<P extends Property> = P extends Discrete
  ? ReadonlyArray<PropertyMap[P]>
  : Enclosure<PropertyMap[P]>;

export interface View {
  readonly ir: SceneIR;
  knots(layer: string, property: Property): ArrayLike<number>;
  over<P extends Property>(layer: string, property: P, cell: Cell): Possible<P>;
  blame(symbol: number): string | undefined;
  cause(symbol: number): Cause | undefined;
  loose(): ReadonlyArray<Cause>;
  cell(from: number, to: number): Cell;
  readonly frame: ((time: number) => FrameBase) | undefined;
  clockKnots(id: string): ArrayLike<number>;
  clock(id: string, cell: Cell): Lin;
  changes(param: string): ArrayLike<number>;
  choices(param: string, cell: Cell): ReadonlyArray<string>;
  settled(param: string, cell: Cell): ReadonlyArray<boolean>;
  marks(): ArrayLike<number>;
  empty(cell: Cell): boolean;
  culprits(layer: string, property: Property): ReadonlyArray<string>;
  textBox(layer: string, cell: Cell): Sides;
}

export type Sides = readonly [left: Lin, top: Lin, right: Lin, bottom: Lin];

export function sidesOf(
  boxes: ReadonlyArray<Box>,
  spread: (lo: number, hi: number, side: number) => Lin,
): Sides {
  const side = (i: number, pick: (box: Box) => number): Lin => {
    const values = boxes.map(pick);
    const [lo, hi] = [Math.min(...values), Math.max(...values)];
    return lo === hi ? lit(lo) : spread(lo, hi, i);
  };
  return [
    side(0, (box) => box.min[0]),
    side(1, (box) => box.min[1]),
    side(2, (box) => box.max[0]),
    side(3, (box) => box.max[1]),
  ];
}

export function clockLin(timing: Timing, cell: Cell): Lin {
  if (!(cell.to > cell.from)) return lit(timing.at(cell.from));
  const { knots, shapes } = timing.line;
  const shape = shapes[locate(knots, cell.mid)]!;
  if (shape.kind === "hold") return lit(shape.value);
  if (shape.kind !== "ramp" || shape.t1 === shape.t0)
    return lit(timing.at(cell.mid));
  const k = (shape.to - shape.from) / (shape.t1 - shape.t0);
  return exact(cell, shape.from + (cell.mid - shape.t0) * k, k);
}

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
    keep(
      shape.kind === "hold"
        ? shape.value
        : track.at(
            (Math.max(cell.from, knots[j]!) +
              Math.min(cell.to, knots[j + 1] ?? Infinity)) /
              2,
          ),
    );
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
    knots: (layer, property) => timeline.track(layer, property).knots,
    over: <P extends Property>(
      layer: string,
      property: P,
      cell: Cell,
    ): Possible<P> => {
      const track = timeline.track(layer, property);
      return (
        isDiscrete(property) ? values(track, cell) : track.over(cell)
      ) as Possible<P>;
    },
    blame: (symbol) => table.keys[symbol],
    cause: () => undefined,
    loose: () => [],
    cell: (from, to) => makeCell(from, to, table),
    frame: (time) => timeline.frame(time),
    clockKnots: (id) => timeline.timing(id).line.knots,
    clock: (id, cell) => clockLin(timeline.timing(id), cell),
    changes: (param) => {
      const known = changes.get(param);
      if (known !== undefined) return known;
      const spec = own(timeline.ir.params, param);
      const transition = spec?.kind === "choice" ? spec.transition : 0;
      const list: number[] = [];
      for (const event of timeline.base.events) {
        if (event.param !== param) continue;
        list.push(event.at);
        if (event.kind === "choose" && transition > 0)
          list.push(event.at + transition);
      }
      changes.set(param, list);
      return list;
    },
    choices: (param, cell) => [String(timeline.param(param, cell.mid))],
    settled: (param, cell) => [timeline.settled(param, cell.mid)],
    marks: () => none,
    empty: () => false,
    culprits: () => nobody,
    textBox: (layer, cell) =>
      sidesOf(
        values(timeline.track(layer, "content"), cell).map((content) =>
          textBoxOf(timeline.ir, layer, content),
        ),
        (lo, hi, side) =>
          interval(lo, hi, cell.symbol(`time:box:${layer}:${side}`)),
      ),
  };
  views.set(timeline, made);
  return made;
}
