import { Mount, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { showCause } from "motionir/prove";
import { playheadAt, type Tick } from "../ticks.ts";
import { primitives, seconds, span, type ProofItem } from "../proofs.ts";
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
  return h.div.class("proofs-ruler").children(
    h.div.class("proof-col-label").children("Proof"),
    h.div
      .class("proof-col-track", "proofs-ruler-track")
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
          .class("track-rail", "proofs-head-rail")
          .children(
            h.div.class("proofs-head", over && "over").style({ left: pct(at) }),
          ),
      ),
    h.div.class("proof-col-rule").children("Rule"),
  );
};

const track = (h: H, item: ProofItem, duration: number) => {
  if (item.status === "pass") return h.span.class("pass-rail");
  if (item.status === "unknown")
    return h.span.class("static-msg").children(item.message);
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
            "proof-row",
            context.proofs[current]!.status === "pass"
              ? "pass"
              : context.proofs[current]!.severity,
            isSelected && "selected",
            isLive && "now",
          )
          .on(
            "click",
            Message.SelectedProof({ index: isSelected ? null : current }),
          )
          .on("pointerenter", Message.HoveredProof({ index: current }))
          .on("pointerleave", Message.HoveredProof({ index: null }))
          .children(
            h.div
              .class("proof-name")
              .children(
                h.span.class("dot"),
                h.span.class("label").children(context.proofs[current]!.label),
              ),
            h.div
              .class("proof-col-track")
              .children(
                h.div
                  .class("track-rail")
                  .children(
                    track(h, context.proofs[current]!, context.duration),
                  ),
              ),
            h.span
              .class("proof-col-rule", "badge")
              .children(context.proofs[current]!.kind),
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
  item: ProofItem,
  context: Context,
): ReadonlyArray<Content> => {
  if (item.status === "pass") {
    return [
      ...field(
        h,
        "Status",
        h.span
          .class("value", "ok")
          .children("Proved for any inputs and events"),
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
  if (item.status === "unknown") {
    const { obligation, limit, regions, undecided, causes } = item.reason;
    return [
      ...field(h, "Status", h.span.class("value").children("Unknown")),
      ...head,
      ...field(h, "Obligation", h.span.class("value").children(obligation)),
      ...field(
        h,
        "Limit",
        h.span
          .class("value")
          .children(
            `${limit} after ${regions} regions, ${undecided} undecided`,
          ),
      ),
      ...(causes.length > 0
        ? field(
            h,
            "Causes",
            ...causes.map((cause) =>
              cause.layer === undefined
                ? h.span.class("value").children(showCause(cause))
                : action(
                    h,
                    showCause(cause),
                    Message.FocusedNode({ node: cause.layer }),
                    cause.layer,
                  ),
            ),
          )
        : []),
    ];
  }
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
              events: found.trace.events,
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
  if (found.trace.events.length > 0) {
    fields.push(
      field(
        h,
        "Events",
        ...found.trace.events.map((event) =>
          action(
            h,
            `${event.param} = ${event.value} at ${seconds(event.at)}`,
            event.kind === "choose"
              ? Message.PickedChoice({ input: event.param, value: event.value })
              : Message.SetRange({ input: event.param, value: event.value }),
            null,
          ),
        ),
      ),
    );
  }
  fields.push(
    field(h, "Data", ...primitives(item.data).map((entry) => value(h, entry))),
  );
  return fields.flat();
};

const detail = (h: H, item: ProofItem, model: Model, context: Context) => {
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
          .on("click", Message.SelectedProof({ index: null }))
          .children(close(h)),
      ),
    ),
    h.dl.children(
      ...detailFields(h, item, context),
      ...(item.layers.length > 0 ? field(h, "Layers", ...nodes) : []),
    ),
  );
};

export const proofsPanel = (
  h: H,
  model: Model,
  context: Context,
  visible: ReadonlyArray<number>,
) => {
  const at = playheadAt(model.time, context.duration);
  const over = model.time > context.duration;
  const selected =
    model.selected === null ? undefined : context.proofs[model.selected];
  return h.div
    .class("tab-panel", "proofs-panel")
    .attr("hidden", model.tab === "proofs" ? undefined : "")
    .children(
      h.div
        .class("proofs-split", selected !== undefined && "has-detail")
        .children(
          h.div.class("proofs-main").children(
            h.div.class("proofs-scroller").children(
              ruler(h, model, context),
              h.div.class("proofs-stage").children(
                h.ul
                  .class("proof-list")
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
                      ? h.li.class("empty").children("No proofs")
                      : rows(h, model, context, visible),
                  ),
                h.div
                  .class("proofs-playhead-layer")
                  .attr("aria-hidden", "true")
                  .children(
                    h.span,
                    h.div
                      .class("proof-col-track")
                      .children(
                        h.div
                          .class("track-rail")
                          .children(
                            h.div
                              .class("proofs-playhead", over && "over")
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
