import { clockPieces as piecesOf, curveOf, horizon, normalize, type Base, type Env, prepare } from "./evaluate.ts";
import type { Event, Property, Values } from "./ir.ts";
import { frameOf } from "./frame.ts";
import { sweep } from "./sweep.ts";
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
  return frameOf(scene.ir, normalize(input));
}

export function intervals(scene: Scene, predicate: (frame: Frame) => boolean, options?: QueryOptions): ReadonlyArray<Interval> {
  return sweep(scene.ir, baseOf(options), predicate, options?.until);
}

export function curve<P extends Property>(scene: Scene, node: NodeLike, property: P, options?: QueryOptions): Curve<Values[P]> {
  return curveOf(scene.ir, baseOf(options), idOf(node), property, options?.until);
}

export function clockPieces(scene: Scene, clock: ClockLike, options?: QueryOptions): ReadonlyArray<Piece<number>> {
  const base = baseOf(options);
  const until = options?.until ?? horizon(scene.ir, base.events);
  prepare(scene.ir, base.events);
  const env: Env = { ir: scene.ir, trace: { ...base, time: until } };
  return piecesOf(env, idOf(clock), until);
}
