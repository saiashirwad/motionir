import type { Timed } from "@motionir/effect/schema";
import { Clock, Context, Duration, Effect, Layer, Stream } from "effect";
import type { Scene } from "motionir";
import { proveCheck, type Check } from "motionir/prove";

export class Prover extends Context.Service<
  Prover,
  {
    outcomes(
      scene: Scene,
      checks: ReadonlyArray<Check>,
      budget: Duration.Input,
    ): Stream.Stream<Timed>;
  }
>()("@motionir/cli/Prover") {
  static readonly layer = Layer.succeed(
    Prover,
    Prover.of({
      outcomes: (scene, checks, budget) =>
        Stream.fromIterable(checks).pipe(
          Stream.mapEffect((check) =>
            Clock.clockWith((clock) => {
              const deadline =
                clock.currentTimeMillisUnsafe() + Duration.toMillis(budget);
              return Effect.timed(
                Effect.sync(() =>
                  proveCheck(scene, check, {
                    stop: () => clock.currentTimeMillisUnsafe() >= deadline,
                  }),
                ),
              );
            }),
          ),
          Stream.map(([elapsed, outcome]) => ({
            outcome,
            ms: Duration.toMillis(elapsed),
          })),
        ),
    }),
  );
}
