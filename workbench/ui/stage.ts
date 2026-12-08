import { Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { Trace, Vec } from "motionir";
import type { Size } from "../mounts/observe.ts";
import { Message } from "./message.ts";
import type { Context, Model } from "./state.ts";

export const fit = ([w, h]: Vec, main: Size) => {
  const ratio = Math.min(
    1,
    Math.max(120, main.width) / w,
    Math.max(120, main.height) / h,
  );
  return { width: Math.floor(w * ratio), height: Math.floor(h * ratio) };
};

export const traceOf = (model: Model): Trace => ({
  time: model.time,
  params: model.params,
  events: model.events,
});

export const stageView = (
  h: Html.H<Message>,
  model: Model,
  context: Context,
) => {
  const fitted =
    model.main === null ? null : fit(context.scene.ir.size, model.main);
  return h.main
    .class("stage-area")
    .onMount(
      context
        .observeSize()
        .pipe(Mount.map((size) => Message.ResizedMain(size))),
    )
    .children(
      h.div
        .class("viewport")
        .style(
          fitted === null
            ? {}
            : { width: `${fitted.width}px`, height: `${fitted.height}px` },
        )
        .children(
          h.canvas.class("stage").onMount(context.stage(traceOf(model))),
          h.canvas.class("overlay").onMount(
            context.overlay({
              ...traceOf(model),
              selected: model.selected,
              hovered: model.hovered,
              pointed: model.pointed,
              live: model.live,
            }),
          ),
        ),
    );
};
