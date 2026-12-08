import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";
import type { Scene } from "motionir";
import { createTimeline, type TimelineMode } from "../timeline.ts";
import { Event, Params, Property } from "../trace.ts";
import { palette } from "./palette.ts";

export const TimelineArgs = Schema.Struct({
  time: Schema.Finite,
  params: Params,
  events: Schema.Array(Event),
  focused: Schema.Array(Schema.String),
  active: Schema.Boolean,
  restarts: Schema.Finite,
  reveal: Schema.Finite,
});
export type TimelineArgs = typeof TimelineArgs.Type;

export const TimelinePick = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("scrub"), time: Schema.Finite }),
  Schema.Struct({
    kind: Schema.Literal("property"),
    node: Schema.String,
    property: Property,
  }),
  Schema.Struct({ kind: Schema.Literal("clock"), clock: Schema.String }),
]);
export type TimelinePick = typeof TimelinePick.Type;

const elementsOf = (panel: HTMLElement) => {
  const ruler = panel.querySelector<HTMLCanvasElement>("canvas.ruler");
  const rows = panel.querySelector<HTMLCanvasElement>("canvas.rows");
  const scroller = panel.querySelector<HTMLElement>(".scroller");
  const spacer = panel.querySelector<HTMLElement>(".spacer");
  if (ruler === null || rows === null || scroller === null || spacer === null)
    throw new Error("missing timeline elements");
  return { ruler, rows, scroller, spacer };
};

export const timeline = (scene: Scene, mode: TimelineMode) =>
  Mount.makeStream(
    "Timeline",
    { args: TimelineArgs },
    (panel: HTMLElement, args, changes) =>
      Stream.callback<TimelinePick>((queue) =>
        Effect.gen(function* () {
          const { ruler, rows, scroller, spacer } = elementsOf(panel);
          const instance = createTimeline(
            ruler,
            rows,
            scene,
            mode,
            palette(),
            scroller.clientWidth,
            scroller.clientHeight,
          );
          spacer.style.height = `${instance.height}px`;
          let latest = {
            time: args.time,
            params: args.params,
            events: args.events,
          };
          let width = scroller.clientWidth;
          let height = scroller.clientHeight;
          let restarts = args.restarts;
          let revealed = args.reveal;
          let dragging = false;
          const repaint = () => {
            const nextWidth = scroller.clientWidth;
            const nextHeight = scroller.clientHeight;
            if (nextWidth !== width || nextHeight !== height) {
              width = nextWidth;
              height = nextHeight;
              instance.resize(width, height);
            }
            instance.scroll(scroller.scrollTop);
            instance.draw(latest);
          };
          const scrub = (event: PointerEvent) => {
            if (!dragging && event.type !== "pointerdown") return;
            if (event.buttons !== 1 && event.type !== "pointerdown") return;
            const at = instance.timeAt(event.offsetX);
            if (at !== undefined)
              Queue.offerUnsafe(queue, { kind: "scrub", time: at });
          };
          const press = (event: PointerEvent) => {
            if (event.currentTarget === rows) {
              const row = instance.rowAt(event.offsetX, event.offsetY);
              if (row !== undefined) {
                Queue.offerUnsafe(
                  queue,
                  row.kind === "property"
                    ? {
                        kind: "property",
                        node: row.node,
                        property: row.property,
                      }
                    : { kind: "clock", clock: row.clock },
                );
                return;
              }
            }
            dragging = true;
            instance.pin(true);
            (event.currentTarget as HTMLElement).setPointerCapture(
              event.pointerId,
            );
            scrub(event);
          };
          const release = () => {
            dragging = false;
            instance.pin(false);
            instance.draw(latest);
          };
          const hover = (event: PointerEvent) => {
            rows.style.cursor =
              instance.rowAt(event.offsetX, event.offsetY) === undefined
                ? "col-resize"
                : "pointer";
          };
          const leave = () => {
            rows.style.cursor = "col-resize";
          };
          const scroll = () => repaint();
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              for (const target of [ruler, rows]) {
                target.addEventListener("pointerdown", press);
                target.addEventListener("pointermove", scrub);
                target.addEventListener("pointerup", release);
                target.addEventListener("pointercancel", release);
              }
              rows.addEventListener("pointermove", hover);
              rows.addEventListener("pointerleave", leave);
              scroller.addEventListener("scroll", scroll);
              const observer = new ResizeObserver(scroll);
              observer.observe(scroller);
              return () => {
                observer.disconnect();
                scroller.removeEventListener("scroll", scroll);
                rows.removeEventListener("pointermove", hover);
                rows.removeEventListener("pointerleave", leave);
                for (const target of [ruler, rows]) {
                  target.removeEventListener("pointerdown", press);
                  target.removeEventListener("pointermove", scrub);
                  target.removeEventListener("pointerup", release);
                  target.removeEventListener("pointercancel", release);
                }
              };
            }),
            (off) => Effect.sync(off),
          );
          yield* Stream.runForEach(changes, (next) =>
            Effect.sync(() => {
              latest = {
                time: next.time,
                params: next.params,
                events: next.events,
              };
              if (next.restarts !== restarts) {
                restarts = next.restarts;
                instance.reset();
              }
              const top = instance.focus(new Set(next.focused));
              if (next.reveal !== revealed) {
                revealed = next.reveal;
                if (revealed !== 0) {
                  repaint();
                  if (top !== undefined)
                    scroller.scrollTo({
                      top: Math.max(0, top - 48),
                      behavior: "smooth",
                    });
                  return;
                }
              }
              if (next.active) repaint();
            }),
          ).pipe(Effect.forkScoped);
          if (args.active) repaint();
        }),
      ),
  );
