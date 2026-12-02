export type Id = string;
export type ClockId = string;
export type InputId = string;
export type Seconds = number;
export type Vec = readonly [x: number, y: number];

interface Drawing {
  readonly root: Id;
  readonly nodes: Readonly<Record<Id, Node>>;
}

interface Timeline extends Drawing {
  readonly clocks: Readonly<Record<ClockId, Clock>>;
  readonly lanes: ReadonlyArray<Lane>;
}

export interface Still extends Drawing {
  readonly kind: "still";
}

export interface Animation extends Timeline {
  readonly kind: "animation";
}

export interface Interactive extends Timeline {
  readonly kind: "interactive";
  readonly inputs: Readonly<Record<InputId, Input>>;
  readonly variants: ReadonlyArray<Variant>;
}

export type Motion = Still | Animation | Interactive;

export type Node =
  | { readonly kind: "group"; readonly children: ReadonlyArray<Id> }
  | { readonly kind: "shape" }
  | { readonly kind: "text" }
  | { readonly kind: "image" }
  | { readonly kind: "hole" };

export type Clock =
  | { readonly kind: "root"; readonly duration: Seconds }
  | { readonly kind: "span"; readonly parent: ClockId; readonly start: Seconds; readonly duration: Seconds }
  | { readonly kind: "loop"; readonly parent: ClockId; readonly period: Seconds }
  | { readonly kind: "input"; readonly input: InputId }
  | { readonly kind: "change"; readonly input: InputId; readonly duration: Seconds };

export interface Animatable {
  readonly offset: Vec;
  readonly rotate: number;
  readonly scale: Vec;
  readonly opacity: number;
}

export type Property = keyof Animatable;

export interface Key<T> {
  readonly t: Seconds;
  readonly value: T;
}

export interface LaneOf<P extends Property> {
  readonly kind: P;
  readonly node: Id;
  readonly clock: ClockId;
  readonly keys: ReadonlyArray<Key<Animatable[P]>>;
}

export type Lane = { [P in Property]: LaneOf<P> }[Property];

export interface OverrideOf<P extends Property> {
  readonly kind: P;
  readonly node: Id;
  readonly value: Animatable[P];
}

export type Override = { [P in Property]: OverrideOf<P> }[Property];

export type Input =
  | { readonly kind: "choice"; readonly values: ReadonlyArray<string> }
  | { readonly kind: "range"; readonly min: number; readonly max: number };

export interface Variant {
  readonly input: InputId;
  readonly value: string;
  readonly set: ReadonlyArray<Override>;
}
