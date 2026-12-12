import { Effect, Queue, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";

export interface Size {
  readonly width: number;
  readonly height: number;
}

export const panelHeight = (clientY: number) =>
  Math.min(
    Math.max(160, innerHeight - clientY),
    Math.round(innerHeight * 0.65),
  );

export const observeSize = Mount.makeStream(
  "ObserveSize",
  {},
  (node: HTMLElement) =>
    Stream.callback<Size>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const observer = new ResizeObserver(([entry]) => {
            if (entry !== undefined)
              Queue.offerUnsafe(queue, {
                width: entry.contentRect.width,
                height: entry.contentRect.height,
              });
          });
          observer.observe(node);
          return observer;
        }),
        (observer) => Effect.sync(() => observer.disconnect()),
      ),
    ),
);

export const resizeHandle = Mount.makeStream(
  "ResizeHandle",
  {},
  (node: HTMLElement) =>
    Stream.callback<number | null>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const down = (event: PointerEvent) =>
            node.setPointerCapture(event.pointerId);
          const move = (event: PointerEvent) => {
            if (event.buttons === 1)
              Queue.offerUnsafe(queue, panelHeight(event.clientY));
          };
          const up = () => Queue.offerUnsafe(queue, null);
          node.addEventListener("pointerdown", down);
          node.addEventListener("pointermove", move);
          node.addEventListener("pointerup", up);
          node.addEventListener("pointercancel", up);
          return () => {
            node.removeEventListener("pointerdown", down);
            node.removeEventListener("pointermove", move);
            node.removeEventListener("pointerup", up);
            node.removeEventListener("pointercancel", up);
          };
        }),
        (off) => Effect.sync(off),
      ),
    ),
);

export const scrub = Mount.makeStream("Scrub", {}, (node: HTMLElement) =>
  Stream.callback<number>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const rail = node.firstElementChild ?? node;
        const at = (event: PointerEvent) => {
          const rect = rail.getBoundingClientRect();
          if (rect.width <= 0) return;
          Queue.offerUnsafe(
            queue,
            Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1),
          );
        };
        const down = (event: PointerEvent) => {
          node.setPointerCapture(event.pointerId);
          at(event);
        };
        const move = (event: PointerEvent) => {
          if (event.buttons === 1) at(event);
        };
        node.addEventListener("pointerdown", down);
        node.addEventListener("pointermove", move);
        return () => {
          node.removeEventListener("pointerdown", down);
          node.removeEventListener("pointermove", move);
        };
      }),
      (off) => Effect.sync(off),
    ),
  ),
);

export const revealChild = Mount.make(
  "RevealChild",
  { args: { index: Schema.NullOr(Schema.Finite) } },
  (node: HTMLElement, { index }, changes) =>
    Effect.gen(function* () {
      const reveal = (at: number | null) => {
        if (at !== null)
          node.children[at]?.scrollIntoView({ block: "nearest" });
      };
      reveal(index);
      yield* Stream.runForEach(changes, ({ index: next }) =>
        Effect.sync(() => reveal(next)),
      );

      return Component.noop;
    }),
);
