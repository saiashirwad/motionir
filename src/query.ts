import { mix, normalize, type Base, type Mix } from "./evaluate.ts";
import type { Event, Property, Values } from "./ir.ts";
import { not, type Bool } from "./expr.ts";
import { motionOf } from "./motion.ts";
import { solve } from "./solve.ts";
import { locate, shapeAt, type Shape } from "./track.ts";
import { traceView } from "./view.ts";
import type { ClockLike, Curve, Frame, FrameInput, Interval, NodeLike, Piece, Scene } from "./types.ts";

export type { Box, Curve, Frame, FrameInput, Interval, Matrix, NodeState, Piece } from "./types.ts";

export interface QueryOptions {
  readonly inputs?: Readonly<Record<string, string | number>>;
  readonly events?: ReadonlyArray<Event>;
  readonly until?: number;
}

const idOf = (like: { readonly id: string } | string): string => (typeof like === "string" ? like : like.id);

const baseOf = (options: QueryOptions | undefined): Base => ({ inputs: options?.inputs ?? {}, events: options?.events ?? [] });

export function at(scene: Scene, input: FrameInput): Frame {
  const trace = normalize(input);
  return motionOf(scene.ir).timeline({ inputs: trace.inputs, events: trace.events }).frame(trace.time);
}

export interface Intervals {
  readonly during: ReadonlyArray<Interval>;
  readonly unknown: ReadonlyArray<Interval>;
  readonly precision: number;
  readonly complete: boolean;
}

export function intervals(scene: Scene, holds: Bool, options?: QueryOptions & { readonly budget?: number }): Intervals {
  const timeline = motionOf(scene.ir).timeline(baseOf(options), options?.until);
  const solved = solve(traceView(timeline), not(holds), 0, timeline.until, options?.budget === undefined ? {} : { budget: options.budget });
  return { during: solved.fails, unknown: solved.unknown, precision: solved.precision, complete: solved.complete };
}

const flattening = 16;

const straight = (shape: Shape<unknown>): boolean => shape.kind === "hold" || shape.kind === "ramp";

export function curve<P extends Property>(scene: Scene, node: NodeLike, property: P, options?: QueryOptions): Curve<Values[P]> {
  const timeline = motionOf(scene.ir).timeline(baseOf(options), options?.until);
  const track = timeline.track(idOf(node), property);
  const lerp = mix[property] as Mix<Values[P]>;
  const { until } = timeline;
  const { knots, shapes } = track;
  if (until <= 0) {
    const value = track.at(0);
    return { exact: true, pieces: [{ from: 0, to: 0, start: value, end: value }] };
  }
  const first = locate(knots, 0);
  const last = locate(knots, until);
  const spans: Array<readonly [number, number, Shape<Values[P]>]> = [];
  for (let i = first; i <= last; i++) {
    const from = Math.max(0, knots[i]!);
    const to = Math.min(until, knots[i + 1] ?? Infinity);
    if (to > from) spans.push([from, to, shapes[i]!]);
  }
  if (property === "visible" || property === "content") {
    const pieces = spans.reduce<Array<Piece<Values[P]>>>((all, [from, to, shape]) => {
      const value = shapeAt(shape, (from + to) / 2, lerp);
      const prior = all.at(-1);
      if (prior !== undefined && prior.start === value) return [...all.slice(0, -1), { ...prior, to }];
      return [...all, { from, to, start: value, end: value }];
    }, []);
    return { exact: true, pieces };
  }
  const exact = spans.every(([, , shape]) => straight(shape));
  const pieces = spans.flatMap(([from, to, shape]): ReadonlyArray<Piece<Values[P]>> => {
    if (straight(shape)) return [{ from, to, start: shapeAt(shape, from, lerp), end: shapeAt(shape, to, lerp) }];
    return Array.from({ length: flattening }, (_, k) => {
      const x0 = from + ((to - from) * k) / flattening;
      const x1 = from + ((to - from) * (k + 1)) / flattening;
      return { from: x0, to: x1, start: shapeAt(shape, x0, lerp), end: shapeAt(shape, x1, lerp) };
    });
  });
  return { exact, pieces };
}

export function clockPieces(scene: Scene, clock: ClockLike, options?: QueryOptions): ReadonlyArray<Piece<number>> {
  return motionOf(scene.ir).timeline(baseOf(options), options?.until).clock(idOf(clock));
}
