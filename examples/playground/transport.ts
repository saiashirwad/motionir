import {
  Clock,
  Context,
  Effect,
  Layer,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect";
import { Command } from "effect/ui";
import type { Scene, Trace as TraceValue } from "motionir";
import { Event, Params, Trace } from "./trace.ts";

export const TransportState = Schema.Struct({
  playing: Schema.Boolean,
  at: Schema.Finite,
  since: Schema.Finite,
  params: Params,
  events: Schema.Array(Event),
});
export type TransportState = typeof TransportState.Type;

export const Action = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choose"),
    param: Schema.String,
    value: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("set"),
    param: Schema.String,
    value: Schema.Finite,
  }),
  Schema.Struct({ kind: Schema.Literal("scrub"), time: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("pause") }),
  Schema.Struct({ kind: Schema.Literal("resume") }),
  Schema.Struct({ kind: Schema.Literal("restart") }),
  Schema.Struct({ kind: Schema.Literal("replay"), trace: Trace }),
]);
export type Action = typeof Action.Type;

export const timeOf = (state: TransportState, now: number): number =>
  state.playing ? state.at + (now - state.since) : state.at;

export const step = (
  state: TransportState,
  action: Action,
  now: number,
  scene: Scene,
): TransportState => {
  const at = timeOf(state, now);
  switch (action.kind) {
    case "choose": {
      const found = scene.ir.params[action.param];
      const transition = found?.kind === "choice" ? found.transition : 0;
      const stamped = state.playing ? at : Math.max(0, at - transition);
      return {
        ...state,
        events: [
          ...state.events.filter(
            (event) =>
              event.at <= at &&
              (state.playing ||
                event.param !== action.param ||
                event.at < stamped),
          ),
          {
            kind: "choose",
            at: stamped,
            param: action.param,
            value: action.value,
          },
        ],
      };
    }
    case "set":
      return {
        ...state,
        events: [
          ...state.events.filter(
            (event) =>
              event.at <= at &&
              (state.playing ||
                event.param !== action.param ||
                event.at !== at),
          ),
          { kind: "set", at, param: action.param, value: action.value },
        ],
      };
    case "scrub":
      return { ...state, playing: false, at: action.time, since: now };
    case "pause":
      return state.playing
        ? { ...state, playing: false, at, since: now }
        : state;
    case "resume":
      return state.playing
        ? state
        : { ...state, playing: true, at, since: now };
    case "restart":
      return { playing: true, at: 0, since: now, params: {}, events: [] };
    case "replay":
      return {
        playing: false,
        at: action.trace.time,
        since: now,
        params: action.trace.params,
        events: action.trace.events,
      };
  }
};

export class Transport extends Context.Service<
  Transport,
  {
    readonly changes: Stream.Stream<{
      readonly trace: TraceValue;
      readonly playing: boolean;
    }>;
    readonly trace: Effect.Effect<TraceValue>;
    readonly apply: (action: Action) => Effect.Effect<void>;
  }
>()("motionir/Transport") {}

export const live = (scene: Scene): Layer.Layer<Transport> =>
  Layer.effect(
    Transport,
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const now = Effect.map(
        clock.monotonicTimeNanos,
        (nanos) => Number(nanos) / 1e9,
      );
      const state = yield* SubscriptionRef.make<TransportState>({
        playing: true,
        at: 0,
        since: yield* now,
        params: {},
        events: [],
      });
      const traceOf = (current: TransportState) =>
        Effect.map(now, (at): TraceValue => ({
          time: timeOf(current, at),
          params: current.params,
          events: current.events,
        }));
      return Transport.of({
        changes: Stream.mapEffect(SubscriptionRef.changes(state), (current) =>
          Effect.map(traceOf(current), (trace) => ({
            trace,
            playing: current.playing,
          })),
        ),
        trace: Effect.flatMap(SubscriptionRef.get(state), traceOf),
        apply: (action) =>
          Effect.flatMap(now, (at) =>
            SubscriptionRef.update(state, (current) =>
              step(current, action, at, scene),
            ),
          ),
      });
    }),
  );

export class Act extends Command.Service<Act>()("motionir/Act", {
  args: Schema.Struct({ action: Action }),
}) {}

export const act = Act.toLayer(
  Effect.map(
    Transport,
    (transport) =>
      ({ action }) =>
        transport.apply(action),
  ),
);

export class Copy extends Command.Service<Copy>()("motionir/Copy", {
  args: Schema.Struct({ text: Schema.String }),
}) {}

export const copy = Copy.toLayer(({ text }) =>
  Effect.promise(() => navigator.clipboard.writeText(text)),
);
