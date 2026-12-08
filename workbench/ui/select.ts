import { Combobox } from "effect/ui/kit";
import type { Html } from "effect/ui/html";
import { chevron } from "./icons.ts";

type Input<Msg> = Html.H<Msg>["input"];

export interface SelectOptions<Msg> {
  readonly key: string;
  readonly className: string;
  readonly label: string;
  readonly toggleLabel: string;
  readonly placeholder: string;
  readonly open: boolean;
  readonly value: string;
  readonly query: string;
  readonly values: ReadonlyArray<string>;
  readonly onOpen: () => Msg;
  readonly onClose: () => Msg;
  readonly onPick: (value: string) => Msg;
  readonly onQuery: (query: string) => Msg;
  readonly input?: (input: Input<Msg>) => Input<Msg>;
}

export const select = <Msg>(h: Html.H<Msg>, options: SelectOptions<Msg>) =>
  Combobox(h, {
    key: options.key,
    props: {
      open: options.open,
      value: options.value,
      inputValue: options.open ? options.query : options.value,
      items: options.values.map((value) => ({ value, label: value })),
      placeholder: options.placeholder,
      openOnInputClick: true,
      autoHighlight: true,
      topLayer: false,
    },
    onEmit: {
      RequestedOpen: options.onOpen,
      RequestedClose: options.onClose,
      Picked: ({ value }) =>
        typeof value === "string" ? options.onPick(value) : undefined,
      RequestedInputValue: ({ inputValue }) => options.onQuery(inputValue),
      Highlighted: () => undefined,
      Settled: () => undefined,
    },
    view: (combobox) =>
      h.div.class(options.className).children(
        combobox
          .inputGroup(h.div.class("choice-input-group"))
          .children(
            combobox.input(
              (options.input ?? ((input) => input))(
                h.input.class("choice-input").attr("aria-label", options.label),
              ),
            ),
            combobox
              .trigger(
                h.button
                  .class("choice-trigger")
                  .attr("aria-label", options.toggleLabel),
              )
              .children(
                combobox.icon(h.span.class("chevron").children(chevron(h))),
              ),
          ),
        combobox.positioner(h.div.class("choice-positioner")).children(
          combobox.popup(h.div.class("choice-popup")).children(
            combobox.empty(h.div.class("choice-empty")).children("No matches"),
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
  });
