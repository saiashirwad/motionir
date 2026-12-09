import { Clock, Context, Duration, Effect, Layer, Stream } from "effect";
import type { Scene } from "motionir";
import { proveCheck, type Check } from "motionir/prove";
import type { Timed } from "./schema.ts";

export class Prover extends Context.Service<
  Prover,
  {
    outcomes(scene: Scene, checks: ReadonlyArray<Check>): Stream.Stream<Timed>;
  }
>()("@motionir/effect/Prover") {
  static readonly layer = Layer.succeed(
    Prover,
    Prover.of({
      outcomes: (scene, checks) =>
        Stream.fromIterable(checks).pipe(
          Stream.mapEffect((check) =>
            Effect.timed(Effect.sync(() => proveCheck(scene, check))),
          ),
          Stream.map(([elapsed, outcome]) => ({
            outcome,
            ms: Duration.toMillis(elapsed),
          })),
        ),
    }),
  );
}
