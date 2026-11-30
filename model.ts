export type Id = string;
export type ClockId = string;
export type InputId = string;
export type Seconds = number;
export type Vec = readonly [x: number, y: number];

interface Drawing {
  readonly root: Id;
  readonly nodes: Readonly<Record<Id, Node>>;
}

export interface Still extends Drawing {
  readonly kind: "still";
}

export interface Animation extends Drawing {
  readonly kind: "animation";
  readonly clocks: Readonly<Record<ClockId, Clock>>;
  readonly lanes: ReadonlyArray<Lane>;
}

export interface Interactive extends Drawing {
  readonly kind: "interactive";
  readonly clocks: Readonly<Record<ClockId, Clock>>;
  readonly lanes: ReadonlyArray<Lane>;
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

export interface Key<T> {
  readonly t: Seconds;
  readonly value: T;
}

interface Animatable {
  readonly offset: Vec;
  readonly rotate: number;
  readonly scale: Vec;
  readonly opacity: number;
}

export type Lane = {
  [P in keyof Animatable]: {
    readonly kind: P;
    readonly node: Id;
    readonly clock: ClockId;
    readonly keys: ReadonlyArray<Key<Animatable[P]>>;
  };
}[keyof Animatable];

export type Override = {
  [P in keyof Animatable]: { readonly kind: P; readonly node: Id; readonly value: Animatable[P] };
}[keyof Animatable];

export type Input =
  | { readonly kind: "choice"; readonly values: ReadonlyArray<string> }
  | { readonly kind: "range"; readonly min: number; readonly max: number };

export interface Variant {
  readonly input: InputId;
  readonly value: string;
  readonly set: ReadonlyArray<Override>;
}
