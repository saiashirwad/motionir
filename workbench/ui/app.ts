import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Examples, ListExamples } from "../examples.ts";
import { WorkbenchRoute } from "../routes.ts";
import { ExamplePage } from "./example.ts";
import { select } from "./select.ts";

const Navigation = Router.navigable(WorkbenchRoute);

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: WorkbenchRoute },
  OpenedPicker: {},
  ClosedPicker: {},
  QueriedPicker: { query: Schema.String },
  PickedExample: { name: Schema.String },
});
export type AppMessage = typeof AppMessage.Type;

const fallback = "request-flow";

const currentOf = (route: typeof WorkbenchRoute.Type) =>
  route._tag === "Example" ? route.params.name : "";

export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({ route: WorkbenchRoute }),
  model: Schema.Struct({
    route: WorkbenchRoute,
    open: Schema.Boolean,
    query: Schema.String,
  }),
  message: AppMessage,
  queries: { examples: { query: ListExamples, args: () => ({}) } },
}).make({
  init: ($) => ({ route: $.props.route, open: false, query: "" }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    OpenedPicker: ($) => $.evolve({ open: true, query: "" }),
    ClosedPicker: ($) => $.evolve({ open: false, query: "" }),
    QueriedPicker: ($, { query }) =>
      $.model.open ? $.evolve({ query }) : $.model,
    PickedExample: ($, { name }) => {
      const closed = $.evolve({ open: false, query: "" });
      return name === currentOf($.model.route)
        ? closed
        : closed.run(
            Navigation.Example.push({ params: { name } }).pipe(Command.asNoop),
          );
    },
  },
  subscriptions: ({ model }) => [
    Router.subscription(WorkbenchRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route }),
    ),
  ],
  head: () => [Head.titleTemplate((title) => `${title} · motionir`)],
  view: (h, model) => {
    const current = currentOf(model.route);
    const names = AsyncResult.isSuccess(h.queries.examples)
      ? h.queries.examples.value
      : [];
    return h.div.class("shell").children(
      h.header.class("topbar").children(
        h.a
          .class("brand")
          .attr(
            "href",
            WorkbenchRoute.Example.href({ params: { name: fallback } }),
          )
          .children("motionir"),
        select(h, {
          key: "examples",
          className: "select-wrap picker",
          label: "Example",
          toggleLabel: "Toggle examples",
          placeholder: "Search examples…",
          open: model.open,
          value: current,
          query: model.query,
          values: names,
          onOpen: () => AppMessage.OpenedPicker(),
          onClose: () => AppMessage.ClosedPicker(),
          onPick: (name) => AppMessage.PickedExample({ name }),
          onQuery: (query) => AppMessage.QueriedPicker({ query }),
        }),
      ),
      h.div.class("page").children(
        WorkbenchRoute.match(model.route, {
          Example: (route) =>
            ExamplePage(h, {
              key: WorkbenchRoute.printPath(route),
              props: { name: route.params.name },
            }),
          NotFound: () =>
            h.p
              .class("notice")
              .children(
                "Page not found. ",
                h.a
                  .attr(
                    "href",
                    WorkbenchRoute.Example.href({ params: { name: fallback } }),
                  )
                  .children(`Open ${fallback}`),
              ),
        }),
      ),
    );
  },
});

export const App = AppNoDeps.pipe(
  Component.provide(ListExamples.layer.pipe(Layer.provide(Examples.layerHttp))),
);
