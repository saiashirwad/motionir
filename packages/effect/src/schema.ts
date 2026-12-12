import { Effect, flow, Record, Schema, SchemaTransformation } from "effect";
import {
  channels,
  freeze,
  isBool,
  isNum,
  isPredicate,
  isScene,
  mkBool,
  mkNum,
  mkRule,
  mkScene,
  properties,
  validateIR,
  type Bool,
  type BoolData,
  type Channel,
  type Num,
  type NumData,
  type Predicate,
  type Rule,
  type RuleData,
} from "motionir/ir";
import type {
  Binding,
  Bindings,
  ClipShape,
  Clock,
  Color,
  Continuous,
  Ease,
  Issue,
  Layer,
  Location,
  Paint,
  Param,
  PathSeg,
  Scene,
  SceneIR,
  StrokeStyle,
  Trace,
  Vec,
} from "motionir";
import type { Check, Counterexample, Interval, Outcome } from "motionir/check";
import type { EmitReport } from "motionir/target";

const Vec: Schema.Codec<Vec> = Schema.Tuple([Schema.Finite, Schema.Finite]);
const Color: Schema.Codec<Color> = Schema.Tuple([
  Schema.Finite,
  Schema.Finite,
  Schema.Finite,
  Schema.Finite,
]);
const PaintStop = Schema.Tuple([Schema.Finite, Color]);

const Paint: Schema.Codec<Paint> = Schema.Union([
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

const PathSeg: Schema.Codec<PathSeg> = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("move"), to: Vec }),
  Schema.Struct({ kind: Schema.Literal("line"), to: Vec }),
  Schema.Struct({ kind: Schema.Literal("cubic"), c1: Vec, c2: Vec, to: Vec }),
  Schema.Struct({ kind: Schema.Literal("close") }),
]);

const ClipShape: Schema.Codec<ClipShape> = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("rect") }),
  Schema.Struct({ kind: Schema.Literal("ellipse") }),
  Schema.Struct({
    kind: Schema.Literal("path"),
    segments: Schema.Array(PathSeg),
  }),
]);

const Ease: Schema.Codec<Ease> = Schema.Union([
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

const NumberBinding: Schema.Codec<Binding<number>> = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("const"), value: Schema.Finite }),
  Schema.Struct({
    kind: Schema.Literal("keyframes"),
    clock: Schema.String,
    keyframes: Schema.Array(
      Schema.Struct({ at: Schema.Finite, value: Schema.Finite, ease: Ease }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("match"),
    param: Schema.String,
    cases: Schema.Record(
      Schema.String,
      Schema.suspend((): Schema.Codec<Binding<number>> => NumberBinding),
    ),
    default: Schema.optionalKey(
      Schema.suspend((): Schema.Codec<Binding<number>> => NumberBinding),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("add"),
    terms: Schema.Array(
      Schema.suspend((): Schema.Codec<Binding<number>> => NumberBinding),
    ),
  }),
]);

const VecBinding: Schema.Codec<Binding<Vec>> = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("const"), value: Vec }),
  Schema.Struct({
    kind: Schema.Literal("keyframes"),
    clock: Schema.String,
    keyframes: Schema.Array(
      Schema.Struct({ at: Schema.Finite, value: Vec, ease: Ease }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("match"),
    param: Schema.String,
    cases: Schema.Record(
      Schema.String,
      Schema.suspend((): Schema.Codec<Binding<Vec>> => VecBinding),
    ),
    default: Schema.optionalKey(
      Schema.suspend((): Schema.Codec<Binding<Vec>> => VecBinding),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("vec"),
    x: NumberBinding,
    y: NumberBinding,
  }),
  Schema.Struct({
    kind: Schema.Literal("add"),
    terms: Schema.Array(
      Schema.suspend((): Schema.Codec<Binding<Vec>> => VecBinding),
    ),
  }),
]);

const StrokeStyleSchema: Schema.Codec<StrokeStyle> = Schema.Struct({
  cap: Schema.optionalKey(Schema.Literals(["butt", "round", "square"])),
  join: Schema.optionalKey(Schema.Literals(["miter", "round", "bevel"])),
  dash: Schema.optionalKey(Schema.Array(Schema.Finite)),
});

const FlagTrue = Schema.optionalKey(Schema.Literal(true));

const Layer: Schema.Codec<Layer> = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("group"),
    children: Schema.Array(Schema.String),
    clip: Schema.optionalKey(ClipShape),
    bleed: FlagTrue,
  }),
  Schema.Struct({
    kind: Schema.Literal("rect"),
    stroke: Schema.optionalKey(StrokeStyleSchema),
    bleed: FlagTrue,
  }),
  Schema.Struct({
    kind: Schema.Literal("ellipse"),
    stroke: Schema.optionalKey(StrokeStyleSchema),
    bleed: FlagTrue,
  }),
  Schema.Struct({
    kind: Schema.Literal("path"),
    stroke: Schema.optionalKey(StrokeStyleSchema),
    bleed: FlagTrue,
  }),
  Schema.Struct({
    kind: Schema.Literal("text"),
    font: Schema.String,
    fontSize: Schema.Finite,
    weight: Schema.Finite,
    anchor: Schema.Literals(["start", "middle", "end"]),
    baseline: Schema.Finite,
    metrics: Schema.Record(
      Schema.String,
      Schema.Struct({ min: Vec, max: Vec }),
    ),
    allowOverlap: FlagTrue,
    decorative: FlagTrue,
    bleed: FlagTrue,
  }),
  Schema.Struct({
    kind: Schema.Literal("image"),
    src: Schema.String,
    bleed: FlagTrue,
  }),
]);

