import type { Param } from "motionir";
import { at } from "motionir/query";
import { Combobox, Slider } from "effect/ui/kit";
import type { Html } from "effect/ui/html";
import { chevron } from "./icons.ts";
import { Message } from "./message.ts";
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
  const items = input.values.map((value) => ({ value, label: value }));
  const current = String(at(context.scene, traceOf(model)).param(id));
  const open = model.openSelect === id;
  return h.div.class("control").children(
    h.label.class("control-label").children(id),
    Combobox(h, {
      key: id,
      props: {
        open,
        value: current,
        inputValue: open ? model.query : current,
        items,
        placeholder: "Search…",
        openOnInputClick: true,
        autoHighlight: true,
        topLayer: false,
      },
      onEmit: {
        RequestedOpen: () => Message.SelectOpened({ input: id }),
        RequestedClose: () => Message.SelectClosed(),
        Picked: ({ value }) =>
          typeof value === "string"
            ? Message.PickedChoice({ input: id, value })
            : undefined,
        RequestedInputValue: ({ inputValue }) =>
          Message.QueriedChoice({ input: id, query: inputValue }),
        Highlighted: () => undefined,
        Settled: () => undefined,
      },
      view: (combobox) =>
        h.div.class("select-wrap").children(
          combobox.inputGroup(h.div.class("choice-input-group")).children(
            combobox.input(
              h.input
                .class("choice-input")
                .attr("aria-label", id)
                .on("focus", Message.FocusedControl({ control: "field" }))
                .on("blur", Message.BlurredControl()),
            ),
            combobox
              .trigger(
                h.button
                  .class("choice-trigger")
                  .attr("aria-label", `Toggle ${id}`),
              )
              .children(
                combobox.icon(h.span.class("chevron").children(chevron(h))),
              ),
          ),
          combobox.positioner(h.div.class("choice-positioner")).children(
            combobox.popup(h.div.class("choice-popup")).children(
              combobox
                .empty(h.div.class("choice-empty"))
                .children("No matches"),
              combobox.list(h.div.class("choice-list")).children(
                combobox.items.map((item) =>
                  combobox
                    .item({
                      element: h.div.class("choice-item"),
                      value: item.value,
                    })
                    .children(
                      item.label,
                      combobox
                        .itemIndicator({
                          element: h.span.class("choice-check"),
                          value: item.value,
                        })
                        ?.children("✓"),
                    ),
                ),
              ),
            ),
          ),
        ),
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
          slider.root(h.div.class("slider-control")).children(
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
