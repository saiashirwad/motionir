import { Schema, Struct } from "effect";

export const timeline = "time";

export const Id = Schema.String;
export const NodeId = Id.annotate({ reference: "node" });
export const ClockId = Schema.String;
export const InputId = Schema.String;
export const Seconds = Schema.Finite;
export const Vec = Schema.Tuple([Schema.Finite, Schema.Finite]);
export const Color = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]);

export type Id = typeof Id.Type;
export type ClockId = typeof ClockId.Type;
export type InputId = typeof InputId.Type;
export type Seconds = typeof Seconds.Type;
export type Vec = readonly [x: number, y: number];
export type Color = readonly [r: number, g: number, b: number, a: number];

const Duration = Seconds.check(Schema.isGreaterThanOrEqualTo(0));
const Size = Schema.Tuple([Schema.Finite.check(Schema.isGreaterThan(0)), Schema.Finite.check(Schema.isGreaterThan(0))]);

export const Stroke = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("none") }),
  Schema.Struct({ kind: Schema.Literal("solid"), color: Color, width: Schema.Finite }),
]);
export type Stroke = typeof Stroke.Type;

export const Node = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("group"), children: Schema.Array(NodeId) }),
  Schema.Struct({ kind: Schema.Literal("rect"), radius: Schema.Finite, stroke: Stroke }),
  Schema.Struct({ kind: Schema.Literal("ellipse"), stroke: Stroke }),
  Schema.Struct({ kind: Schema.Literal("path"), points: Schema.Array(Vec), closed: Schema.Boolean, stroke: Stroke }),
  Schema.Struct({ kind: Schema.Literal("text"), content: Schema.String, font: Schema.String, fontSize: Schema.Finite, weight: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("image"), src: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("hole") }),
]);
export type Node = typeof Node.Type;

export const Clock = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("span"), parent: ClockId, start: Seconds, duration: Duration }),
  Schema.Struct({ kind: Schema.Literal("loop"), parent: ClockId, period: Seconds }),
  Schema.Struct({ kind: Schema.Literal("input"), input: InputId }),
]);
export type Clock = typeof Clock.Type;

export const Animatable = Schema.Struct({
  offset: Vec,
  rotate: Schema.Finite,
  scale: Vec,
  opacity: Schema.Finite,
  size: Vec,
  fill: Color,
});
export type Animatable = typeof Animatable.Type;

export const Property = Schema.Literals(["offset", "rotate", "scale", "opacity", "size", "fill"]);
export type Property = typeof Property.Type;

export const Ease = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("linear") }),
  Schema.Struct({ kind: Schema.Literal("step") }),
  Schema.Struct({ kind: Schema.Literal("cubic"), x1: Schema.Finite, y1: Schema.Finite, x2: Schema.Finite, y2: Schema.Finite }),
]);
export type Ease = typeof Ease.Type;

export interface Key<T> {
  readonly at: number;
  readonly value: T;
  readonly ease: Ease;
}

export interface Track<P extends Property> {
  readonly clock: ClockId;
  readonly keys: ReadonlyArray<Key<Animatable[P]>>;
}

export const Key = <S extends Schema.Top>(value: S) => Schema.Struct({ at: Schema.Finite, value, ease: Ease });

export const Track = <S extends Schema.Top>(value: S) => Schema.Struct({ clock: ClockId, keys: Schema.Array(Key(value)) });

export const Tracks: Schema.Codec<Tracks> = Schema.Record(
  NodeId,
  Schema.Struct({
    offset: Schema.optionalKey(Track(Vec)),
    rotate: Schema.optionalKey(Track(Schema.Finite)),
    scale: Schema.optionalKey(Track(Vec)),
    opacity: Schema.optionalKey(Track(Schema.Finite)),
    size: Schema.optionalKey(Track(Vec)),
    fill: Schema.optionalKey(Track(Color)),
  }),
);
export type Tracks = Readonly<Record<Id, { readonly [P in Property]?: Track<P> }>>;

export const Pose: Schema.Codec<Pose> = Animatable.mapFields(Struct.map(Schema.optionalKey));
export type Pose = { readonly [P in Property]?: Animatable[P] };

export const Choice = Schema.Struct({ transition: Duration, set: Schema.Record(NodeId, Pose) });
export type Choice = typeof Choice.Type;

export const Input = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("choice"), initial: Schema.String, values: Schema.Record(Schema.String, Choice) }),
  Schema.Struct({ kind: Schema.Literal("range"), initial: Schema.Finite, min: Schema.Finite, max: Schema.Finite }),
]);
export type Input = typeof Input.Type;

export const Event = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("choose"), at: Seconds, input: InputId, value: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("set"), at: Seconds, input: InputId, value: Schema.Finite }),
]);
export type Event = typeof Event.Type;

export const Trace = Schema.Struct({ time: Seconds, events: Schema.Array(Event) });
export type Trace = typeof Trace.Type;

export const Subject = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("motion") }),
  Schema.Struct({ kind: Schema.Literal("node"), node: NodeId }),
  Schema.Struct({ kind: Schema.Literal("property"), node: NodeId, property: Property }),
  Schema.Struct({ kind: Schema.Literal("clock"), clock: ClockId }),
  Schema.Struct({ kind: Schema.Literal("input"), input: InputId }),
  Schema.Struct({ kind: Schema.Literal("choice"), input: InputId, value: Schema.String }),
]);
export type Subject = typeof Subject.Type;

const drawing = {
  size: Size,
  root: NodeId,
  nodes: Schema.Record(NodeId, Node),
  rest: Schema.Record(NodeId, Pose),
};

const timed = {
  ...drawing,
  duration: Duration,
  clocks: Schema.Record(ClockId, Clock),
  tracks: Tracks,
};

export const Still = Schema.Struct({ kind: Schema.Literal("still"), ...drawing });
export type Still = typeof Still.Type;

export const Animation = Schema.Struct({ kind: Schema.Literal("animation"), ...timed });
export type Animation = typeof Animation.Type;

export const Interactive = Schema.Struct({
  kind: Schema.Literal("interactive"),
  ...timed,
  inputs: Schema.Record(InputId, Input),
});
export type Interactive = typeof Interactive.Type;

export const Motion = Schema.Union([Still, Animation, Interactive]);
export type Motion = typeof Motion.Type;
