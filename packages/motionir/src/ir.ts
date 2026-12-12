export type Vec = readonly [x: number, y: number];
export type Color = readonly [r: number, g: number, b: number, a: number];

export interface Box {
  readonly min: Vec;
  readonly max: Vec;
}

export type Anchor = "start" | "middle" | "end";
export type StrokeCap = "butt" | "round" | "square";
export type StrokeJoin = "miter" | "round" | "bevel";

export interface StrokeStyle {
  readonly cap?: StrokeCap;
  readonly join?: StrokeJoin;
  readonly dash?: ReadonlyArray<number>;
}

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
  readonly pivot: Vec;
  readonly rotate: number;
  readonly scale: Vec;
  readonly opacity: number;
  readonly size: Vec;
  readonly fill: Paint;
  readonly radius: number;
  readonly strokeWidth: number;
  readonly strokeColor: Color;
  readonly strokeTrim: Vec;
  readonly visible: boolean;
  readonly content: string;
  readonly segments: ReadonlyArray<PathSeg>;
}

export type Property = keyof PropertyMap;

export const properties = Object.values({
  offset: "offset",
  pivot: "pivot",
  rotate: "rotate",
  scale: "scale",
  opacity: "opacity",
  size: "size",
  fill: "fill",
  radius: "radius",
  strokeWidth: "strokeWidth",
  strokeColor: "strokeColor",
  strokeTrim: "strokeTrim",
  visible: "visible",
  content: "content",
  segments: "segments",
} satisfies { readonly [P in Property]: P });
export type Continuous = Exclude<Property, "visible" | "content" | "segments">;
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
    }
  | ([Vec] extends [T]
      ? {
          readonly kind: "vec";
          readonly x: Binding<number>;
          readonly y: Binding<number>;
        }
      : never)
  | ([number] extends [T]
      ? {
          readonly kind: "add";
          readonly terms: ReadonlyArray<Binding<T>>;
        }
      : [Vec] extends [T]
        ? {
            readonly kind: "add";
            readonly terms: ReadonlyArray<Binding<T>>;
          }
        : never);

export type Bindings = { readonly [P in Property]?: Binding<PropertyMap[P]> };

export type Layer =
  | {
      readonly kind: "group";
      readonly children: ReadonlyArray<string>;
      readonly clip?: ClipShape;
      readonly bleed?: true;
    }
  | {
      readonly kind: "rect";
      readonly stroke?: StrokeStyle;
      readonly bleed?: true;
    }
  | {
      readonly kind: "ellipse";
      readonly stroke?: StrokeStyle;
      readonly bleed?: true;
    }
  | {
      readonly kind: "path";
      readonly stroke?: StrokeStyle;
      readonly bleed?: true;
    }
  | {
      readonly kind: "text";
      readonly font: string;
      readonly fontSize: number;
      readonly weight: number;
      readonly anchor: Anchor;
      readonly baseline: number;
      readonly metrics: Readonly<Record<string, Box>>;
      readonly allowOverlap?: true;
      readonly decorative?: true;
      readonly bleed?: true;
    }
  | { readonly kind: "image"; readonly src: string; readonly bleed?: true };

export type LayerKind = Layer["kind"];

export type Clock =
  | {
      readonly kind: "span";
      readonly parent: string;
      readonly start: number;
      readonly duration: number;
    }
  | {
      readonly kind: "loop";
      readonly parent: string;
      readonly period: number;
      readonly phase?: number;
    };

export type Param =
  | {
      readonly kind: "choice";
      readonly values: ReadonlyArray<string>;
      readonly initial: string;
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

export interface Trace {
  readonly time: number;
  readonly params: Readonly<Record<string, string | number>>;
}

export interface Location {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

export const rootClock = "time";

export const own = <V>(
  record: Readonly<Record<string, V>>,
  id: string,
): V | undefined => (Object.hasOwn(record, id) ? record[id] : undefined);

export function freeze<T>(value: T): T {
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
    for (const each of Object.values(value as object)) freeze(each);
  }
  return value;
}
