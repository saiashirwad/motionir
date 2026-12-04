import type { Binding, Color, Ease, Location, NodeKind, Property, SceneIR, Trace, Values, Vec } from "./ir.ts";
import type { CheckSpec } from "./rules.ts";

export type { CheckSpec };

export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export interface Box {
  readonly min: Vec;
  readonly max: Vec;
}

export interface NodeRef<K extends NodeKind = NodeKind> {
  readonly ref: "node";
  readonly id: string;
  readonly kind: K;
}

export interface ClockRef {
  readonly ref: "clock";
  readonly id: string;
}

export interface RangeRef {
  readonly ref: "range";
  readonly id: string;
  readonly min: number;
  readonly max: number;
}

export type Value<T> = T | Binding<T>;

export interface ChoiceRef<V extends string = string> {
  readonly ref: "choice";
  readonly id: string;
  readonly values: ReadonlyArray<V>;
  match<const T>(cases: { readonly [K in V]?: Value<T> }, options?: { readonly default?: Value<T> }): Binding<T>;
  is(...values: ReadonlyArray<V>): Binding<boolean>;
}

export type Driver = ClockRef | RangeRef;

export interface Start {
  readonly after: ClockRef;
  readonly gap?: number;
}

export type Prop<P extends Property> = Value<Values[P]>;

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

export interface RectProps extends ShapeProps {
  readonly radius?: Prop<"radius">;
}

export type EllipseProps = ShapeProps;

export interface PathProps extends ShapeProps {
  readonly points: ReadonlyArray<Vec>;
  readonly closed?: boolean;
}

export interface TextProps extends TransformProps {
  readonly content: Prop<"content">;
  readonly size?: Prop<"size">;
  readonly fill?: Prop<"fill">;
  readonly font?: string;
  readonly fontSize?: number;
  readonly weight?: number;
}

export interface ImageProps extends TransformProps {
  readonly src: string;
  readonly size?: Prop<"size">;
}

export interface HoleProps extends TransformProps {
  readonly size?: Prop<"size">;
}

export type GroupResult<T> = [T] extends [void] ? NodeRef<"group"> : T;

export type Severity = "error" | "warning";

export interface Interval {
  readonly from: number;
  readonly to: number;
}

export interface Violation {
  readonly message: string;
  readonly nodes?: ReadonlyArray<string>;
  readonly data?: unknown;
}

export interface Check {
  readonly label: string;
  readonly severity: Severity;
  readonly spec: CheckSpec;
}

export interface Scope {
  readonly node: NodeRef<"group">;
  group<T = void>(id: string, body: (g: Scope) => T, props?: GroupProps): GroupResult<T>;
  rect(id: string, props?: RectProps): NodeRef<"rect">;
  ellipse(id: string, props?: EllipseProps): NodeRef<"ellipse">;
  path(id: string, props: PathProps): NodeRef<"path">;
  text(id: string, props: TextProps): NodeRef<"text">;
  image(id: string, props: ImageProps): NodeRef<"image">;
  hole(id: string, props?: HoleProps): NodeRef<"hole">;
  span(id: string, options: { readonly start?: number | Start; readonly duration: number; readonly parent?: Driver }): ClockRef;
  stagger(
    id: string,
    options: { readonly count: number; readonly start?: number | Start; readonly duration: number; readonly step: number; readonly parent?: Driver },
  ): ReadonlyArray<ClockRef>;
  loop(id: string, options: { readonly period: number; readonly parent?: Driver }): ClockRef;
  choice<const V extends string>(
    id: string,
    values: ReadonlyArray<V>,
    options?: { readonly initial?: NoInfer<V>; readonly transition?: number; readonly ease?: Ease },
  ): ChoiceRef<V>;
  range(id: string, options: { readonly min: number; readonly max: number; readonly initial?: number }): RangeRef;
  check(label: string, spec: CheckSpec, options?: { readonly severity?: Severity }): void;
}

export interface Scene<R = unknown> {
  readonly ir: SceneIR;
  readonly refs: R;
  readonly sources: Readonly<Record<string, Location>>;
  readonly checks: ReadonlyArray<Check>;
}

export type NodeLike = NodeRef | string;
export type ClockLike = ClockRef | RangeRef | string;
export type InputLike = ChoiceRef | RangeRef | string;

export interface NodeState {
  readonly id: string;
  readonly kind: NodeKind;
  readonly local: Matrix;
  readonly world: Matrix;
  readonly bounds: Box | undefined;
  readonly localOpacity: number;
  readonly opacity: number;
  readonly visible: boolean;
  readonly size: Vec;
  readonly fill: Color;
  readonly radius: number;
  readonly stroke: { readonly width: number; readonly color: Color };
  readonly content: string | undefined;
}

export interface Frame {
  readonly scene: SceneIR;
  readonly time: number;
  readonly trace: Trace;
  node(id: NodeLike): NodeState;
  bounds(id: NodeLike): Box | undefined;
  opacity(id: NodeLike): number;
  visible(id: NodeLike): boolean;
  value<P extends Property>(id: NodeLike, property: P): Values[P];
  clock(id: ClockLike): number;
  input<V extends string>(id: ChoiceRef<V>): V;
  input(id: RangeRef): number;
  input(id: string): string | number;
  overlaps(a: NodeLike, b: NodeLike): boolean;
  hit(point: Vec): string | undefined;
  shift(dt: number): Frame;
}

export type FrameInput =
  | number
  | Trace
  | {
      readonly time?: number;
      readonly inputs?: Readonly<Record<string, string | number>>;
      readonly events?: Trace["events"];
    };

export interface Piece<T> {
  readonly from: number;
  readonly to: number;
  readonly start: T;
  readonly end: T;
}

export interface Curve<T> {
  readonly exact: boolean;
  readonly pieces: ReadonlyArray<Piece<T>>;
}

export interface Counterexample {
  readonly trace: Trace;
  readonly during: ReadonlyArray<Interval>;
  readonly precision: number;
}

export type Guarantee = "proved" | "sampled";

export type Coverage = "all" | "bounded";

export interface Head {
  readonly label: string;
  readonly kind: CheckSpec["kind"];
  readonly severity: Severity;
  readonly nodes: ReadonlyArray<string>;
}

export type Outcome = Head &
  (
    | { readonly status: "pass"; readonly guarantee: Guarantee; readonly scope: Coverage; readonly overlap?: number }
    | {
        readonly status: "fail";
        readonly guarantee: Guarantee;
        readonly message: string;
        readonly data?: unknown;
        readonly counterexample?: Counterexample;
      }
    | { readonly status: "unknown"; readonly message: string }
  );

export interface Report {
  readonly ok: boolean;
  readonly proved: boolean;
  readonly outcomes: ReadonlyArray<Outcome>;
}

export interface Capabilities {
  readonly animated: boolean;
  readonly interactive: boolean;
  readonly loops: boolean;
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
