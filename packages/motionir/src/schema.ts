import { Result, Schema, SchemaIssue } from "effect";
import { freeze } from "./build.ts";
import type { Binding, SceneIR } from "./ir.ts";
import { SceneError, type Issue } from "./types.ts";
import { validateIR } from "./validate.ts";

export type { Issue };

const Vec = Schema.Tuple([Schema.Finite, Schema.Finite]);
const Color = Schema.Tuple([
  Schema.Finite,
  Schema.Finite,
  Schema.Finite,
  Schema.Finite,
]);
const PaintStop = Schema.Tuple([Schema.Finite, Color]);

const Paint = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("solid"), color: Color }),
  Schema.Struct({
    kind: Schema.Literal("linear"),
    from: Vec,
    to: Vec,
    stops: Schema.Array(PaintStop),
  }),
  Schema.Struct({
    kind: Schema.Literal("radial"),
    center: Vec,
    radius: Schema.Finite,
    stops: Schema.Array(PaintStop),
  }),
  Schema.Struct({
    kind: Schema.Literal("conic"),
    center: Vec,
    angle: Schema.Finite,
    stops: Schema.Array(PaintStop),
  }),
]);

const PathSeg = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("move"), to: Vec }),
  Schema.Struct({ kind: Schema.Literal("line"), to: Vec }),
  Schema.Struct({ kind: Schema.Literal("cubic"), c1: Vec, c2: Vec, to: Vec }),
  Schema.Struct({ kind: Schema.Literal("close") }),
]);

const ClipShape = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("rect") }),
  Schema.Struct({ kind: Schema.Literal("ellipse") }),
  Schema.Struct({
    kind: Schema.Literal("path"),
    segments: Schema.Array(PathSeg),
  }),
]);

const Ease = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("linear") }),
  Schema.Struct({ kind: Schema.Literal("step") }),
  Schema.Struct({
    kind: Schema.Literal("cubic"),
    x1: Schema.Finite,
    y1: Schema.Finite,
    x2: Schema.Finite,
    y2: Schema.Finite,
  }),
]);

const bindingOf = <T, E>(
  value: Schema.Codec<T, E>,
): Schema.Codec<Binding<T>> => {
  const self: Schema.Codec<Binding<T>> = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("const"), value }),
    Schema.Struct({
      kind: Schema.Literal("keyframes"),
      clock: Schema.String,
      keyframes: Schema.Array(
        Schema.Struct({ at: Schema.Finite, value, ease: Ease }),
      ),
    }),
    Schema.Struct({
      kind: Schema.Literal("match"),
      param: Schema.String,
      cases: Schema.Record(
        Schema.String,
        Schema.suspend((): Schema.Codec<Binding<T>> => self),
      ),
      default: Schema.optionalKey(
        Schema.suspend((): Schema.Codec<Binding<T>> => self),
      ),
    }),
  ]) as Schema.Codec<Binding<T>>;
  return self;
};

const Layer = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("group"),
    children: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("clip"),
    shape: ClipShape,
    children: Schema.Array(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal("rect") }),
  Schema.Struct({ kind: Schema.Literal("ellipse") }),
  Schema.Struct({
    kind: Schema.Literal("path"),
    segments: Schema.Array(PathSeg),
  }),
  Schema.Struct({
    kind: Schema.Literal("text"),
    font: Schema.String,
    fontSize: Schema.Finite,
    weight: Schema.Finite,
    metrics: Schema.optionalKey(Schema.Record(Schema.String, Vec)),
  }),
  Schema.Struct({ kind: Schema.Literal("image"), src: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("hole") }),
]);

const Bindings = Schema.Struct({
  offset: Schema.optionalKey(bindingOf(Vec)),
  rotate: Schema.optionalKey(bindingOf(Schema.Finite)),
  scale: Schema.optionalKey(bindingOf(Vec)),
  opacity: Schema.optionalKey(bindingOf(Schema.Finite)),
  size: Schema.optionalKey(bindingOf(Vec)),
  fill: Schema.optionalKey(bindingOf(Paint)),
  radius: Schema.optionalKey(bindingOf(Schema.Finite)),
  strokeWidth: Schema.optionalKey(bindingOf(Schema.Finite)),
  strokeColor: Schema.optionalKey(bindingOf(Color)),
  visible: Schema.optionalKey(bindingOf(Schema.Boolean)),
  content: Schema.optionalKey(bindingOf(Schema.String)),
});

const Clock = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("span"),
    parent: Schema.String,
    start: Schema.Finite,
    duration: Schema.Finite,
  }),
  Schema.Struct({
    kind: Schema.Literal("loop"),
    parent: Schema.String,
    period: Schema.Finite,
  }),
]);

const Param = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choice"),
    values: Schema.Array(Schema.String),
    initial: Schema.String,
    transition: Schema.Finite,
    ease: Ease,
  }),
  Schema.Struct({
    kind: Schema.Literal("range"),
    min: Schema.Finite,
    max: Schema.Finite,
    initial: Schema.Finite,
  }),
]);

export const SceneIRSchema = Schema.Struct({
  size: Vec,
  duration: Schema.Finite,
  root: Schema.String,
  layers: Schema.Record(Schema.String, Layer),
  bindings: Schema.Record(Schema.String, Bindings),
  clocks: Schema.Record(Schema.String, Clock),
  params: Schema.Record(Schema.String, Param),
});

const pathOf = (
  path: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>,
): string =>
  path
    .map((each) => String(typeof each === "object" ? each.key : each))
    .join(".");

const toIssues = (issue: SchemaIssue.Issue): ReadonlyArray<Issue> =>
  SchemaIssue.makeFormatterStandardSchemaV1()(issue).issues.map(
    ({ path = [], message }) => ({ path: pathOf(path), message }),
  );

export function decodeIR(input: unknown): SceneIR {
  const decoded = Schema.decodeUnknownResult(SceneIRSchema)(input, {
    errors: "all",
  });
  if (Result.isFailure(decoded))
    throw new SceneError(toIssues(decoded.failure.issue));
  const ir = decoded.success as unknown as SceneIR;
  const issues = validateIR(ir);
  if (issues.length > 0) throw new SceneError(issues);
  return freeze(ir);
}
