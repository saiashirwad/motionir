import { Result, Schema, SchemaIssue, SchemaTransformation } from "effect";
import {
  channels,
  isBool,
  isNum,
  isPredicate,
  mkBool,
  mkNum,
  mkRule,
  type Bool,
  type BoolData,
  type Channel,
  type Num,
  type NumData,
  type Predicate,
  type Rule,
  type RuleData,
} from "./ast.ts";
import { freeze } from "./build.ts";
import type { Binding, Continuous, Event, Location, SceneIR } from "./ir.ts";
import {
  SceneError,
  type Check,
  type Counterexample,
  type Interval,
  type Issue,
  type Outcome,
} from "./types.ts";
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

export { Color as ColorSchema, Paint as PaintSchema };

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

type Plain<T> = T extends Num
  ? PlainOf<NumData>
  : T extends Rule
    ? PlainOf<RuleData>
    : T extends Bool
      ? PlainOf<BoolData>
      : T extends ReadonlyArray<infer U>
        ? ReadonlyArray<Plain<U>>
        : T;

type PlainOf<D> = D extends unknown
  ? { readonly [K in keyof D]: Plain<D[K]> }
  : never;

export type NumJson = PlainOf<NumData>;
export type PredicateJson = PlainOf<BoolData | RuleData>;

const withOps = <D, T extends D, E>(
  data: Schema.Codec<D, E>,
  is: (value: unknown) => value is T,
  make: (data: D) => T,
): Schema.Codec<T, E> =>
  data.pipe(
    Schema.decodeTo(
      Schema.declare(is),
      SchemaTransformation.transform({
        decode: make,
        encode: (value): D => value,
      }),
    ),
  );

const Layers = Schema.Array(Schema.String);

const NumSchemaData: Schema.Codec<NumData, NumJson> = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("lit"), value: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("time") }),
  Schema.Struct({
    kind: Schema.Literal("prop"),
    layer: Schema.String,
    channel: Schema.Literals(Object.keys(channels) as ReadonlyArray<Channel>),
  }),
  Schema.Struct({
    kind: Schema.Literal("edge"),
    layer: Schema.String,
    side: Schema.Literals(["left", "top", "right", "bottom"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("world"),
    layer: Schema.String,
    field: Schema.Literals(["opacity", "scaleX", "scaleY"]),
  }),
  Schema.Struct({ kind: Schema.Literal("chars"), layer: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("clock"), id: Schema.String }),
  Schema.Struct({
    kind: Schema.Literals(["add", "sub", "mul", "min", "max"]),
    a: Schema.suspend(() => NumSchema),
    b: Schema.suspend(() => NumSchema),
  }),
  Schema.Struct({
    kind: Schema.Literals(["neg", "abs", "sq"]),
    a: Schema.suspend(() => NumSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("pick"),
    if: Schema.suspend(() => BoolSchema),
    then: Schema.suspend(() => NumSchema),
    else: Schema.suspend(() => NumSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("delay"),
    by: Schema.Finite,
    of: Schema.suspend(() => NumSchema),
  }),
]);

const BoolSchemaData: Schema.Codec<BoolData, PlainOf<BoolData>> = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("const"), value: Schema.Boolean }),
  Schema.Struct({
    kind: Schema.Literal("ge"),
    a: Schema.suspend(() => NumSchema),
    b: Schema.suspend(() => NumSchema),
    slack: Schema.Finite,
  }),
  Schema.Struct({
    kind: Schema.Literals(["shown", "has"]),
    layer: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("is"),
    param: Schema.String,
    values: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("content"),
    layer: Schema.String,
    values: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("contrast"),
    text: Schema.String,
    background: Schema.optionalKey(Schema.String),
    min: Schema.Finite,
    slack: Schema.Finite,
  }),
  Schema.Struct({
    kind: Schema.Literals(["and", "or"]),
    of: Schema.Array(Schema.suspend(() => BoolSchema)),
  }),
  Schema.Struct({
    kind: Schema.Literal("not"),
    of: Schema.suspend(() => BoolSchema),
  }),
]);

const continuous: ReadonlyArray<Continuous> = [
  ...new Set(Object.values(channels).map(([property]) => property)),
];

