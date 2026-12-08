import { Schema } from "effect";
import type { Location, Param, Scene } from "motionir";
import type { Loaded } from "../load.ts";
import { ProofFilter, Tab, type ProofItem } from "../proofs.ts";
import type { Tick } from "../ticks.ts";
import { rowCount } from "../timeline.ts";
import { Event, Params } from "../trace.ts";
import { observeSize, resizeHandle, scrub } from "../mounts/observe.ts";
import { overlay } from "../mounts/overlay.ts";
import { stage } from "../mounts/stage.ts";
import { timeline } from "../mounts/timeline.ts";
import { Control, ValueTarget } from "./message.ts";

export const Model = Schema.Struct({
  time: Schema.Finite,
  playing: Schema.Boolean,
  params: Params,
  events: Schema.Array(Event),
  tab: Tab,
  filter: ProofFilter,
  selected: Schema.NullOr(Schema.Finite),
  hovered: Schema.NullOr(Schema.Finite),
  pointed: Schema.NullOr(Schema.String),
  focused: Schema.Array(Schema.String),
  reveal: Schema.Finite,
  live: Schema.Array(Schema.Finite),
  expanded: Schema.Boolean,
  openSelect: Schema.NullOr(Schema.String),
  query: Schema.String,
  target: Schema.NullOr(ValueTarget),
  focus: Schema.NullOr(Control),
  main: Schema.NullOr(
    Schema.Struct({ width: Schema.Finite, height: Schema.Finite }),
  ),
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
  params: {},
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
  readonly scene: Scene;
  readonly duration: number;
  readonly proofs: ReadonlyArray<ProofItem>;
  readonly facts: ReadonlyArray<readonly [label: string, value: string]>;
  readonly ticks: ReadonlyArray<Tick>;
  readonly sources: Readonly<Record<string, Location>>;
  readonly inputs: ReadonlyArray<readonly [string, Param]>;
  readonly counts: Readonly<Record<Tab, number>>;
  readonly stage: ReturnType<typeof stage>;
  readonly overlay: ReturnType<typeof overlay>;
  readonly observeSize: typeof observeSize;
  readonly resizeHandle: typeof resizeHandle;
  readonly scrub: typeof scrub;
  readonly clocks: ReturnType<typeof timeline>;
  readonly properties: ReturnType<typeof timeline>;
}

const build = (loaded: Loaded): Context => {
  const { scene, duration, proofs, facts, ticks } = loaded;
  return {
    scene,
    duration,
    proofs,
    facts,
    ticks,
    sources: scene.sources,
    inputs: Object.entries(scene.ir.params),
    counts: {
      proofs: proofs.length,
      clocks: rowCount(scene, "clocks"),
      properties: rowCount(scene, "properties"),
    },
    stage: stage(scene),
    overlay: overlay(scene, proofs),
    observeSize,
    resizeHandle,
    scrub,
    clocks: timeline(scene, "clocks"),
    properties: timeline(scene, "properties"),
  };
};

const contexts = new WeakMap<Loaded, Context>();

export const contextOf = (loaded: Loaded): Context => {
  const found = contexts.get(loaded);
  if (found !== undefined) return found;
  const context = build(loaded);
  contexts.set(loaded, context);
  return context;
};
