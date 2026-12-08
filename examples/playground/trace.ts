import { Schema } from "effect";

export const Seconds = Schema.Finite;

export const Property = Schema.Literals([
  "offset",
  "rotate",
  "scale",
  "opacity",
  "size",
  "fill",
  "radius",
  "strokeWidth",
  "strokeColor",
  "visible",
  "content",
]);

export const Event = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choose"),
    at: Seconds,
    param: Schema.String,
    value: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("set"),
    at: Seconds,
    param: Schema.String,
    value: Schema.Finite,
  }),
]);

export const Params = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Finite]),
);

export const Trace = Schema.Struct({
  time: Seconds,
  params: Params,
  events: Schema.Array(Event),
});
