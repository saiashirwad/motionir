export type Vec = readonly [x: number, y: number];
export type Color = readonly [r: number, g: number, b: number, a: number];

export interface Box {
  readonly min: Vec;
  readonly max: Vec;
}

export type Anchor = "start" | "middle" | "end";

export type PaintStop = readonly [at: number, color: Color];

export type Paint =
  | { readonly kind: "solid"; readonly color: Color }
  | {
      readonly kind: "linear";
      readonly from: Vec;
      readonly to: Vec;
      readonly stops: ReadonlyArray<PaintStop>;
    }
  | {
      readonly kind: "radial";
      readonly center: Vec;
      readonly radius: number;
      readonly stops: ReadonlyArray<PaintStop>;
    }
  | {
      readonly kind: "conic";
      readonly center: Vec;
      readonly angle: number;
      readonly stops: ReadonlyArray<PaintStop>;
    };

export type PathSeg =
  | { readonly kind: "move"; readonly to: Vec }
  | { readonly kind: "line"; readonly to: Vec }
  | {
      readonly kind: "cubic";
      readonly c1: Vec;
      readonly c2: Vec;
      readonly to: Vec;
    }
  | { readonly kind: "close" };

export type ClipShape =
  | { readonly kind: "rect" }
  | { readonly kind: "ellipse" }
  | { readonly kind: "path"; readonly segments: ReadonlyArray<PathSeg> };

export type Ease =
  | { readonly kind: "linear" }
  | { readonly kind: "step" }
  | {
      readonly kind: "cubic";
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    };

export interface PropertyMap {
  readonly offset: Vec;
  readonly rotate: number;
  readonly scale: Vec;
  readonly opacity: number;
  readonly size: Vec;
  readonly fill: Paint;
  readonly radius: number;
  readonly strokeWidth: number;
  readonly strokeColor: Color;
  readonly visible: boolean;
  readonly content: string;
}

export type Property = keyof PropertyMap;

export const properties = Object.values({
  offset: "offset",
  rotate: "rotate",
  scale: "scale",
  opacity: "opacity",
  size: "size",
  fill: "fill",
  radius: "radius",
  strokeWidth: "strokeWidth",
  strokeColor: "strokeColor",
  visible: "visible",
  content: "content",
} satisfies { readonly [P in Property]: P });
export type Continuous = Exclude<Property, "visible" | "content">;
export type Discrete = "visible" | "content";

export interface Keyframe<T> {
  readonly at: number;
  readonly value: T;
  readonly ease: Ease;
}

export type Binding<T> =
  | { readonly kind: "const"; readonly value: T }
  | {
      readonly kind: "keyframes";
      readonly clock: string;
      readonly keyframes: ReadonlyArray<Keyframe<T>>;
    }
  | {
      readonly kind: "match";
      readonly param: string;
      readonly cases: Readonly<Record<string, Binding<T>>>;
      readonly default?: Binding<T>;
    };

export type Bindings = { readonly [P in Property]?: Binding<PropertyMap[P]> };

export type Layer =
  | { readonly kind: "group"; readonly children: ReadonlyArray<string> }
  | {
      readonly kind: "clip";
      readonly shape: ClipShape;
      readonly children: ReadonlyArray<string>;
    }
  | { readonly kind: "rect" }
  | { readonly kind: "ellipse" }
  | { readonly kind: "path"; readonly segments: ReadonlyArray<PathSeg> }
  | {
      readonly kind: "text";
      readonly font: string;
      readonly fontSize: number;
      readonly weight: number;
      readonly anchor: Anchor;
      readonly baseline: number;
      readonly metrics: Readonly<Record<string, Box>>;
    }
  | { readonly kind: "image"; readonly src: string }
  | { readonly kind: "hole" };

export type LayerKind = Layer["kind"];

export type Clock =
  | {
      readonly kind: "span";
      readonly parent: string;
      readonly start: number;
      readonly duration: number;
    }
  | { readonly kind: "loop"; readonly parent: string; readonly period: number }
  | {
      readonly kind: "since";
      readonly param: string;
      readonly edge: "enter" | "exit";
      readonly value: string;
      readonly duration: number;
    };

export type Param =
  | {
      readonly kind: "choice";
      readonly values: ReadonlyArray<string>;
      readonly initial: string;
      readonly transition: number;
      readonly ease: Ease;
    }
  | {
      readonly kind: "range";
      readonly min: number;
      readonly max: number;
      readonly initial: number;
    };

export interface SceneIR {
  readonly size: Vec;
  readonly duration: number;
  readonly root: string;
  readonly layers: Readonly<Record<string, Layer>>;
  readonly bindings: Readonly<Record<string, Bindings>>;
  readonly clocks: Readonly<Record<string, Clock>>;
  readonly params: Readonly<Record<string, Param>>;
}

export type Event =
  | {
      readonly kind: "choose";
      readonly at: number;
      readonly param: string;
      readonly value: string;
    }
  | {
      readonly kind: "set";
      readonly at: number;
      readonly param: string;
      readonly value: number;
    };

export interface Trace {
  readonly time: number;
  readonly params: Readonly<Record<string, string | number>>;
  readonly events: ReadonlyArray<Event>;
}

export interface Location {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

export const time = "time";

export function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const each of Object.values(value)) freeze(each);
  }
  return value;
}
