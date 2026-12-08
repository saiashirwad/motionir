import { Schema } from "effect";
import { EventSchema, ParamsSchema, TraceSchema } from "motionir/schema";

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

export const Event = EventSchema;

export const Params = ParamsSchema;

export const Trace = TraceSchema;
