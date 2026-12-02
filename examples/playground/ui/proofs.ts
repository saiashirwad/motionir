import { Mount, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { Checked } from "../../../src/validate.ts";
import type { Id } from "../../../src/model.ts";
import { playheadAt, type Tick } from "../ticks.ts";
import { describe, primitives, span, type ProofItem } from "../proofs.ts";
import { revealChild } from "../mounts/observe.ts";
import { close } from "./icons.ts";
import { Message } from "./message.ts";
import type { Context, Model } from "./state.ts";

type H = Html.H<Message>;
type Content = View.Content<Message>;

const focusButton = (h: H) => h.button.on("focus", Message.FocusedControl({ control: "button" })).on("blur", Message.BlurredControl());

const pct = (at: number) => `${(at * 100).toFixed(4)}%`;

const tick = (h: H, { at, label, align }: Tick) => [
  h.span.class("tick-mark").style({ left: pct(at) }),
  label === null ? null : h.span.class("tick-label", align).style({ left: pct(at) }).children(label),
];

const ruler = (h: H, model: Model, context: Context) => {
  const at = playheadAt(model.time, context.duration);
  const over = model.time > context.duration;
  return h.div.class("proofs-ruler").children(
    h.div.class("proof-col-label").children("Proof"),
    h.div
      .class("proof-col-track", "proofs-ruler-track")
      .onMount(context.scrub().pipe(Mount.map((fraction) => Message.Scrubbed({ time: fraction * context.duration }))))
      .children(
        h.div.class("track-rail", "ticks").children(context.ticks.flatMap((each) => tick(h, each))),
        h.div.class("track-rail", "proofs-head-rail").children(h.div.class("proofs-head", over && "over").style({ left: pct(at) })),
      ),
    h.div.class("proof-col-rule").children("Rule"),
  );
};

const track = (h: H, item: ProofItem, duration: number) => {
  if (item.kind === "counterexample") {
    return item.evidence.during.map((interval) => {
      const left = duration <= 0 ? 0 : (Math.max(0, interval.from) / duration) * 100;
      const right = duration <= 0 ? 0 : (Math.min(duration, interval.to) / duration) * 100;
      return h.span.class("band").style({ left: `${left.toFixed(4)}%`, width: `${Math.max(0, right - left).toFixed(4)}%` });
    });
  }
  return item.kind === "pass" ? h.span.class("pass-rail") : h.span.class("static-msg").children(item.message);
};

const rows = (h: H, model: Model, context: Context, visible: ReadonlyArray<number>) => {
  const selected = model.selected === null ? -1 : visible.indexOf(model.selected);
  return visible.map((index) =>
    h.lazy(
      (h, current: number, isSelected: boolean, isLive: boolean) =>
        h.li
          .class("proof-row", context.proofs[current]!.kind === "pass" ? "pass" : context.proofs[current]!.severity, isSelected && "selected", isLive && "now")
          .on("click", Message.SelectedProof({ index: isSelected ? null : current }))
          .on("pointerenter", Message.HoveredProof({ index: current }))
          .on("pointerleave", Message.HoveredProof({ index: null }))
          .children(
            h.div.class("proof-name").children(h.span.class("dot"), h.span.class("label").children(context.proofs[current]!.label)),
            h.div.class("proof-col-track").children(h.div.class("track-rail").children(track(h, context.proofs[current]!, context.duration))),
            h.span.class("proof-col-rule", "badge").children(context.proofs[current]!.rule),
          ),
      index,
      selected === index ? true : false,
      model.live.includes(index),
    ),
  );
};

const value = (h: H, entry: readonly [string, number | string]) => h.span.class("value").children(`${entry[0]} ${typeof entry[1] === "number" ? Number(entry[1].toFixed(3)) : entry[1]}`);

const field = (h: H, name: string, ...values: ReadonlyArray<Content>): readonly [Content, Content] => [h.dt.children(name), h.dd.children(...values)];

const action = (h: H, label: string, message: Message, node: Id | null) =>
  focusButton(h)
    .class("value")
    .on("click", message)
    .on("pointerenter", Message.PointedNode({ node }))
    .on("pointerleave", Message.PointedNode({ node: null }))
    .children(label);

const detailFields = (h: H, item: ProofItem): ReadonlyArray<Content> => {
  if (item.kind === "counterexample") {
    const fields: ReadonlyArray<Content>[] = [
      field(
        h,
        "Fails",
        ...item.evidence.during.map((interval) =>
          action(h, span(interval), Message.Replayed({ trace: { time: interval.from + (interval.to - interval.from) / 2, events: item.evidence.trace.events } }), null),
        ),
      ),
    ];
    if (item.evidence.trace.events.length > 0) {
      fields.push(
        field(
          h,
          "When",
          ...item.evidence.trace.events.map((event) =>
            action(h, `${event.input} = ${event.value}`, event.kind === "choose" ? Message.PickedChoice({ input: event.input, value: event.value }) : Message.SetRange({ input: event.input, value: event.value }), null),
          ),
        ),
      );
    }
    const data: ReadonlyArray<Content> = primitives(item.data).map((entry) => value(h, entry));
    fields.push(field(h, "Data", ...data));
    return fields.flat();
  }
  if (item.kind === "static") {
    const states = item.related.filter((subject) => subject.kind === "choice");
    return [
      ...field(h, "Message", h.span.class("value").children(item.message)),
      ...field(h, "Rule", h.span.class("value").children(item.rule)),
      ...field(h, "Options", ...primitives(item.options).map((entry) => value(h, entry))),
      ...field(h, "When", ...states.map((subject) => action(h, describe(subject), Message.PickedChoice({ input: subject.input, value: subject.value }), null))),
      ...field(h, "Data", ...primitives(item.data).map((entry) => value(h, entry))),
    ];
  }
  return [
    ...field(h, "Status", h.span.class("value", "ok").children("Holds across all scenarios")),
    ...field(h, "Rule", h.span.class("value").children(item.rule)),
    ...field(h, "Options", ...primitives(item.options).map((entry) => value(h, entry))),
  ];
};

const detail = (h: H, item: ProofItem, model: Model) => {
  const limit = 8;
  const shown = model.expanded ? item.nodes : item.nodes.slice(0, limit);
  const nodes = shown.map((node) => action(h, node, Message.FocusedNode({ node }), node));
  if (!model.expanded && item.nodes.length > limit) nodes.push(focusButton(h).class("value", "more").on("click", Message.ExpandedNodes()).children(`+${item.nodes.length - limit} more`));
  const buttons: ReadonlyArray<Content> =
    item.kind === "counterexample"
      ? [focusButton(h).class("primary").on("click", Message.Replayed({ trace: item.evidence.trace })).children("Replay")]
      : [];
  return h.section.class("detail").children(
    h.div.class("detail-head").children(
      h.h3.children(item.label),
      h.div.class("actions").children(
        ...buttons,
        focusButton(h).on("click", Message.PressedCopy()).children(model.copied ? "Copied" : "Copy"),
        focusButton(h)
          .class("icon")
          .attr("aria-label", "Close detail")
          .on("click", Message.SelectedProof({ index: null }))
          .children(close(h)),
      ),
    ),
    h.dl.children(...detailFields(h, item), ...(item.nodes.length > 0 ? field(h, "Nodes", ...nodes) : [])),
  );
};

export const proofsPanel = (h: H, model: Model, context: Context, visible: ReadonlyArray<number>) => {
  const at = playheadAt(model.time, context.duration);
  const over = model.time > context.duration;
  const selected = model.selected === null ? undefined : context.proofs[model.selected];
  return h.div.class("tab-panel", "proofs-panel").attr("hidden", model.tab === "proofs" ? undefined : "").children(
    h.div.class("proofs-split", selected !== undefined && "has-detail").children(
      h.div.class("proofs-main").children(
        h.div.class("proofs-scroller").children(
          ruler(h, model, context),
          h.div.class("proofs-stage").children(
            h.ul
              .class("proof-list")
              .onMount(revealChild({ index: model.selected === null ? null : visible.indexOf(model.selected) }))
              .children(visible.length === 0 ? h.li.class("empty").children("No proofs") : rows(h, model, context, visible)),
            h.div.class("proofs-playhead-layer").attr("aria-hidden", "true").children(
              h.span,
              h.div.class("proof-col-track").children(h.div.class("track-rail").children(h.div.class("proofs-playhead", over && "over").style({ left: pct(at) }))),
              h.span,
            ),
          ),
        ),
      ),
      selected === undefined ? null : detail(h, selected, model),
    ),
  );
};

export const invalidPanel = <Msg>(h: Html.H<Msg>, diagnostics: ReadonlyArray<{ readonly rule: string; readonly message: string }>) =>
  h.div.class("tab-panel").children(
    h.div.class("proofs-scroller").children(
      h.ul.class("proof-list").children(
        diagnostics.map((diagnostic) =>
          h.li.class("proof-row", "error").children(
            h.div.class("proof-name").children(h.span.class("dot"), h.span.class("label").children(`${diagnostic.rule}: ${diagnostic.message}`)),
          ),
        ),
      ),
    ),
  );
