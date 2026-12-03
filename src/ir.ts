export type Vec = readonly [x: number, y: number];
export type Color = readonly [r: number, g: number, b: number, a: number];

export type Ease =
  | { readonly kind: "linear" }
  | { readonly kind: "step" }
  | { readonly kind: "cubic"; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number };

export interface Values {
  readonly offset: Vec;
  readonly rotate: number;
  readonly scale: Vec;
  readonly opacity: number;
  readonly size: Vec;
  readonly fill: Color;
  readonly radius: number;
  readonly strokeWidth: number;
  readonly strokeColor: Color;
  readonly visible: boolean;
  readonly content: string;
}

export type Property = keyof Values;
export type Continuous = Exclude<Property, "visible" | "content">;
export type Discrete = "visible" | "content";

export interface Key<T> {
  readonly at: number;
  readonly value: T;
  readonly ease: Ease;
}

export type Binding<T> =
  | { readonly kind: "const"; readonly value: T }
  | { readonly kind: "keys"; readonly clock: string; readonly keys: ReadonlyArray<Key<T>> }
  | {
      readonly kind: "match";
      readonly input: string;
      readonly cases: Readonly<Record<string, Binding<T>>>;
      readonly default?: Binding<T>;
    };

export type Bindings = { readonly [P in Property]?: Binding<Values[P]> };

export type Node =
  | { readonly kind: "group"; readonly children: ReadonlyArray<string> }
  | { readonly kind: "rect" }
  | { readonly kind: "ellipse" }
  | { readonly kind: "path"; readonly points: ReadonlyArray<Vec>; readonly closed: boolean }
  | { readonly kind: "text"; readonly font: string; readonly fontSize: number; readonly weight: number }
  | { readonly kind: "image"; readonly src: string }
  | { readonly kind: "hole" };

export type NodeKind = Node["kind"];

export type Clock =
  | { readonly kind: "span"; readonly parent: string; readonly start: number; readonly duration: number }
  | { readonly kind: "loop"; readonly parent: string; readonly period: number };

export type Input =
  | {
      readonly kind: "choice";
      readonly values: ReadonlyArray<string>;
      readonly initial: string;
      readonly transition: number;
      readonly ease: Ease;
    }
  | { readonly kind: "range"; readonly min: number; readonly max: number; readonly initial: number };

export interface SceneIR {
  readonly size: Vec;
  readonly duration: number;
  readonly root: string;
  readonly nodes: Readonly<Record<string, Node>>;
  readonly bindings: Readonly<Record<string, Bindings>>;
  readonly clocks: Readonly<Record<string, Clock>>;
  readonly inputs: Readonly<Record<string, Input>>;
}

export type Event =
  | { readonly kind: "choose"; readonly at: number; readonly input: string; readonly value: string }
  | { readonly kind: "set"; readonly at: number; readonly input: string; readonly value: number };

export interface Trace {
  readonly time: number;
  readonly inputs: Readonly<Record<string, string | number>>;
  readonly events: ReadonlyArray<Event>;
}

export interface Location {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

export const time = "time";
export const delimiter = "/";
