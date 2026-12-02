import type { Input, InputId } from "../../../src/model.ts";
import { inputValue } from "../../../src/evaluate.ts";
import { Select, Slider } from "effect/ui/kit";
import type { Html } from "effect/ui/html";
import { chevron } from "./icons.ts";
import { Message } from "./message.ts";
import { type Context, type Model } from "./state.ts";
import { traceOf } from "./stage.ts";

type H = Html.H<Message>;

const choice = (h: H, model: Model, context: Context, id: InputId, input: Extract<Input, { kind: "choice" }>) => {
  const items = Object.keys(input.values).map((value) => ({ value, label: value }));
  return h.div.class("control").children(
    h.label.class("control-label").children(id),
    Select(h, {
      key: id,
      props: { open: model.openSelect === id, value: String(inputValue(context.scene, id, traceOf(model))), items },
      onEmit: {
        RequestedOpen: () => Message.SelectOpened({ input: id }),
        RequestedClose: () => Message.SelectClosed(),
        Picked: ({ value }) => (typeof value === "string" ? Message.PickedChoice({ input: id, value }) : undefined),
        Settled: () => undefined,
      },
      view: (select) =>
        h.div.class("select-wrap").children(
          select.trigger(h.button.class("choice").attr("aria-label", id).on("focus", Message.FocusedControl({ control: "field" })).on("blur", Message.BlurredControl())).children(
            select.value(h.span.class("choice-value")),
            select.icon(h.span.class("chevron").children(chevron(h))),
          ),
          select.positioner(h.div.class("choice-positioner")).children(
            select.popup(h.div.class("choice-popup")).children(
              select.list(h.div.class("choice-list")).children(
                items.map((item) => select.item({ element: h.div.class("choice-item"), value: item.value }).children(item.label)),
              ),
            ),
          ),
        ),
    }),
  );
};

const range = (h: H, model: Model, context: Context, id: InputId, input: Extract<Input, { kind: "range" }>) => {
  const current = Number(inputValue(context.scene, id, traceOf(model)));
  return h.div.class("control").children(
    h.label.class("control-label").children(id),
    h.div.class("slider").children(
      Slider(h, {
        key: id,
        props: { value: current, min: input.min, max: input.max, step: 0.01 },
        onEmit: ({ value }) => Message.SetRange({ input: id, value: typeof value === "number" ? value : (value[0] ?? input.min) }),
        view: (slider) =>
          slider.root(h.div.class("slider-control")).children(
            slider.track(h.div.class("slider-track")).children(
              slider.indicator(h.div.class("slider-indicator")),
              slider.thumb({ element: h.div.class("slider-thumb"), input: h.input.attr("aria-label", id).on("focus", Message.FocusedControl({ control: "field" })).on("blur", Message.BlurredControl()) }),
            ),
          ),
      }),
      h.output.class("slider-value").children(current.toFixed(2)),
    ),
  );
};

export const inputsView = (h: H, model: Model, context: Context) =>
  h.section.class("inputs").attr("hidden", context.inputs.length === 0 ? "" : undefined).children(
    h.h2.children("Inputs"),
    h.div.class("inputs-list").children(
      context.inputs.map(([id, input]) => (input.kind === "choice" ? choice(h, model, context, id, input) : range(h, model, context, id, input))),
    ),
  );
