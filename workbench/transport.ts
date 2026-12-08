import {
  createTransport,
  step,
  timeOf,
  traceOf,
  type TransportAction,
  type TransportState as TransportStateValue,
} from "@motionir/player/transport";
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
import type { Trace as TraceValue } from "motionir";
import { Event, Params, Trace } from "./trace.ts";

export { step, timeOf };

export const TransportState: Schema.Codec<TransportStateValue> = Schema.Struct({
  playing: Schema.Boolean,
  at: Schema.Finite,
  since: Schema.Finite,
  params: Params,
  events: Schema.Array(Event),
});
export type TransportState = TransportStateValue;

export const Action: Schema.Codec<TransportAction> = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choose"),
    param: Schema.String,
    value: Schema.String,
    transition: Schema.Finite,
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
export type Action = TransportAction;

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
>()("motionir/Transport") {
  static readonly layer: Layer.Layer<Transport> = Layer.effect(
    Transport,
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const now = Effect.map(
        clock.monotonicTimeNanos,
        (nanos) => Number(nanos) / 1e9,
      );
      const state = yield* SubscriptionRef.make<TransportState>(
        createTransport(yield* now),
      );
      const currentTrace = (current: TransportState) =>
        Effect.map(now, (at): TraceValue => traceOf(current, at));
      return Transport.of({
        changes: Stream.mapEffect(SubscriptionRef.changes(state), (current) =>
          Effect.map(currentTrace(current), (trace) => ({
            trace,
            playing: current.playing,
          })),
        ),
        trace: Effect.flatMap(SubscriptionRef.get(state), currentTrace),
        apply: (action) =>
          Effect.flatMap(now, (at) =>
            SubscriptionRef.update(state, (current) =>
              step(current, action, at),
            ),
          ),
      });
    }),
  );
}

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