const RuleSchemaData: Schema.Codec<RuleData, PlainOf<RuleData>> = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("apart"), layers: Layers }),
  Schema.Struct({
    kind: Schema.Literal("inside"),
    layer: Schema.String,
    container: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal("onStage"), layer: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("within"),
    layer: Schema.String,
    property: Schema.Literals(continuous),
    min: Schema.Array(Schema.Finite),
    max: Schema.Array(Schema.Finite),
  }),
  Schema.Struct({
    kind: Schema.Literal("legible"),
    layers: Schema.optionalKey(Layers),
    background: Schema.optionalKey(Schema.String),
    minContrast: Schema.Finite,
  }),
  Schema.Struct({ kind: Schema.Literal("readableSize"), min: Schema.Finite }),
  Schema.Struct({
    kind: Schema.Literal("speedLimit"),
    layer: Schema.String,
    max: Schema.Finite,
    over: Schema.Finite,
  }),
  Schema.Struct({
    kind: Schema.Literals(["ruleAnd", "ruleOr"]),
    of: Schema.Array(Schema.suspend(() => PredicateSchema)),
  }),
  Schema.Struct({
    kind: Schema.Literal("ruleNot"),
    of: Schema.suspend(() => PredicateSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("ruleImplies"),
    when: Schema.suspend(() => PredicateSchema),
    then: Schema.suspend(() => PredicateSchema),
  }),
]);

export const NumSchema: Schema.Codec<Num, NumJson> = withOps(
  NumSchemaData,
  isNum,
  mkNum,
);

const BoolSchema: Schema.Codec<Bool, PlainOf<BoolData>> = withOps(
  BoolSchemaData,
  (value): value is Bool => isPredicate(value) && isBool(value),
  mkBool,
);

const RuleSchema: Schema.Codec<Rule, PlainOf<RuleData>> = withOps(
  RuleSchemaData,
  (value): value is Rule => isPredicate(value) && !isBool(value),
  mkRule,
);

export const PredicateSchema: Schema.Codec<Predicate, PredicateJson> =
  Schema.Union([BoolSchema, RuleSchema]);

const Severity = Schema.Literals(["error", "warning"]);

export const LocationSchema: Schema.Codec<Location> = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
});

export const SceneSchema = Schema.Struct({
  ir: SceneIRSchema,
  refs: Schema.Unknown,
  sources: Schema.Record(Schema.String, LocationSchema),
});

const CheckStruct = Schema.Struct({
  label: Schema.String,
  severity: Severity,
  holds: PredicateSchema,
  source: Schema.optionalKey(LocationSchema),
});

export const CheckSchema: Schema.Codec<Check, typeof CheckStruct.Encoded> =
  CheckStruct;

export const EventSchema: Schema.Codec<Event> = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choose"),
    at: Schema.Finite,
    param: Schema.String,
    value: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("set"),
    at: Schema.Finite,
    param: Schema.String,
    value: Schema.Finite,
  }),
]);

export const ParamsSchema = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Finite]),
);

export const TraceSchema = Schema.Struct({
  time: Schema.Finite,
  params: ParamsSchema,
  events: Schema.Array(EventSchema),
});

export const IntervalSchema: Schema.Codec<Interval> = Schema.Struct({
  from: Schema.Finite,
  to: Schema.Finite,
});

export const CounterexampleSchema: Schema.Codec<Counterexample> = Schema.Struct(
  {
    trace: TraceSchema,
    during: Schema.Array(IntervalSchema),
    precision: Schema.Finite,
  },
);

const head = {
  label: Schema.String,
  kind: Schema.Literals([
    "apart",
    "inside",
    "onStage",
    "within",
    "legible",
    "readableSize",
    "speedLimit",
    "predicate",
  ]),
  severity: Severity,
  layers: Layers,
  check: CheckSchema,
  ms: Schema.Finite,
};

export const OutcomeSchema = Schema.Union([
  Schema.Struct({
    ...head,
    status: Schema.Literal("pass"),
    scope: Schema.Literals(["all", "bounded"]),
    overlap: Schema.optionalKey(Schema.Finite),
  }),
  Schema.Struct({
    ...head,
    status: Schema.Literal("fail"),
    message: Schema.String,
    data: Schema.optionalKey(Schema.Unknown),
    counterexample: Schema.optionalKey(CounterexampleSchema),
  }),
  Schema.Struct({
    ...head,
    status: Schema.Literal("unknown"),
    message: Schema.String,
  }),
]) satisfies Schema.Codec<Outcome, unknown>;

export const EmitReportSchema = Schema.Struct({
  target: Schema.String,
  duration: Schema.Finite,
  size: Vec,
  capabilities: Schema.Struct({
    animated: Schema.Boolean,
    interactive: Schema.Boolean,
    loops: Schema.Boolean,
    holes: Schema.Boolean,
    images: Schema.Boolean,
  }),
  counts: Schema.Struct({
    native: Schema.Int,
    baked: Schema.Int,
    approximated: Schema.Int,
    dropped: Schema.Int,
  }),
  notes: Schema.Array(
    Schema.Struct({
      feature: Schema.String,
      handling: Schema.Literals(["native", "baked", "approximated", "dropped"]),
      layer: Schema.optionalKey(Schema.String),
      property: Schema.optionalKey(Schema.String),
      detail: Schema.String,
    }),
  ),
  ok: Schema.Boolean,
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
