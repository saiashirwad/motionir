import { Effect, Layer, Schema, Stream } from "effect";
import { Component, Mount, Subscription } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import type { Trace } from "motionir";
import { Frames } from "../frames.ts";
import { Loaded } from "../load.ts";
import {
  failed,
  liveProofs,
  stepIndex,
  subtree,
  visibleProofs,
  type ProofItem,
} from "../proofs.ts";
import { type Action, Act, act, Copy, copy, Transport } from "../transport.ts";
import { asideView } from "./aside.ts";
import { Message } from "./message.ts";
import { panelBar } from "./panel.ts";
import { proofsPanel } from "./proofs.ts";
import { sourceText } from "./source.ts";
import { stageView } from "./stage.ts";
import { contextOf, initial, Model } from "./state.ts";
import { timelinePanel } from "./timelines.ts";

type Step = Component.Step<Model, Message, never>;
type Fields = Partial<Model>;

const actionsOf = (item: ProofItem | undefined): ReadonlyArray<Action> =>
  item?.status === "fail" && item.counterexample !== undefined
    ? [{ kind: "replay", trace: item.counterexample.trace }]
    : [];

const withActions = (
  $: Step,
  fields: Fields,
  actions: ReadonlyArray<Action>,
) => {
  const next = $.evolve(fields);
  return actions.length === 0
    ? next
    : next.run(...actions.map((action) => Act.make({ action })));
};

const choose = (
  $: Step,
  proofs: ReadonlyArray<ProofItem>,
  index: number | null,
): Component.Step<Model, Message, never, Act> => {
  const item = index === null ? undefined : proofs[index];
  return withActions(
    $,
    {
      selected: index ?? null,
      expanded: false,
      focused: item?.layers ?? [],
      target: null,
    },
    actionsOf(item),
  );
};

const liveOf = (loaded: Loaded, trace: Trace) =>
  liveProofs(loaded.scene, loaded.proofs, trace);

const transitionOf = (loaded: Loaded, param: string) => {
  const found = loaded.scene.ir.params[param];
  return found?.kind === "choice" ? found.transition : 0;
};

const transportChanges = Stream.unwrap(
  Effect.map(Transport, (transport) =>
    Stream.map(transport.changes, ({ trace, playing }) =>
      Message.Moved({
        time: trace.time,
        playing,
        params: trace.params,
        events: trace.events,
      }),
    ),
  ),
);

const frame = Stream.unwrap(
  Effect.map(Effect.all([Transport, Frames]), ([transport, frames]) =>
    Stream.map(
      Stream.mapEffect(frames.stamps, () => transport.trace),
      ({ time }) => Message.Ticked({ time }),
    ),
  ),
);

