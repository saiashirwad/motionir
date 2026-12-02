import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Event, Id, InputId, Trace } from "../../../src/model.ts";
import { ProofFilter, Tab } from "../proofs.ts";

export const Control = Schema.Literals(["button", "field"]);
export type Control = typeof Control.Type;

export const Message = UiSchema.TaggedEnum({
  Ticked: { time: Schema.Finite },
  Moved: { time: Schema.Finite, playing: Schema.Boolean, events: Schema.Array(Event) },
  PressedToggle: {},
  PressedRestart: {},
  Scrubbed: { time: Schema.Finite },
  DraggedResize: { height: Schema.Finite },
  ReleasedResize: {},
  ResizedMain: { width: Schema.Finite, height: Schema.Finite },
  SelectedTab: { tab: Tab },
  ToggledFilter: { filter: ProofFilter },
  Stepped: { by: Schema.Literals(["previous", "next"]) },
  SelectedProof: { index: Schema.NullOr(Schema.Finite) },
  HoveredProof: { index: Schema.NullOr(Schema.Finite) },
  PointedNode: { node: Schema.NullOr(Id) },
  PickedChoice: { input: InputId, value: Schema.String },
  SetRange: { input: InputId, value: Schema.Finite },
  SelectOpened: { input: InputId },
  SelectClosed: {},
  SelectSettled: {},
  FocusedControl: { control: Control },
  BlurredControl: {},
  FocusedNode: { node: Id },
  ExpandedNodes: {},
  Replayed: { trace: Trace },
  PressedCopy: {},
  CopyExpired: {},
});
export type Message = typeof Message.Type;