const Bindings: Schema.Codec<Bindings> = Schema.Struct({
  offset: Schema.optionalKey(VecBinding),
  pivot: Schema.optionalKey(VecBinding),
  rotate: Schema.optionalKey(NumberBinding),
  scale: Schema.optionalKey(VecBinding),
  opacity: Schema.optionalKey(NumberBinding),
  size: Schema.optionalKey(VecBinding),
  fill: Schema.optionalKey(bindingOf(Paint)),
  radius: Schema.optionalKey(NumberBinding),
  strokeWidth: Schema.optionalKey(NumberBinding),
  strokeColor: Schema.optionalKey(bindingOf(Color)),
  strokeTrim: Schema.optionalKey(VecBinding),
  visible: Schema.optionalKey(bindingOf(Schema.Boolean)),
  content: Schema.optionalKey(bindingOf(Schema.String)),
  segments: Schema.optionalKey(bindingOf(Schema.Array(PathSeg))),
});

const Clock: Schema.Codec<Clock> = Schema.Union([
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
    phase: Schema.optionalKey(Schema.Finite),
  }),
]);

const Param: Schema.Codec<Param> = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choice"),
    values: Schema.Array(Schema.String),
    initial: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("range"),
    min: Schema.Finite,
    max: Schema.Finite,
    initial: Schema.Finite,
  }),
]);

export const SceneIRSchema: Schema.Codec<SceneIR> = Schema.Struct({
  size: Vec,
  duration: Schema.Finite,
  root: Schema.String,
  layers: Schema.Record(Schema.String, Layer),
  bindings: Schema.Record(Schema.String, Bindings),
  clocks: Schema.Record(Schema.String, Clock),
  params: Schema.Record(Schema.String, Param),
}).check(
  Schema.makeFilter((ir) =>
    validateIR(ir).map(({ path, message }) => ({
      path: path.split("."),
      issue: message,
    })),
  ),
);

export const decodeIR = flow(
  Schema.decodeUnknownEffect(SceneIRSchema, { errors: "all" }),
  Effect.map(freeze),
);

export const FontAssetSchema = Schema.Struct({
  family: Schema.String,
  weight: Schema.Finite,
  src: Schema.String,
});

export const SerializedSceneSchema = Schema.Struct({
  ir: SceneIRSchema,
  fonts: Schema.optionalKey(Schema.Array(FontAssetSchema)),
});

export const decodeSerializedScene = flow(
  Schema.decodeUnknownEffect(SerializedSceneSchema, { errors: "all" }),
  Effect.map(freeze),
);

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

const continuous = properties.filter(
  (property): property is Continuous =>
    property !== "visible" && property !== "content",
);

const RuleSchemaData: Schema.Codec<RuleData, PlainOf<RuleData>> = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("apart"), layers: Layers }),
  Schema.Struct({
    kind: Schema.Literal("inside"),
    layer: Schema.String,
    container: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("fits"),
    layer: Schema.String,
    box: Schema.String,
    padding: Vec,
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
  Schema.Struct({
    kind: Schema.Literal("readableSize"),
    min: Schema.Finite,
    layers: Schema.optionalKey(Layers),
  }),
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

export const IssueSchema: Schema.Codec<Issue> = Schema.Struct({
  path: Schema.String,
  message: Schema.String,
});

export const LocationSchema: Schema.Codec<Location> = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
});

const CheckStruct = Schema.Struct({
  label: Schema.String,
  severity: Severity,
  holds: PredicateSchema,
  source: Schema.optionalKey(LocationSchema),
});

export const CheckSchema: Schema.Codec<Check, typeof CheckStruct.Encoded> =
  CheckStruct;

const SceneStruct = Schema.Struct({
  ir: SceneIRSchema,
  refs: Schema.Unknown,
  sources: Schema.Record(Schema.String, LocationSchema),
  checks: Schema.optionalKey(Schema.Array(CheckSchema)),
});

export const SceneSchema: Schema.Codec<Scene, typeof SceneStruct.Encoded> =
  withOps(SceneStruct, isScene, mkScene);

export const sceneModule = (
  exported: Readonly<Record<string, unknown>>,
): Record<string, Scene> =>
  Record.map(Record.filter(exported, Schema.is(SceneStruct)), (value) =>
    isScene(value) ? value : mkScene(value),
  );

export const ParamsSchema: Schema.Codec<Trace["params"]> = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Finite]),
);

export const TraceSchema: Schema.Codec<Trace> = Schema.Struct({
  time: Schema.Finite,
  params: ParamsSchema,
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
    "fits",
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
};

const OutcomeUnion = Schema.Union([
  Schema.Struct({ ...head, status: Schema.Literal("pass") }),
  Schema.Struct({
    ...head,
    status: Schema.Literal("fail"),
    message: Schema.String,
    data: Schema.optionalKey(Schema.Unknown),
    counterexample: CounterexampleSchema,
  }),
]);

export const OutcomeSchema: Schema.Codec<Outcome, typeof OutcomeUnion.Encoded> =
  OutcomeUnion;

export const TimedSchema = Schema.Struct({
  outcome: OutcomeSchema,
  ms: Schema.Finite,
});
export type Timed = typeof TimedSchema.Type;

export const EmitReportSchema: Schema.Codec<EmitReport> = Schema.Struct({
  target: Schema.String,
  duration: Schema.Finite,
  size: Vec,
  capabilities: Schema.Struct({
    animated: Schema.Boolean,
    interactive: Schema.Boolean,
    loops: Schema.Boolean,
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
      property: Schema.optionalKey(Schema.Literals(properties)),
      detail: Schema.String,
    }),
  ),
  ok: Schema.Boolean,
});
