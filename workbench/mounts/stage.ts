import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import type { Scene, Trace as TraceValue, Vec } from "motionir";
import { draw } from "motionir/canvas";
import { Event, Params } from "../trace.ts";

const surface = (node: HTMLCanvasElement, size: Vec) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const context = node.getContext("2d");
      if (context === null) throw new Error("no 2d context");
      const ratio = devicePixelRatio;
      node.width = size[0] * ratio;
      node.height = size[1] * ratio;
      return { context, ratio };
    }),
    () =>
      Effect.sync(() => {
        node.width = 0;
        node.height = 0;
      }),
  );

const sourcesOf = (scene: Scene) =>
  Object.values(scene.ir.layers).flatMap((layer) =>
    layer.kind === "image" ? [layer.src] : [],
  );

const loadImage = (src: string) =>
  Effect.sync(() => {
    const image = new Image();
    image.src = src;
    return image;
  }).pipe(
    Effect.andThen((image) =>
      image.complete
        ? Effect.succeed(image)
        : Effect.callback<HTMLImageElement>((resume) => {
            image.addEventListener(
              "load",
              () => resume(Effect.succeed(image)),
              { once: true },
            );
            image.addEventListener(
              "error",
              () => resume(Effect.succeed(image)),
              { once: true },
            );
          }),
    ),
  );

export const stage = (scene: Scene) =>
  Mount.make(
    "Stage",
    {
      args: {
        time: Schema.Finite,
        params: Params,
        events: Schema.Array(Event),
      },
    },
    (node: HTMLCanvasElement, trace, changes) =>
      Effect.gen(function* () {
        const drawn = yield* surface(node, scene.ir.size);
        const images = new Map<string, HTMLImageElement>();
        let latest = trace;
        const render = Effect.sync(() => {
          drawn.context.setTransform(drawn.ratio, 0, 0, drawn.ratio, 0, 0);
          drawn.context.clearRect(0, 0, scene.ir.size[0], scene.ir.size[1]);
          draw(drawn.context, scene, latest, images);
        });
        const load = (src: string) =>
          Effect.gen(function* () {
            const image = yield* loadImage(src);
            images.set(src, image);
            yield* render;
          });
        yield* Effect.forEach(sourcesOf(scene), load, {
          concurrency: "unbounded",
        }).pipe(Effect.forkScoped);
        yield* render;
        yield* Stream.runForEach(changes, (next: TraceValue) =>
          Effect.sync(() => {
            latest = next;
          }).pipe(Effect.andThen(render)),
        );
        return Component.noop;
      }),
  );
