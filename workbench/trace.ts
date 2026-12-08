import { Schema } from "effect";
import { properties } from "motionir/ir";
import {
  EventSchema,
  ParamsSchema,
  TraceSchema,
} from "@motionir/effect/schema";

export const Seconds = Schema.Finite;

export const Property = Schema.Literals(properties);

export const Event = EventSchema;

export const Params = ParamsSchema;

export const Trace = TraceSchema;
