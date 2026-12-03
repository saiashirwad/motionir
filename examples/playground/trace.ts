import { Schema } from "effect";

export const Seconds = Schema.Finite;

export const Property = Schema.Literals(["offset", "rotate", "scale", "opacity", "size", "fill", "radius", "strokeWidth", "strokeColor", "visible", "content"]);

export const Event = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("choose"), at: Seconds, input: Schema.String, value: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("set"), at: Seconds, input: Schema.String, value: Schema.Finite }),
]);

export const Inputs = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite]));

export const Trace = Schema.Struct({ time: Seconds, inputs: Inputs, events: Schema.Array(Event) });
