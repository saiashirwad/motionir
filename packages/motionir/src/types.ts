import type { Predicate, RuleKind } from "./ast.ts";
import type { Face } from "./font.ts";
import type {
  Anchor,
  Binding,
  Box,
  Color,
  Ease,
  LayerKind,
  Location,
  Paint,
  PathSeg,
  Property,
  PropertyMap,
  SceneIR,
  Trace,
  Vec,
} from "./ir.ts";

export type { Box } from "./ir.ts";

export type Matrix = readonly [
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
];

export interface LayerRef<K extends LayerKind = LayerKind> {
  readonly ref: "layer";
  readonly id: string;
  readonly kind: K;
}

export interface ClockRef {
  readonly ref: "clock";
  readonly id: string;
  readonly started: Binding<boolean>;
  readonly active: Binding<boolean>;
}

export interface RangeRef {
  readonly ref: "range";
  readonly id: string;
  readonly min: number;
  readonly max: number;
}

export type Value<T> = T | Binding<T>;
export type ColorInput = Color | `#${string}`;
export type PaintInput = Paint | ColorInput;

export interface PathBuilder {
  readonly segments: ReadonlyArray<PathSeg>;
  move(to: Vec): PathBuilder;
  line(to: Vec): PathBuilder;
  quad(cp: Vec, to: Vec): PathBuilder;
  cubic(c1: Vec, c2: Vec, to: Vec): PathBuilder;
  arc(
    center: Vec,
    radius: number,
    startDeg: number,
    endDeg: number,
  ): PathBuilder;
  close(): PathBuilder;
}

export type PathInput = ReadonlyArray<PathSeg> | PathBuilder;

export type UnwrapValue<T> =
  T extends Binding<infer U> ? U : Exclude<T, undefined>;

export interface ChoiceRef<V extends string = string> {
  readonly ref: "choice";
  readonly id: string;
  readonly values: ReadonlyArray<V>;
  match<const C extends { readonly [K in V]: Value<unknown> }>(
    cases: C,
  ): Binding<UnwrapValue<C[V]>>;
  match<const C extends { readonly [K in V]?: Value<unknown> }, const D>(
    cases: C,
    options: { readonly default: Value<D> },
  ): Binding<UnwrapValue<C[keyof C]> | D>;
  is(...values: ReadonlyArray<V>): Binding<boolean>;
}

export type Driver = ClockRef | RangeRef;

export type Prop<P extends Property> = P extends "fill"
  ? Value<PaintInput>
  : P extends "strokeColor"
    ? Value<ColorInput>
    : Value<PropertyMap[P]>;

export interface StrokeProps {
  readonly width?: Prop<"strokeWidth">;
  readonly color?: Prop<"strokeColor">;
}

export interface TransformProps {
  readonly offset?: Prop<"offset">;
  readonly rotate?: Prop<"rotate">;
  readonly scale?: Prop<"scale">;
  readonly opacity?: Prop<"opacity">;
  readonly visible?: Prop<"visible">;
}

export interface ShapeProps extends TransformProps {
  readonly size?: Prop<"size">;
  readonly fill?: Prop<"fill">;
  readonly stroke?: StrokeProps;
}

export type GroupProps = TransformProps;

export interface ClipProps extends TransformProps {
  readonly shape?: "rect" | "ellipse" | PathInput;
  readonly size?: Prop<"size">;
  readonly radius?: Prop<"radius">;
}

export interface RectProps extends ShapeProps {
  readonly radius?: Prop<"radius">;
}

export type EllipseProps = ShapeProps;

export type PathProps = ShapeProps &
  (
    | {
        readonly segments: PathInput;
        readonly points?: never;
        readonly closed?: never;
      }
    | {
        readonly points: ReadonlyArray<Vec>;
        readonly closed?: boolean;
        readonly segments?: never;
      }
  );

export interface TextProps extends TransformProps {
  readonly content: Prop<"content">;
  readonly fill?: Prop<"fill">;
  readonly fontSize?: number;
  readonly weight?: number;
  readonly anchor?: Anchor;
}

export interface ImageProps extends TransformProps {
  readonly src: string;
  readonly size?: Prop<"size">;
}

export interface HoleProps extends TransformProps {
  readonly size?: Prop<"size">;
}

export interface SpanOptions {
  readonly start?: number;
  readonly after?: ClockRef;
  readonly gap?: number;
  readonly duration: number;
  readonly parent?: Driver;
}

export interface StaggerOptions extends SpanOptions {
  readonly count: number;
  readonly step: number;
}

export interface SceneOptions {
  readonly size: Vec;
  readonly duration?: number;
  readonly fonts?: ReadonlyArray<Face>;
}

export type GroupMembers = Readonly<Record<string, unknown>>;

