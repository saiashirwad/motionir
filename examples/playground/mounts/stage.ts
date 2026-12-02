import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import { draw } from "../../../src/canvas.ts";
import { Event, type Trace, type Vec } from "../../../src/model.ts";
import type { Checked } from "../../../src/validate.ts";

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

const sourcesOf = (motion: Checked) => Object.values(motion.nodes).flatMap((node) => (node.kind === "image" ? [node.src] : []));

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
            image.addEventListener("load", () => resume(Effect.succeed(image)), { once: true });
            image.addEventListener("error", () => resume(Effect.succeed(image)), { once: true });
          }),
    ),
  );

export const stage = (motion: Checked) =>
  Mount.make(
    "Stage",
    { args: { time: Schema.Finite, events: Schema.Array(Event) } },
    (node: HTMLCanvasElement, trace, changes) =>
      Effect.gen(function* () {
        const drawn = yield* surface(node, motion.size);
        const images = new Map<string, HTMLImageElement>();
        let latest = trace;
        const render = Effect.sync(() => {
          drawn.context.setTransform(drawn.ratio, 0, 0, drawn.ratio, 0, 0);
          drawn.context.clearRect(0, 0, motion.size[0], motion.size[1]);
          draw(drawn.context, motion, latest, images);
        });
        const load = (src: string) =>
          Effect.gen(function* () {
            const image = yield* loadImage(src);
            images.set(src, image);
            yield* render;
          });
        yield* Effect.forEach(sourcesOf(motion), load, { concurrency: "unbounded" }).pipe(Effect.forkScoped);
        yield* render;
        yield* Stream.runForEach(changes, (next: Trace) =>
          Effect.sync(() => {
            latest = next;
          }).pipe(Effect.andThen(render)),
        );
        return Component.noop;
      }),
  );
