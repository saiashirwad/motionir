import { Clock, Context, Effect, Layer, Schema, Stream, SubscriptionRef } from "effect";
import { Command } from "effect/ui";
import { Event, InputId, Trace } from "../../src/model.ts";
import { inputsOf } from "../../src/tables.ts";
import type { Checked } from "../../src/validate.ts";

export const TransportState = Schema.Struct({
  playing: Schema.Boolean,
  at: Schema.Finite,
  since: Schema.Finite,
  events: Schema.Array(Event),
});
export type TransportState = typeof TransportState.Type;

export const Action = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("choose"), input: InputId, value: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("set"), input: InputId, value: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("seek"), time: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("scrub"), time: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("pause") }),
  Schema.Struct({ kind: Schema.Literal("resume") }),
  Schema.Struct({ kind: Schema.Literal("restart") }),
  Schema.Struct({ kind: Schema.Literal("replay"), trace: Trace }),
]);
export type Action = typeof Action.Type;

export const timeOf = (state: TransportState, now: number): number => (state.playing ? state.at + (now - state.since) : state.at);

export const step = (state: TransportState, action: Action, now: number, motion: Checked): TransportState => {
  const at = timeOf(state, now);
  switch (action.kind) {
    case "choose": {
      const found = inputsOf(motion)[action.input];
      const transition = found?.kind === "choice" ? (found.values[action.value]?.transition ?? 0) : 0;
      const stamped = state.playing ? at : at - transition;
      return {
        ...state,
        events: [
          ...state.events.filter((event) => event.at <= at && (state.playing || event.input !== action.input || event.at < stamped)),
          { kind: "choose", at: stamped, input: action.input, value: action.value },
        ],
      };
    }
    case "set":
      return {
        ...state,
        events: [
          ...state.events.filter((event) => event.at <= at && (state.playing || event.input !== action.input || event.at !== at)),
          { kind: "set", at, input: action.input, value: action.value },
        ],
      };
    case "seek":
      return { ...state, at: action.time, since: now };
    case "scrub":
      return { ...state, playing: false, at: action.time, since: now };
    case "pause":
      return state.playing ? { ...state, playing: false, at, since: now } : state;
    case "resume":
      return state.playing ? state : { ...state, playing: true, at, since: now };
    case "restart":
      return { playing: true, at: 0, since: now, events: [] };
    case "replay":
      return { playing: false, at: action.trace.time, since: now, events: action.trace.events };
  }
};

export class Transport extends Context.Service<Transport, {
  readonly changes: Stream.Stream<{ readonly trace: Trace; readonly playing: boolean }>;
  readonly trace: Effect.Effect<Trace>;
  readonly apply: (action: Action) => Effect.Effect<void>;
}>()("motionir/Transport") {}

export const live = (motion: Checked): Layer.Layer<Transport> =>
  Layer.effect(
    Transport,
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const now = Effect.map(clock.monotonicTimeNanos, (nanos) => Number(nanos) / 1e9);
      const state = yield* SubscriptionRef.make<TransportState>({ playing: true, at: 0, since: yield* now, events: [] });
      const traceOf = (current: TransportState) => Effect.map(now, (at): Trace => ({ time: timeOf(current, at), events: current.events }));
      return Transport.of({
        changes: Stream.mapEffect(SubscriptionRef.changes(state), (current) => Effect.map(traceOf(current), (trace) => ({ trace, playing: current.playing }))),
        trace: Effect.flatMap(SubscriptionRef.get(state), traceOf),
        apply: (action) => Effect.flatMap(now, (at) => SubscriptionRef.update(state, (current) => step(current, action, at, motion))),
      });
    }),
  );

export class Act extends Command.Service<Act>()("motionir/Act", { args: Schema.Struct({ action: Action }) }) {}

export const act = Act.toLayer(Effect.map(Transport, (transport) => ({ action }) => transport.apply(action)));

export class Copy extends Command.Service<Copy>()("motionir/Copy", { args: Schema.Struct({ text: Schema.String }) }) {}

export const copy = Copy.toLayer(({ text }) => Effect.promise(() => navigator.clipboard.writeText(text)));
