import { Context, Effect, Layer, Queue, Stream } from "effect";

export class Frames extends Context.Service<Frames, {
  readonly stamps: Stream.Stream<number>;
}>()("motionir/Frames") {}

const animationFrames = Stream.suspend(() =>
  Stream.callback<number>(
    (queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          let handle = 0;
          const tick = (stamp: number) => {
            Queue.offerUnsafe(queue, stamp);
            handle = requestAnimationFrame(tick);
          };
          handle = requestAnimationFrame(tick);
          return () => cancelAnimationFrame(handle);
        }),
        (cancel) => Effect.sync(cancel),
      ),
    { bufferSize: 1, strategy: "sliding" },
  ));

export const browser: Layer.Layer<Frames> = Layer.succeed(Frames, { stamps: animationFrames });

export const synthetic = (stamps: ReadonlyArray<number>): Layer.Layer<Frames> => Layer.succeed(Frames, { stamps: Stream.fromIterable(stamps) });
