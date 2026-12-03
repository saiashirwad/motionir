import { Schema } from "effect";
import type { Location } from "../../../src/build.ts";
import { Event, Id, type Input } from "../../../src/model.ts";
import { inputsOf } from "../../../src/tables.ts";
import type { Checked } from "../../../src/validate.ts";
import type { Loaded } from "../load.ts";
import { ProofFilter, Tab, type ProofItem } from "../proofs.ts";
import type { Tick } from "../ticks.ts";
import { rowCount } from "../../../src/timeline.ts";
import { observeSize, resizeHandle, scrub } from "../mounts/observe.ts";
import { overlay } from "../mounts/overlay.ts";
import { stage } from "../mounts/stage.ts";
import { timeline } from "../mounts/timeline.ts";
import { Control, ValueTarget } from "./message.ts";

export const Model = Schema.Struct({
  time: Schema.Finite,
  playing: Schema.Boolean,
  events: Schema.Array(Event),
  tab: Tab,
  filter: ProofFilter,
  selected: Schema.NullOr(Schema.Finite),
  hovered: Schema.NullOr(Schema.Finite),
  pointed: Schema.NullOr(Id),
  focused: Schema.Array(Id),
  reveal: Schema.Finite,
  live: Schema.Array(Schema.Finite),
  expanded: Schema.Boolean,
  openSelect: Schema.NullOr(Id),
  query: Schema.String,
  target: Schema.NullOr(ValueTarget),
  focus: Schema.NullOr(Control),
  main: Schema.NullOr(Schema.Struct({ width: Schema.Finite, height: Schema.Finite })),
  panelHeight: Schema.NullOr(Schema.Finite),
  resizing: Schema.Boolean,
  restarts: Schema.Finite,
  copies: Schema.Finite,
  copied: Schema.Boolean,
});
export type Model = typeof Model.Type;

export const initial: Model = {
  time: 0,
  playing: true,
  events: [],
  tab: "proofs",
  filter: "all",
  selected: null,
  hovered: null,
  pointed: null,
  focused: [],
  reveal: 0,
  live: [],
  expanded: false,
  openSelect: null,
  query: "",
  target: null,
  focus: null,
  main: null,
  panelHeight: null,
  resizing: false,
  restarts: 0,
  copies: 0,
  copied: false,
};

export interface Context {
  readonly title: string;
  readonly scene: Checked;
  readonly duration: number;
  readonly proofs: ReadonlyArray<ProofItem>;
  readonly facts: ReadonlyArray<readonly [label: string, value: string]>;
  readonly ticks: ReadonlyArray<Tick>;
  readonly sources: Readonly<Record<string, Location>>;
  readonly inputs: ReadonlyArray<readonly [Id, Input]>;
  readonly counts: Readonly<Record<Tab, number>>;
  readonly stage: ReturnType<typeof stage>;
  readonly overlay: ReturnType<typeof overlay>;
  readonly observeSize: typeof observeSize;
  readonly resizeHandle: typeof resizeHandle;
  readonly scrub: typeof scrub;
  readonly clocks: ReturnType<typeof timeline>;
  readonly properties: ReturnType<typeof timeline>;
}

export const contextOf = (loaded: Extract<Loaded, { kind: "ready" }>): Context => {
  const { scene, duration, proofs, facts, ticks, sources, title } = loaded;
  return {
    title,
    scene,
    duration,
    proofs,
    facts,
    ticks,
    sources,
    inputs: Object.entries(inputsOf(scene)),
    counts: { proofs: proofs.length, clocks: rowCount(scene, "clocks"), properties: rowCount(scene, "properties") },
    stage: stage(scene),
    overlay: overlay(scene, proofs),
    observeSize,
    resizeHandle,
    scrub,
    clocks: timeline(scene, "clocks"),
    properties: timeline(scene, "properties"),
  };
};
