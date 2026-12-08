import type { Param } from "motionir";
import { at } from "motionir/query";
import { Slider } from "effect/ui/kit";
import type { Html } from "effect/ui/html";
import { Message } from "./message.ts";
import { select } from "./select.ts";
import { type Context, type Model } from "./state.ts";
import { traceOf } from "./stage.ts";

type H = Html.H<Message>;

const choice = (
  h: H,
  model: Model,
  context: Context,
  id: string,
  input: Extract<Param, { kind: "choice" }>,
) => {
  const current = String(at(context.scene, traceOf(model)).param(id));
  return h.div.class("control").children(
    h.label.class("control-label").children(id),
    select(h, {
      key: id,
      className: "select-wrap",
      label: id,
      toggleLabel: `Toggle ${id}`,
      placeholder: "Search…",
      open: model.openSelect === id,
      value: current,
      query: model.query,
      values: input.values,
      onOpen: () => Message.SelectOpened({ input: id }),
      onClose: () => Message.SelectClosed(),
      onPick: (value) => Message.PickedChoice({ input: id, value }),
      onQuery: (query) => Message.QueriedChoice({ input: id, query }),
      input: (field) =>
        field
          .on("focus", Message.FocusedControl({ control: "field" }))
          .on("blur", Message.BlurredControl()),
    }),
  );
};

const range = (
  h: H,
  model: Model,
  context: Context,
  id: string,
  input: Extract<Param, { kind: "range" }>,
) => {
  const current = Number(at(context.scene, traceOf(model)).param(id));
  return h.div.class("control").children(
    h.label.class("control-label").children(id),
    h.div.class("slider").children(
      Slider(h, {
        key: id,
        props: { value: current, min: input.min, max: input.max, step: 0.01 },
        onEmit: ({ value }) =>
          Message.SetRange({
            input: id,
            value: typeof value === "number" ? value : (value[0] ?? input.min),
          }),
        view: (slider) =>
          slider.root(h.div.class("slider-root")).children(
            slider.control(h.div.class("slider-control")).children(
              slider.track(h.div.class("slider-track")).children(
                slider.indicator(h.div.class("slider-indicator")),
                slider.thumb({
                  element: h.div.class("slider-thumb"),
                  input: h.input
                    .attr("aria-label", id)
                    .on("focus", Message.FocusedControl({ control: "field" }))
                    .on("blur", Message.BlurredControl()),
                }),
              ),
            ),
          ),
      }),
      h.output.class("slider-value").children(current.toFixed(2)),
    ),
  );
};

export const inputsView = (h: H, model: Model, context: Context) =>
  h.section
    .class("inputs")
    .attr("hidden", context.inputs.length === 0 ? "" : undefined)
    .children(
      h.h2.children("Inputs"),
      h.div
        .class("inputs-list")
        .children(
          context.inputs.map(([id, input]) =>
            input.kind === "choice"
              ? choice(h, model, context, id, input)
              : range(h, model, context, id, input),
          ),
        ),
    );
