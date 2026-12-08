import { Context, Effect, Layer, Stream } from "effect";
import type { Scene } from "motionir";
import {
  prove,
  type Check,
  type Outcome,
  type ProveOptions,
} from "motionir/prove";

export class Prover extends Context.Service<
  Prover,
  {
    outcomes(
      scene: Scene,
      checks: ReadonlyArray<Check>,
      options: ProveOptions,
    ): Stream.Stream<Outcome>;
  }
>()("@motionir/cli/Prover") {
  static readonly layer = Layer.succeed(
    Prover,
    Prover.of({
      outcomes: (scene, checks, options) =>
        Stream.fromIterable(checks).pipe(
          Stream.mapEffect((check) =>
            Effect.sync(() => prove(scene, [check], options).outcomes),
          ),
          Stream.flattenIterable,
        ),
    }),
  );
}
