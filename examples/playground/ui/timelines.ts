import { Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import { clockTime, valueAt } from "../../../src/evaluate.ts";
import type { Animatable, Color, Property } from "../../../src/model.ts";
import { close } from "./icons.ts";
import { Message } from "./message.ts";
import { sourceLabel } from "./source.ts";
import type { Context, Model } from "./state.ts";
import { traceOf } from "./stage.ts";

const format = (value: Animatable[Property]) =>
  typeof value === "number" ? value.toFixed(2)
  : (value as Color).length === 4 ? `#${(value as Color).slice(0, 3).map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0")).join("")}`
  : `${value[0]!.toFixed(1)}, ${value[1]!.toFixed(1)}`;

const valueCard = (h: Html.H<Message>, model: Model, context: Context) => {
  const target = model.target;
  if (target === null) return null;
  const trace = traceOf(model);
  const label = target.kind === "property" ? `${target.node}.${target.property}` : target.clock;
  const shown =
    target.kind === "property" ? format(valueAt(context.scene, target.node, target.property, trace)) : `${clockTime(context.scene, target.clock, trace).toFixed(2)}s`;
  const location = context.sources[target.kind === "property" ? target.node : target.clock];
  return h.div.class("value-card").children(
    h.div.class("value-card-head").children(
      h.code.class("value-card-name").children(label),
      h.span.class("value-card-now").children(shown),
      h.button
        .class("icon small")
        .attr("aria-label", "Close value")
        .on("focus", Message.FocusedControl({ control: "button" }))
        .on("blur", Message.BlurredControl())
        .on("click", Message.ClosedValue())
        .children(close(h)),
    ),
    h.dl.class("value-card-fields").children(
      h.dt.children("At"),
      h.dd.children(`${model.time.toFixed(2)}s`),
      h.dt.children("Source"),
      h.dd.children(h.code.class("value-card-source").children(sourceLabel(location))),
    ),
    h.button
      .class("value-card-copy")
      .on("focus", Message.FocusedControl({ control: "button" }))
      .on("blur", Message.BlurredControl())
      .on("click", Message.PressedCopyPath())
      .children(model.copied ? "Copied" : "Copy path"),
  );
};

export const timelinePanel = (h: Html.H<Message>, model: Model, context: Context, tab: "clocks" | "properties") =>
  h.div
    .class("tab-panel", "timeline-panel")
    .attr("hidden", model.tab === tab ? undefined : "")
    .onMount(
      context[tab]({ ...traceOf(model), focused: model.focused, active: model.tab === tab, restarts: model.restarts, reveal: model.reveal }).pipe(
        Mount.map((pick) =>
          pick.kind === "scrub"
            ? Message.Scrubbed({ time: pick.time })
            : Message.FocusedValue({
                target: pick.kind === "property" ? { kind: "property", node: pick.node, property: pick.property } : { kind: "clock", clock: pick.clock },
              }),
        ),
      ),
    )
    .children(
      h.canvas.class("ruler"),
      h.div.class("scroller").children(h.div.class("spacer").children(h.canvas.class("rows").attr("title", "Click a value to inspect its source"))),
      model.tab === tab && model.target?.kind === (tab === "properties" ? "property" : "clock") ? valueCard(h, model, context) : null,
    );
