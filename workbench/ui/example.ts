import { Layer, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, Head } from "effect/ui";
import { Html } from "effect/ui/html";
import { Examples, GetExample } from "../examples.ts";
import { Playground } from "./playground.ts";

export const ExamplePageNoDeps = Html.component({
  name: "ExamplePage",
  props: Schema.Struct({ name: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    example: { query: GetExample, args: ({ props }) => ({ name: props.name }) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: ({ props }) => [Head.title(props.name)],
  view: (h) =>
    AsyncResult.match(h.queries.example, {
      onInitial: () => h.p.class("notice").children("Loading…"),
      onFailure: (failure) =>
        h.p
          .class("notice")
          .attr("role", "alert")
          .children(
            Option.exists(
              AsyncResult.error(failure),
              (error) => error._tag === "ExampleNotFound",
            )
              ? `There is no example named ${h.props.name}.`
              : `Couldn't load ${h.props.name}.`,
          ),
      onSuccess: ({ value }) =>
        Playground(h, { key: value.name, props: { loaded: value } }),
    }),
});

export const ExamplePage = ExamplePageNoDeps.pipe(
  Component.provide(GetExample.layer.pipe(Layer.provide(Examples.layerHttp))),
);
