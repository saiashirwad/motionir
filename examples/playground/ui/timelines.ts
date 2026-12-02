import { Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Message } from "./message.ts";
import type { Context, Model } from "./state.ts";
import { traceOf } from "./stage.ts";

export const timelinePanel = (h: Html.H<Message>, model: Model, context: Context, tab: "clocks" | "properties") =>
  h.div
    .class("tab-panel", "timeline-panel")
    .attr("hidden", model.tab === tab ? undefined : "")
    .onMount(
      context[tab]({ ...traceOf(model), focused: model.focused, active: model.tab === tab, restarts: model.restarts, reveal: model.reveal }).pipe(
        Mount.map((time) => Message.Scrubbed({ time })),
      ),
    )
    .children(h.canvas.class("ruler"), h.div.class("scroller").children(h.div.class("spacer").children(h.canvas.class("rows"))));
