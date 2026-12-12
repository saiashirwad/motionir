import { Effect, Queue, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import type { Scene } from "motionir";
import { ParamsSchema } from "@motionir/effect/schema";
import { marksOf, type CheckItem, type Selection } from "../checks.ts";
import { palette } from "./palette.ts";

export const OverlayArgs = Schema.Struct({
  time: Schema.Finite,
  params: ParamsSchema,
  selected: Schema.NullOr(Schema.Finite),
  hovered: Schema.NullOr(Schema.Finite),
  pointed: Schema.NullOr(Schema.String),
  live: Schema.Array(Schema.Finite),
});
export type OverlayArgs = typeof OverlayArgs.Type;

export const overlay = (scene: Scene, checks: ReadonlyArray<CheckItem>) =>
  Mount.make(
    "Overlay",
    { args: OverlayArgs },
    (node: HTMLCanvasElement, args, changes) =>
      Effect.gen(function* () {
        const context = yield* Effect.acquireRelease(
          Effect.sync(() => {
            const found = node.getContext("2d");
            if (found === null) throw new Error("no 2d context");
            return found;
          }),
          () =>
            Effect.sync(() => {
              node.width = 0;
              node.height = 0;
            }),
        );
        const colors = palette();
        let latest = args;
        const render = Effect.sync(() => {
          const ratio = devicePixelRatio;
          const width = node.clientWidth;
          const height = node.clientHeight;
          if (width <= 0 || height <= 0) return;
          if (
            node.width !== Math.round(width * ratio) ||
            node.height !== Math.round(height * ratio)
          ) {
            node.width = Math.round(width * ratio);
            node.height = Math.round(height * ratio);
          }
          context.setTransform(ratio, 0, 0, ratio, 0, 0);
          context.clearRect(0, 0, width, height);
          const trace = {
            time: latest.time,
            params: latest.params,
          };
          const selection: Selection = {
            selected: latest.selected,
            hovered: latest.hovered,
            pointed: latest.pointed,
            live: latest.live,
          };
          context.font = `500 11px ${colors.font}`;
          for (const mark of marksOf(
            scene,
            checks,
            selection,
            trace,
            width / scene.ir.size[0],
          )) {
            const [x, y, w, h] = mark.box;
            let color: string;
            if (mark.kind === "hovered") color = colors.accent;
            else if (mark.tone === "warning") color = colors.second;
            else if (mark.tone === "pass") color = colors.success;
            else color = colors.danger;
            context.strokeStyle = color;
            context.lineWidth = mark.kind === "selected" ? 1.5 : 1;
            context.setLineDash(mark.kind === "live" ? [4, 3] : []);
            context.strokeRect(x + 0.5, y + 0.5, w, h);
            if (mark.kind === "live") continue;
            const tag = context.measureText(mark.node).width + 10;
            context.fillStyle = color;
            context.fillRect(x, y - 18, tag, 18);
            context.fillStyle = "#fff";
            context.fillText(mark.node, x + 5, y - 6);
          }
        });
        const resizes = Stream.callback<null>((queue) =>
          Effect.acquireRelease(
            Effect.sync(() => {
              const observer = new ResizeObserver(() => {
                Queue.offerUnsafe(queue, null);
              });
              observer.observe(node);
              return observer;
            }),
            (observer) => Effect.sync(() => observer.disconnect()),
          ),
        );
        yield* render;
        yield* Stream.merge(
          changes.pipe(
            Stream.tap((next) =>
              Effect.sync(() => {
                latest = next;
              }),
            ),
          ),
          resizes,
        ).pipe(Stream.runForEach(() => render));

        return Component.noop;
      }),
  );