export interface Scope {
  readonly layer: LayerRef<"group" | "clip">;
  group<T = void>(
    id: string,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  group<T = void>(
    id: string,
    props: GroupProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  clip<T = void>(
    id: string,
    props: ClipProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"clip"> : LayerRef<"clip"> & T;
  rect(id: string, props?: RectProps): LayerRef<"rect">;
  ellipse(id: string, props?: EllipseProps): LayerRef<"ellipse">;
  path(id: string, props: PathProps): LayerRef<"path">;
  text(id: string, props: TextProps): LayerRef<"text">;
  image(id: string, props: ImageProps): LayerRef<"image">;
  hole(id: string, props?: HoleProps): LayerRef<"hole">;
  span(id: string, options: SpanOptions): ClockRef;
  stagger(id: string, options: StaggerOptions): ReadonlyArray<ClockRef>;
  loop(
    id: string,
    options: { readonly period: number; readonly parent?: Driver },
  ): ClockRef;
  since<V extends string>(
    id: string,
    choice: ChoiceRef<V>,
    options: {
      readonly edge: "enter" | "exit";
      readonly value: NoInfer<V>;
      readonly duration: number;
    },
  ): ClockRef;
  choice<const V extends string>(
    id: string,
    values: ReadonlyArray<V>,
    options?: {
      readonly initial?: NoInfer<V>;
      readonly transition?: number;
      readonly ease?: Ease;
    },
  ): ChoiceRef<V>;
  range(
    id: string,
    options: {
      readonly min: number;
      readonly max: number;
      readonly initial?: number;
    },
  ): RangeRef;
}

export interface Scene<R = unknown> {
  readonly ir: SceneIR;
  readonly refs: R;
  readonly sources: Readonly<Record<string, Location>>;
}

export type SceneLike = Scene | SceneIR;

export const irOf = (scene: SceneLike): SceneIR =>
  "ir" in scene ? scene.ir : scene;

export const idOf = (like: { readonly id: string } | string): string =>
  typeof like === "string" ? like : like.id;

export type LayerLike = LayerRef | string;
export type ClockLike = ClockRef | RangeRef | string;
export type ParamLike = ChoiceRef | RangeRef | string;

export interface LayerState {
  readonly id: string;
  readonly kind: LayerKind;
  readonly local: Matrix;
  readonly world: Matrix;
  readonly bounds: Box | undefined;
  readonly localOpacity: number;
  readonly opacity: number;
  readonly visible: boolean;
  readonly size: Vec;
  readonly fill: Paint;
  readonly radius: number;
  readonly stroke: { readonly width: number; readonly color: Color };
  readonly content: string | undefined;
}

export interface FrameBase {
  readonly scene: SceneIR;
  readonly time: number;
  readonly trace: Trace;
  layer(id: LayerLike): LayerState;
  bounds(id: LayerLike): Box | undefined;
  opacity(id: LayerLike): number;
  visible(id: LayerLike): boolean;
  value<P extends Property>(id: LayerLike, property: P): PropertyMap[P];
  clock(id: ClockLike): number;
  param<V extends string>(id: ChoiceRef<V>): V;
  param(id: RangeRef): number;
  param(id: string): string | number;
  settled(id: ChoiceRef | string): boolean;
  overlaps(a: LayerLike, b: LayerLike): boolean;
  hit(point: Vec): string | undefined;
}

export interface Frame extends FrameBase {
  holds(predicate: Predicate): boolean;
}

export type FrameInput =
  | number
  | Trace
  | {
      readonly time?: number;
      readonly params?: Readonly<Record<string, string | number>>;
      readonly events?: Trace["events"];
    };

export interface Interval {
  readonly from: number;
  readonly to: number;
}

export interface Piece<T> {
  readonly from: number;
  readonly to: number;
  readonly start: T;
  readonly end: T;
}

export interface Segment<T> {
  readonly from: number;
  readonly to: number;
  readonly start: T;
  readonly end: T;
  readonly ease: Ease;
  readonly exact: boolean;
}

export interface Curve<T> {
  readonly exact: boolean;
  readonly segments: ReadonlyArray<Segment<T>>;
  at(t: number): T;
}

export type Severity = "error" | "warning";

export interface Check {
  readonly label: string;
  readonly severity: Severity;
  readonly holds: Predicate;
  readonly source?: Location;
}

export interface Counterexample {
  readonly trace: Trace;
  readonly during: ReadonlyArray<Interval>;
  readonly precision: number;
}

export type Cause =
  | { readonly kind: "param"; readonly param: string }
  | {
      readonly kind: "property";
      readonly layer: string;
      readonly property: Property;
      readonly param?: string;
    };

export interface Reason {
  readonly limit: "stopped" | "regions" | "cells" | "overlap" | "resolution";
  readonly obligation: string;
  readonly regions: number;
  readonly undecided: number;
  readonly replayed: number;
  readonly causes: ReadonlyArray<Cause>;
}

export interface Head {
  readonly label: string;
  readonly kind: RuleKind | "predicate";
  readonly severity: Severity;
  readonly layers: ReadonlyArray<string>;
  readonly check: Check;
}

export type Outcome = Head &
  (
    | { readonly status: "pass" }
    | {
        readonly status: "fail";
        readonly message: string;
        readonly data?: unknown;
        readonly counterexample: Counterexample;
      }
    | {
        readonly status: "unknown";
        readonly message: string;
        readonly reason: Reason;
      }
  );

export interface Summary {
  readonly ok: boolean;
  readonly proved: boolean;
  readonly pass: number;
  readonly fail: number;
  readonly unknown: number;
}

export interface Report extends Summary {
  readonly outcomes: ReadonlyArray<Outcome>;
}

export interface Capabilities {
  readonly animated: boolean;
  readonly interactive: boolean;
  readonly loops: boolean;
  readonly triggers: boolean;
  readonly holes: boolean;
  readonly images: boolean;
}

export interface Issue {
  readonly path: string;
  readonly message: string;
}

export class SceneError extends Error {
  readonly issues: ReadonlyArray<Issue>;
  constructor(issues: ReadonlyArray<Issue>) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
    this.name = "SceneError";
    this.issues = issues;
  }
}