export const PlaygroundNoDeps = Html.component({
  name: "Playground",
  props: Schema.Struct({ loaded: Loaded }),
  model: Model,
  message: Message,
}).make({
  init: () => initial,
  update: {
    Ticked: ($, { time }) =>
      $.evolve({
        time,
        live: liveOf($.props.loaded, {
          time,
          params: $.model.params,
          events: $.model.events,
        }),
      }),
    Moved: ($, { time, playing, params, events }) =>
      $.evolve({
        time,
        playing,
        params,
        events,
        live: liveOf($.props.loaded, { time, params, events }),
      }),
    PressedToggle: ($) =>
      $.run(
        Act.make({ action: { kind: $.model.playing ? "pause" : "resume" } }),
      ),
    PressedRestart: ($) =>
      $.run(Act.make({ action: { kind: "restart" } })).evolve({
        selected: null,
        expanded: false,
        focused: [],
        target: null,
        restarts: $.model.restarts + 1,
      }),
    Scrubbed: ($, { time }) =>
      $.run(Act.make({ action: { kind: "scrub", time } })),
    Replayed: ($, { trace }) =>
      $.run(Act.make({ action: { kind: "replay", trace } })),
    DraggedResize: ($, { height }) =>
      $.evolve({ resizing: true, panelHeight: height }),
    ReleasedResize: ($) => $.evolve({ resizing: false }),
    ResizedMain: ($, size) => $.evolve({ main: size }),
    SelectedTab: ($, { tab }) => $.evolve({ tab }),
    ToggledFilter: ($, { filter }) => {
      const item =
        $.model.selected === null
          ? undefined
          : $.props.loaded.proofs[$.model.selected];
      const keep =
        item !== undefined &&
        (filter === "all" || (filter === "failed") === failed(item));
      return $.evolve({
        filter,
        selected: keep ? $.model.selected : null,
        expanded: keep && $.model.expanded,
        focused: keep ? $.model.focused : [],
      });
    },
    Stepped: ($, { by }) => {
      const next = stepIndex(
        visibleProofs($.props.loaded.proofs, $.model.filter),
        $.model.selected,
        by === "next" ? 1 : -1,
      );
      return choose($, $.props.loaded.proofs, next < 0 ? null : next);
    },
    SelectedProof: ($, { index }) => choose($, $.props.loaded.proofs, index),
    HoveredProof: ($, { index }) => $.evolve({ hovered: index }),
    PointedNode: ($, { node }) => $.evolve({ pointed: node }),
    PickedChoice: ($, { input, value }) =>
      $.run(
        Act.make({
          action: {
            kind: "choose",
            param: input,
            value,
            transition: transitionOf($.props.loaded, input),
          },
        }),
      ).evolve({ openSelect: null, query: "" }),
    QueriedChoice: ($, { input, query }) =>
      $.model.openSelect === input ? $.evolve({ query }) : $.model,
    SetRange: ($, { input, value }) =>
      $.run(Act.make({ action: { kind: "set", param: input, value } })),
    SelectOpened: ($, { input }) => $.evolve({ openSelect: input, query: "" }),
    SelectClosed: ($) => $.evolve({ openSelect: null, query: "" }),
    FocusedValue: ($, { target }) =>
      $.evolve({
        target,
        focused: target.kind === "property" ? [target.node] : [],
      }),
    ClosedValue: ($) => $.evolve({ target: null, focused: [] }),
    PressedCopyPath: ($) => {
      const target = $.model.target;
      if (target === null) return $.model;
      const text = sourceText(
        $.props.loaded.scene.sources[
          target.kind === "property" ? target.node : target.clock
        ],
      );
      return text === null
        ? $.model
        : $.run(Copy.make({ text })).evolve({
            copied: true,
            copies: $.model.copies + 1,
          });
    },
    FocusedControl: ($, { control }) => $.evolve({ focus: control }),
    BlurredControl: ($) => $.evolve({ focus: null }),
    FocusedNode: ($, { node }) =>
      $.evolve({
        tab: "properties",
        focused: subtree($.props.loaded.scene, node),
        target: null,
        reveal: $.model.reveal + 1,
      }),
    ExpandedNodes: ($) => $.evolve({ expanded: true }),
    PressedCopy: ($) => {
      const item =
        $.model.selected === null
          ? undefined
          : $.props.loaded.proofs[$.model.selected];
      return item === undefined
        ? $.model
        : $.run(Copy.make({ text: JSON.stringify(item, null, 2) })).evolve({
            copied: true,
            copies: $.model.copies + 1,
          });
    },
    CopyExpired: ($) => $.evolve({ copied: false }),
  },
  subscriptions: ({ model }) => [
    Subscription.make("transport", transportChanges),
    model.playing && Subscription.make("frames", frame),
    model.copied &&
      Subscription.make("copied", model.copies, () =>
        Stream.fromEffect(Effect.as(Effect.sleep(1200), Message.CopyExpired())),
      ),
    HtmlSubscription.onDocument(
      "keydown",
      (event) => {
        if (event.editable || event.defaultPrevented || model.focus === "field")
          return undefined;
        if (event.key === "ArrowDown" || event.key === "j")
          return Message.Stepped({ by: "next" });
        if (event.key === "ArrowUp" || event.key === "k")
          return Message.Stepped({ by: "previous" });
        if (event.key === "Escape")
          return Message.SelectedProof({ index: null });
        if (event.key === " " && model.focus !== "button")
          return Message.PressedToggle();
        return undefined;
      },
      { preventDefault: true },
    ),
  ],
  view: (h, model) => {
    const context = contextOf(h.props.loaded);
    return h.div
      .class("app", model.resizing && "resizing")
      .style(
        model.panelHeight === null
          ? {}
          : { "--panel-height": `${model.panelHeight}px` },
      )
      .children(
        stageView(h, model, context),
        asideView(h, model, context),
        h.footer.class("footer").children(
          h.div
            .class("resize-handle")
            .attr("aria-hidden", "true")
            .onMount(
              context
                .resizeHandle()
                .pipe(
                  Mount.map((height) =>
                    height === null
                      ? Message.ReleasedResize()
                      : Message.DraggedResize({ height }),
                  ),
                ),
            ),
          panelBar(h, model, context),
          h.div
            .class("panel-body")
            .children(
              proofsPanel(
                h,
                model,
                context,
                visibleProofs(context.proofs, model.filter),
              ),
              timelinePanel(h, model, context, "clocks"),
              timelinePanel(h, model, context, "properties"),
            ),
        ),
      );
  },
});

export const Playground = PlaygroundNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(act, copy).pipe(Layer.provideMerge(Transport.layer)),
    { local: true },
  ),
);
