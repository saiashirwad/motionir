import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { ParamsSchema, TraceSchema } from "@motionir/effect/schema";
import { Property } from "../trace.ts";
import { CheckFilter, Tab } from "../checks.ts";

export const Control = Schema.Literals(["button", "field"]);
export type Control = typeof Control.Type;

export const ValueTarget = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("property"),
    node: Schema.String,
    property: Property,
  }),
  Schema.Struct({ kind: Schema.Literal("clock"), clock: Schema.String }),
]);
export type ValueTarget = typeof ValueTarget.Type;

export const Message = UiSchema.TaggedEnum({
  Ticked: { time: Schema.Finite },
  Moved: {
    time: Schema.Finite,
    playing: Schema.Boolean,
    params: ParamsSchema,
  },
  PressedToggle: {},
  PressedRestart: {},
  Scrubbed: { time: Schema.Finite },
  DraggedResize: { height: Schema.Finite },
  ReleasedResize: {},
  ResizedMain: { width: Schema.Finite, height: Schema.Finite },
  SelectedTab: { tab: Tab },
  ToggledFilter: { filter: CheckFilter },
  Stepped: { by: Schema.Literals(["previous", "next"]) },
  SelectedCheck: { index: Schema.NullOr(Schema.Finite) },
  HoveredCheck: { index: Schema.NullOr(Schema.Finite) },
  PointedNode: { node: Schema.NullOr(Schema.String) },
  PickedChoice: { input: Schema.String, value: Schema.String },
  QueriedChoice: { input: Schema.String, query: Schema.String },
  SetRange: { input: Schema.String, value: Schema.Finite },
  SelectOpened: { input: Schema.String },
  SelectClosed: {},
  FocusedValue: { target: ValueTarget },
  ClosedValue: {},
  PressedCopyPath: {},
  FocusedControl: { control: Control },
  BlurredControl: {},
  FocusedNode: { node: Schema.String },
  ExpandedNodes: {},
  Replayed: { trace: TraceSchema },
  PressedCopy: {},
  CopyExpired: {},
});
export type Message = typeof Message.Type;
