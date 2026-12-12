import { Context, Duration, Effect, Layer, Stream } from "effect";
import type { Scene } from "motionir";
import { runCheck, type Check } from "motionir/check";
import type { Timed } from "./schema.ts";

export class Checker extends Context.Service<
  Checker,
  {
    outcomes(scene: Scene, checks: ReadonlyArray<Check>): Stream.Stream<Timed>;
  }
>()("@motionir/effect/Checker") {
  static readonly layer = Layer.succeed(
    Checker,
    Checker.of({
      outcomes: (scene, checks) =>
        Stream.fromIterable(checks).pipe(
          Stream.mapEffect((check) =>
            Effect.timed(Effect.sync(() => runCheck(scene, check))),
          ),
          Stream.map(([elapsed, outcome]) => ({
            outcome,
            ms: Duration.toMillis(elapsed),
          })),
        ),
    }),
  );
}
