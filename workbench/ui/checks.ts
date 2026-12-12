import { Mount, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { playheadAt, type Tick } from "../ticks.ts";
import { primitives, span, type CheckItem } from "../checks.ts";
import { revealChild } from "../mounts/observe.ts";
import { close } from "./icons.ts";
import { Message } from "./message.ts";
import type { Context, Model } from "./state.ts";

type H = Html.H<Message>;
type Content = View.Content<Message>;

const focusButton = (h: H) =>
  h.button
    .on("focus", Message.FocusedControl({ control: "button" }))
    .on("blur", Message.BlurredControl());

const pct = (at: number) => `${(at * 100).toFixed(4)}%`;

const tick = (h: H, { at, label, align }: Tick) => [
  h.span.class("tick-mark").style({ left: pct(at) }),
  label === null
    ? null
    : h.span
        .class("tick-label", align)
        .style({ left: pct(at) })
        .children(label),
];

const ruler = (h: H, model: Model, context: Context) => {
  const at = playheadAt(model.time, context.duration);
  const over = model.time > context.duration;
  return h.div.class("checks-ruler").children(
    h.div.class("check-col-label").children("Check"),
    h.div
      .class("check-col-track", "checks-ruler-track")
      .onMount(
        context
          .scrub()
          .pipe(
            Mount.map((fraction) =>
              Message.Scrubbed({ time: fraction * context.duration }),
            ),
          ),
      )
      .children(
        h.div
          .class("track-rail", "ticks")
          .children(context.ticks.flatMap((each) => tick(h, each))),
        h.div
          .class("track-rail", "checks-head-rail")
          .children(
            h.div.class("checks-head", over && "over").style({ left: pct(at) }),
          ),
      ),
    h.div.class("check-col-rule").children("Rule"),
  );
};

const track = (h: H, item: CheckItem, duration: number) => {
  if (item.status === "pass") return h.span.class("pass-rail");
  return item.counterexample.during.map((interval) => {
    const left = duration <= 0 ? 0 : Math.max(0, interval.from) / duration;
    const right =
      duration <= 0 ? 0 : Math.min(duration, interval.to) / duration;
    return h.span
      .class("band")
      .style({ left: pct(left), width: pct(Math.max(0, right - left)) });
  });
};

const rows = (
  h: H,
  model: Model,
  context: Context,
  visible: ReadonlyArray<number>,
) =>
  visible.map((index) =>
    h.lazy(
      (h, current: number, isSelected: boolean, isLive: boolean) =>
        h.li
          .class(
            "check-row",
            context.checks[current]!.status === "pass"
              ? "pass"
              : context.checks[current]!.severity,
            isSelected && "selected",
            isLive && "now",
          )
          .on(
            "click",
            Message.SelectedCheck({ index: isSelected ? null : current }),
          )
          .on("pointerenter", Message.HoveredCheck({ index: current }))
          .on("pointerleave", Message.HoveredCheck({ index: null }))
          .children(
            h.div
              .class("check-name")
              .children(
                h.span.class("dot"),
                h.span.class("label").children(context.checks[current]!.label),
              ),
            h.div
              .class("check-col-track")
              .children(
                h.div
                  .class("track-rail")
                  .children(
                    track(h, context.checks[current]!, context.duration),
                  ),
              ),
            h.span
              .class("check-col-rule", "badge")
              .children(context.checks[current]!.kind),
          ),
      index,
      model.selected === index,
      model.live.includes(index),
    ),
  );

const value = (h: H, entry: readonly [string, number | string]) =>
  h.span
    .class("value")
    .children(
      `${entry[0]} ${typeof entry[1] === "number" ? Number(entry[1].toFixed(3)) : entry[1]}`,
    );

const field = (
  h: H,
  name: string,
  ...values: ReadonlyArray<Content>
): readonly [Content, Content] => [
  h.dt.children(name),
  h.dd.children(...values),
];

const action = (h: H, label: string, message: Message, node: string | null) =>
  focusButton(h)
    .class("value")
    .on("click", message)
    .on("pointerenter", Message.PointedNode({ node }))
    .on("pointerleave", Message.PointedNode({ node: null }))
    .children(label);

const inputAction = (
  h: H,
  context: Context,
  id: string,
  value: string | number,
) => {
  const shown = typeof value === "number" ? Number(value.toFixed(3)) : value;
  const found = context.scene.ir.params[id];
  return action(
    h,
    `${id} = ${shown}`,
    found?.kind === "range"
      ? Message.SetRange({ input: id, value: Number(value) })
      : Message.PickedChoice({ input: id, value: String(value) }),
    null,
  );
};

const detailFields = (
  h: H,
  item: CheckItem,
  context: Context,
): ReadonlyArray<Content> => {
  if (item.status === "pass") {
    return [
      ...field(
        h,
        "Status",
        h.span
          .class("value", "ok")
          .children("No violation found in sampled states"),
      ),
      ...field(h, "Kind", h.span.class("value").children(item.kind)),
      ...field(h, "Severity", h.span.class("value").children(item.severity)),
    ];
  }
  const head = [
    ...field(h, "Message", h.span.class("value").children(item.message)),
    ...field(h, "Kind", h.span.class("value").children(item.kind)),
    ...field(h, "Severity", h.span.class("value").children(item.severity)),
  ];
  const found = item.counterexample;
  const settled = Object.entries(found.trace.params);
  const fields: ReadonlyArray<Content>[] = [
    head,
    field(
      h,
      "Fails",
      ...found.during.map((interval) =>
        action(
          h,
          span(interval),
          Message.Replayed({
            trace: {
              time: interval.from + (interval.to - interval.from) / 2,
              params: found.trace.params,
            },
          }),
          null,
        ),
      ),
    ),
  ];
  if (settled.length > 0)
    fields.push(
      field(
        h,
        "Params",
        ...settled.map(([id, value]) => inputAction(h, context, id, value)),
      ),
    );
  fields.push(
    field(h, "Data", ...primitives(item.data).map((entry) => value(h, entry))),
  );
  return fields.flat();
};

const detail = (h: H, item: CheckItem, model: Model, context: Context) => {
  const limit = 8;
  const shown = model.expanded ? item.layers : item.layers.slice(0, limit);
  const nodes = shown.map((node) =>
    action(h, node, Message.FocusedNode({ node }), node),
  );
  if (!model.expanded && item.layers.length > limit)
    nodes.push(
      focusButton(h)
        .class("value", "more")
        .on("click", Message.ExpandedNodes())
        .children(`+${item.layers.length - limit} more`),
    );
  const buttons: ReadonlyArray<Content> =
    item.status === "fail"
      ? [
          focusButton(h)
            .class("primary")
            .on("click", Message.Replayed({ trace: item.counterexample.trace }))
            .children("Replay"),
        ]
      : [];
  return h.section.class("detail").children(
    h.div.class("detail-head").children(
      h.h3.children(item.label),
      h.div.class("actions").children(
        ...buttons,
        focusButton(h)
          .on("click", Message.PressedCopy())
          .children(model.copied ? "Copied" : "Copy"),
        focusButton(h)
          .class("icon")
          .attr("aria-label", "Close detail")
          .on("click", Message.SelectedCheck({ index: null }))
          .children(close(h)),
      ),
    ),
    h.dl.children(
      ...detailFields(h, item, context),
      ...(item.layers.length > 0 ? field(h, "Layers", ...nodes) : []),
    ),
  );
};

export const checksPanel = (
  h: H,
  model: Model,
  context: Context,
  visible: ReadonlyArray<number>,
) => {
  const at = playheadAt(model.time, context.duration);
  const over = model.time > context.duration;
  const selected =
    model.selected === null ? undefined : context.checks[model.selected];
  return h.div
    .class("tab-panel", "checks-panel")
    .attr("hidden", model.tab === "checks" ? undefined : "")
    .children(
      h.div
        .class("checks-split", selected !== undefined && "has-detail")
        .children(
          h.div.class("checks-main").children(
            h.div.class("checks-scroller").children(
              ruler(h, model, context),
              h.div.class("checks-stage").children(
                h.ul
                  .class("check-list")
                  .onMount(
                    revealChild({
                      index:
                        model.selected === null
                          ? null
                          : visible.indexOf(model.selected),
                    }),
                  )
                  .children(
                    visible.length === 0
                      ? h.li.class("empty").children("No checks")
                      : rows(h, model, context, visible),
                  ),
                h.div
                  .class("checks-playhead-layer")
                  .attr("aria-hidden", "true")
                  .children(
                    h.span,
                    h.div
                      .class("check-col-track")
                      .children(
                        h.div
                          .class("track-rail")
                          .children(
                            h.div
                              .class("checks-playhead", over && "over")
                              .style({ left: pct(at) }),
                          ),
                      ),
                    h.span,
                  ),
              ),
            ),
          ),
          selected === undefined ? null : detail(h, selected, model, context),
        ),
    );
};
