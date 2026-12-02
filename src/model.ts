export type Id = string;
export type ClockId = string;
export type InputId = string;
export type Seconds = number;
export type Vec = readonly [x: number, y: number];

export const timeline = "time";

interface Drawing {
  readonly root: Id;
  readonly nodes: Readonly<Record<Id, Node>>;
}

interface Timed extends Drawing {
  readonly duration: Seconds;
  readonly clocks: Readonly<Record<ClockId, Clock>>;
  readonly tracks: Tracks;
}

export interface Still extends Drawing {
  readonly kind: "still";
}

export interface Animation extends Timed {
  readonly kind: "animation";
}

export interface Interactive extends Timed {
  readonly kind: "interactive";
  readonly inputs: Readonly<Record<InputId, Input>>;
}

export type Motion = Still | Animation | Interactive;

export type Node =
  | { readonly kind: "group"; readonly children: ReadonlyArray<Id> }
  | { readonly kind: "shape" }
  | { readonly kind: "text" }
  | { readonly kind: "image" }
  | { readonly kind: "hole" };

export type Clock =
  | { readonly kind: "span"; readonly parent: ClockId; readonly start: Seconds; readonly duration: Seconds }
  | { readonly kind: "loop"; readonly parent: ClockId; readonly period: Seconds }
  | { readonly kind: "input"; readonly input: InputId };

export interface Animatable {
  readonly offset: Vec;
  readonly rotate: number;
  readonly scale: Vec;
  readonly opacity: number;
}

export type Property = keyof Animatable;

export interface Key<T> {
  readonly at: number;
  readonly value: T;
}

export interface Track<P extends Property> {
  readonly clock: ClockId;
  readonly keys: ReadonlyArray<Key<Animatable[P]>>;
}

export type Tracks = Readonly<Record<Id, { readonly [P in Property]?: Track<P> }>>;

export type Pose = { readonly [P in Property]?: Animatable[P] };

export interface Choice {
  readonly transition: Seconds;
  readonly set: Readonly<Record<Id, Pose>>;
}

export type Input =
  | { readonly kind: "choice"; readonly initial: string; readonly values: Readonly<Record<string, Choice>> }
  | { readonly kind: "range"; readonly initial: number; readonly min: number; readonly max: number };

export type Event =
  | { readonly kind: "choose"; readonly at: Seconds; readonly input: InputId; readonly value: string }
  | { readonly kind: "set"; readonly at: Seconds; readonly input: InputId; readonly value: number };

export interface Trace {
  readonly time: Seconds;
  readonly events: ReadonlyArray<Event>;
}

export type Subject =
  | { readonly kind: "motion" }
  | { readonly kind: "node"; readonly node: Id }
  | { readonly kind: "property"; readonly node: Id; readonly property: Property }
  | { readonly kind: "clock"; readonly clock: ClockId }
  | { readonly kind: "input"; readonly input: InputId }
  | { readonly kind: "choice"; readonly input: InputId; readonly value: string };
