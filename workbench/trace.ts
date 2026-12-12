import { Schema } from "effect";
import { properties } from "motionir/ir";

export const Seconds = Schema.Finite;

export const Property = Schema.Literals(properties);
