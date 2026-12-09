import type { Predicate, RuleKind } from "./ast.ts";
import type { Face } from "./font.ts";
import {
  freeze,
  type Anchor,
  type Binding,
  type Box,
  type Color,
  type Ease,
  type LayerKind,
  type Location,
  type Paint,
  type PathSeg,
  type Property,
  type PropertyMap,
  type SceneIR,
  type StrokeCap,
  type StrokeJoin,
  type Trace,
  type Vec,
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
  readonly duration?: number;
  readonly period?: number;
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
  T extends Binding<infer U>
    ? U
    : T extends readonly [Value<number>, Value<number>]
      ? Vec
      : Exclude<T, undefined>;

export type ChoiceValues<T extends ReadonlyArray<ChoiceRef<string>>> = {
  readonly [K in keyof T]: T[K] extends ChoiceRef<infer V> ? V : never;
};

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

export type VecValue = Value<Vec> | readonly [Value<number>, Value<number>];

export type Prop<P extends Property> = P extends "fill"
  ? Value<PaintInput>
  : P extends "strokeColor"
    ? Value<ColorInput>
    : PropertyMap[P] extends Vec
      ? VecValue
      : Value<PropertyMap[P]>;

export interface StrokeProps {
  readonly width?: Prop<"strokeWidth">;
  readonly color?: Prop<"strokeColor">;
  readonly trim?: Prop<"strokeTrim">;
  readonly cap?: StrokeCap;
  readonly join?: StrokeJoin;
  readonly dash?: ReadonlyArray<number>;
}

export interface TransformProps {
  readonly offset?: Prop<"offset">;
  readonly pivot?: Prop<"pivot">;
  readonly rotate?: Prop<"rotate">;
  readonly scale?: Prop<"scale">;
  readonly opacity?: Prop<"opacity">;
  readonly visible?: Prop<"visible">;
  readonly bleed?: true;
}

export interface ShapeProps extends TransformProps {
  readonly size?: Prop<"size">;
  readonly fill?: Prop<"fill">;
  readonly stroke?: StrokeProps;
}

export interface ClipProps {
  readonly shape?: "rect" | "ellipse" | PathInput;
  readonly size?: Prop<"size">;
  readonly radius?: Prop<"radius">;
}

export interface GroupProps extends TransformProps {
  readonly clip?: ClipProps;
}

export interface RectProps extends ShapeProps {
  readonly radius?: Prop<"radius">;
}

export type EllipseProps = ShapeProps;

export type PathProps = ShapeProps &
  (
    | {
        readonly segments: Value<PathInput>;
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
  readonly allowOverlap?: true;
  readonly decorative?: true;
}

export interface TextStyle {
  readonly fontSize?: number;
  readonly weight?: number;
  readonly anchor?: Anchor;
  readonly fonts?: ReadonlyArray<Face>;
}

export interface TextMetrics {
  readonly box: Box;
  readonly width: number;
  readonly height: number;
  readonly baseline: number;
}

export type Padding = number | Vec;
export type StackDirection = "row" | "col";
export type CrossAlign = "start" | "center" | "end";
export type AlignX = "left" | "center" | "right";
export type AlignY = "top" | "center" | "bottom";
export type Side = "top" | "bottom" | "left" | "right";

export interface BoxProps extends TransformProps {
  readonly label: Prop<"content">;
  readonly padding?: Padding;
  readonly minSize?: Vec;
  readonly size?: Prop<"size">;
  readonly radius?: Prop<"radius">;
  readonly fill?: Prop<"fill">;
  readonly stroke?: StrokeProps;
  readonly labelFill?: Prop<"fill">;
  readonly fontSize?: number;
  readonly weight?: number;
  readonly allowOverlap?: true;
  readonly decorative?: true;
}

export type BoxRef = LayerRef<"group"> & {
  readonly box: LayerRef<"rect">;
  readonly label: LayerRef<"text">;
};

export interface StackProps extends GroupProps {
  readonly direction: StackDirection;
  readonly gap?: number;
  readonly align?: CrossAlign;
}

export interface GridProps extends GroupProps {
  readonly columns: number;
  readonly gap?: number | Vec;
  readonly align?: CrossAlign;
}

export interface AlignOptions {
  readonly x?: AlignX;
  readonly y?: AlignY;
  readonly to?: LayerRef | Vec;
}

export interface AttachOptions {
  readonly side: Side;
  readonly align?: CrossAlign;
  readonly gap?: number;
}

export type ConnectSide = Side | "auto";
export type ConnectRoute = "straight" | "orthogonal" | "curved";
export type ConnectArrow = "none" | "end" | "start" | "both";

export interface ConnectLabelProps {
  readonly content: Prop<"content">;
  readonly fill?: Prop<"fill">;
  readonly fontSize?: number;
  readonly weight?: number;
  readonly offset?: Vec;
  readonly allowOverlap?: true;
  readonly decorative?: true;
}

export interface ConnectDrawOptions {
  readonly clock: ClockRef;
  readonly ease?: Ease;
}

export interface ConnectProps extends TransformProps {
  readonly fromSide?: ConnectSide;
  readonly toSide?: ConnectSide;
  readonly route?: ConnectRoute;
  readonly arrow?: ConnectArrow;
  readonly arrowSize?: number;
  readonly stroke?: StrokeProps;
  readonly draw?: ClockRef | ConnectDrawOptions;
  readonly label?: Prop<"content"> | ConnectLabelProps;
}

export type ConnectRef = LayerRef<"group"> & {
  readonly line: LayerRef<"path">;
  readonly arrowStart?: LayerRef<"path">;
  readonly arrowEnd?: LayerRef<"path">;
  readonly label?: LayerRef<"text">;
};

export interface CameraProps {
  readonly focus?: Prop<"offset">;
  readonly zoom?: Value<number>;
  readonly rotate?: Value<number>;
  readonly viewport?: Vec;
  readonly opacity?: Prop<"opacity">;
  readonly visible?: Prop<"visible">;
  readonly clip?: ClipProps;
  readonly bleed?: true;
}

export interface ImageProps extends TransformProps {
  readonly src: string;
  readonly size?: Prop<"size">;
}

export interface SpanOptions {
  readonly start?: number;
  readonly after?: ClockRef;
  readonly gap?: number;
  readonly duration: number;
  readonly parent?: Driver;
}

export interface FormatOptions {
  readonly step: number;
  readonly from?: number;
  readonly to?: number;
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
  readonly layer: LayerRef<"group">;
  group<T extends GroupMembers | void = void>(
    id: string,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  group<T extends GroupMembers | void = void>(
    id: string,
    props: GroupProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  rect(id: string, props?: RectProps): LayerRef<"rect">;
  ellipse(id: string, props?: EllipseProps): LayerRef<"ellipse">;
  path(id: string, props: PathProps): LayerRef<"path">;
  text(id: string, props: TextProps): LayerRef<"text">;
  image(id: string, props: ImageProps): LayerRef<"image">;
  box(id: string, props: BoxProps): BoxRef;
  badge(id: string, props: BoxProps): BoxRef;
  stack<T extends GroupMembers | void = void>(
    id: string,
    props: StackProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  grid<T extends GroupMembers | void = void>(
    id: string,
    props: GridProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  align(targets: ReadonlyArray<LayerRef>, options: AlignOptions): void;
  attach<L extends LayerRef>(
    target: L,
    anchor: LayerRef,
    options: AttachOptions,
  ): L;
  connect(
    id: string,
    from: LayerRef | Vec,
    to: LayerRef | Vec,
    props?: ConnectProps,
  ): ConnectRef;
  camera<T extends GroupMembers | void = void>(
    id: string,
    props: CameraProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  span(id: string, options: SpanOptions): ClockRef;
  stagger(id: string, options: StaggerOptions): ReadonlyArray<ClockRef>;
  loop(
    id: string,
    options: {
      readonly period: number;
      readonly phase?: number;
      readonly parent?: Driver;
    },
  ): ClockRef;
  choice<const V extends string>(
    id: string,
    values: ReadonlyArray<V>,
    options?: { readonly initial?: NoInfer<V> },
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

export interface SceneData<R = unknown> {
  readonly ir: SceneIR;
  readonly refs: R;
  readonly sources: Readonly<Record<string, Location>>;
  readonly checks?: ReadonlyArray<Check>;
}

export interface Scene<R = unknown> {
  readonly ir: SceneIR;
  readonly refs: R;
  readonly sources: Readonly<Record<string, Location>>;
  readonly checks: ReadonlyArray<Check>;
  layer(id: string): LayerRef;
}

class SceneNode {
  layer(this: SceneData, id: string): LayerRef {
    const found = Object.hasOwn(this.ir.layers, id)
      ? this.ir.layers[id]
      : undefined;
    if (found === undefined)
      throw new SceneError([
        { path: `layers.${id}`, message: `unknown layer ${id}` },
      ]);
    return freeze({ ref: "layer", id, kind: found.kind });
  }
}

Object.freeze(SceneNode.prototype);

export const isScene = (value: unknown): value is Scene =>
  value instanceof SceneNode;

export function mkScene<R>(data: SceneData<R>): Scene<R> {
  return freeze(
    Object.assign(Object.create(SceneNode.prototype), {
      ir: data.ir,
      refs: data.refs,
      sources: data.sources,
      checks: data.checks ?? [],
    }),
  );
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
  readonly stroke: {
    readonly width: number;
    readonly color: Color;
    readonly trim: Vec;
    readonly cap: StrokeCap;
    readonly join: StrokeJoin;
    readonly dash: ReadonlyArray<number>;
  };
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
  );

export interface Summary {
  readonly ok: boolean;
  readonly pass: number;
  readonly fail: number;
}

export interface Report extends Summary {
  readonly outcomes: ReadonlyArray<Outcome>;
}

export interface Capabilities {
  readonly animated: boolean;
  readonly interactive: boolean;
  readonly loops: boolean;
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
