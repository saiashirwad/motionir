import { Schema } from "effect";
import { makeToggleGroup, Button, makeTabs, Toolbar } from "effect/ui/kit";
import type { Html } from "effect/ui/html";
import { CheckFilter, Tab, seconds, visibleChecks } from "../checks.ts";
import { down, pause, play, restart, up } from "./icons.ts";
import { Message } from "./message.ts";
import type { Context, Model } from "./state.ts";

type H = Html.H<Message>;

const Tabs = makeTabs({ value: Tab });
const Filters = makeToggleGroup({ value: CheckFilter });

const tabItems: ReadonlyArray<{ readonly value: Tab; readonly label: string }> =
  [
    { value: "checks", label: "Checks" },
    { value: "clocks", label: "Clocks" },
    { value: "properties", label: "Properties" },
  ];

const filterItems: ReadonlyArray<{
  readonly value: CheckFilter;
  readonly label: string;
}> = [
  { value: "all", label: "All" },
  { value: "failed", label: "Failed" },
  { value: "passed", label: "Passed" },
];

const button = (h: H, label: string, message: Message) =>
  h.button
    .class("icon")
    .attr("aria-label", label)
    .on("focus", Message.FocusedControl({ control: "button" }))
    .on("blur", Message.BlurredControl())
    .on("click", message);

const iconButton = (h: H, label: string, message: Message) =>
  Button(h, { onPress: message })
    .class("icon small")
    .attr("aria-label", label)
    .on("focus", Message.FocusedControl({ control: "button" }))
    .on("blur", Message.BlurredControl());

export const panelBar = (h: H, model: Model, context: Context) => {
  const counts = context.counts;
  const visible = visibleChecks(context.checks, model.filter);
  const tabCounts: ReadonlyArray<readonly [Tab, number]> = [
    ["checks", context.checks.length],
    ["clocks", counts.clocks],
    ["properties", counts.properties],
  ];
  const failed = context.checks.filter((item) => item.status === "fail").length;
  const filterCounts: ReadonlyArray<readonly [CheckFilter, number]> = [
    ["all", context.checks.length],
    ["failed", failed],
    ["passed", context.checks.length - failed],
  ];
  let position: string;
  if (visible.length === 0) position = "";
  else if (model.selected === null || !visible.includes(model.selected))
    position = `– / ${visible.length}`;
  else position = `${visible.indexOf(model.selected) + 1} / ${visible.length}`;
  return h.div.class("panel-bar").children(
    Tabs(h, {
      props: {
        value: model.tab,
        tabs: tabItems.map(({ value }) => ({ value })),
      },
      onEmit: { Selected: ({ value }) => Message.SelectedTab({ tab: value }) },
      view: (parts) =>
        parts.root(h.div.class("tabs")).children(
          parts.list(h.div.class("tablist")).children(
            tabItems.map(({ value, label }) =>
              parts
                .tab({
                  element: h.button
                    .class("tab")
                    .on("focus", Message.FocusedControl({ control: "button" }))
                    .on("blur", Message.BlurredControl()),
                  value,
                })
                .children(
                  label,
                  h.span
                    .class("count")
                    .children(
                      String(
                        tabCounts.find(([tab]) => tab === value)?.[1] ?? 0,
                      ),
                    ),
                ),
            ),
          ),
        ),
    }),
    h.div.class("panel-right").children(
      h.div
        .class("checks-controls")
        .attr("hidden", model.tab === "checks" ? undefined : "")
        .children(
          Filters(h, {
            props: {
              value: [model.filter],
              items: filterItems.map(({ value }) => ({ value })),
            },
            onEmit: ({ value }) => {
              const picked = value[0];
              return Schema.is(CheckFilter)(picked)
                ? Message.ToggledFilter({ filter: picked })
                : undefined;
            },
            view: (group) =>
              group
                .root(
                  h.div
                    .class("filter-pills")
                    .attr("aria-label", "Check filter"),
                )
                .children(
                  filterItems.map(({ value, label }) =>
                    group
                      .item({
                        element: h.button
                          .class("pill")
                          .on(
                            "focus",
                            Message.FocusedControl({ control: "button" }),
                          )
                          .on("blur", Message.BlurredControl()),
                        value,
                      })
                      .children(
                        label,
                        h.span
                          .class("count")
                          .children(
                            String(
                              filterCounts.find(
                                ([filter]) => filter === value,
                              )?.[1] ?? 0,
                            ),
                          ),
                      ),
                  ),
                ),
          }),
          h.div.class("stepper").children(
            h.span.class("position").children(position),
            Toolbar(h, {
              props: { items: [{ value: "previous" }, { value: "next" }] },
              view: (toolbar) =>
                toolbar.root(h.div.class("stepper-buttons")).children(
                  toolbar
                    .button({
                      element: iconButton(
                        h,
                        "Previous check",
                        Message.Stepped({ by: "previous" }),
                      ),
                      value: "previous",
                    })
                    .children(up(h)),
                  toolbar
                    .button({
                      element: iconButton(
                        h,
                        "Next check",
                        Message.Stepped({ by: "next" }),
                      ),
                      value: "next",
                    })
                    .children(down(h)),
                ),
            }),
          ),
        ),
      h.div
        .class("transport")
        .children(
          h.span.class("time").children(seconds(model.time)),
          button(
            h,
            model.playing ? "Pause" : "Play",
            Message.PressedToggle(),
          ).children(model.playing ? pause(h) : play(h)),
          button(h, "Restart", Message.PressedRestart()).children(restart(h)),
        ),
    ),
  );
};
