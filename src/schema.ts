import { Result, Schema, SchemaIssue } from "effect";
import { freeze } from "./build.ts";
import type { Binding, Clock, SceneIR } from "./ir.ts";
import { SceneError, type Capabilities, type Issue, type Scene } from "./types.ts";
import { validateIR } from "./validate.ts";

export type { Capabilities, Issue };

const Vec = Schema.Tuple([Schema.Finite, Schema.Finite]);
const Color = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]);

const Ease = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("linear") }),
  Schema.Struct({ kind: Schema.Literal("step") }),
  Schema.Struct({ kind: Schema.Literal("cubic"), x1: Schema.Finite, y1: Schema.Finite, x2: Schema.Finite, y2: Schema.Finite }),
]);

const bindingOf = <T, E>(value: Schema.Codec<T, E>): Schema.Codec<Binding<T>> => {
  const self: Schema.Codec<Binding<T>> = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("const"), value }),
    Schema.Struct({
      kind: Schema.Literal("keys"),
      clock: Schema.String,
      keys: Schema.Array(Schema.Struct({ at: Schema.Finite, value, ease: Ease })),
    }),
    Schema.Struct({
      kind: Schema.Literal("match"),
      input: Schema.String,
      cases: Schema.Record(Schema.String, Schema.suspend((): Schema.Codec<Binding<T>> => self)),
      default: Schema.optionalKey(Schema.suspend((): Schema.Codec<Binding<T>> => self)),
    }),
  ]) as Schema.Codec<Binding<T>>;
  return self;
};

const Node = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("group"), children: Schema.Array(Schema.String) }),
  Schema.Struct({ kind: Schema.Literal("rect") }),
  Schema.Struct({ kind: Schema.Literal("ellipse") }),
  Schema.Struct({ kind: Schema.Literal("path"), points: Schema.Array(Vec), closed: Schema.Boolean }),
  Schema.Struct({ kind: Schema.Literal("text"), font: Schema.String, fontSize: Schema.Finite, weight: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("image"), src: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("hole") }),
]);

const Bindings = Schema.Struct({
  offset: Schema.optionalKey(bindingOf(Vec)),
  rotate: Schema.optionalKey(bindingOf(Schema.Finite)),
  scale: Schema.optionalKey(bindingOf(Vec)),
  opacity: Schema.optionalKey(bindingOf(Schema.Finite)),
  size: Schema.optionalKey(bindingOf(Vec)),
  fill: Schema.optionalKey(bindingOf(Color)),
  radius: Schema.optionalKey(bindingOf(Schema.Finite)),
  strokeWidth: Schema.optionalKey(bindingOf(Schema.Finite)),
  strokeColor: Schema.optionalKey(bindingOf(Color)),
  visible: Schema.optionalKey(bindingOf(Schema.Boolean)),
  content: Schema.optionalKey(bindingOf(Schema.String)),
});

const Clock = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("span"), parent: Schema.String, start: Schema.Finite, duration: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("loop"), parent: Schema.String, period: Schema.Finite }),
]);

const Input = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choice"),
    values: Schema.Array(Schema.String),
    initial: Schema.String,
    transition: Schema.Finite,
    ease: Ease,
  }),
  Schema.Struct({ kind: Schema.Literal("range"), min: Schema.Finite, max: Schema.Finite, initial: Schema.Finite }),
]);

const SceneShape = Schema.Struct({
  size: Vec,
  duration: Schema.Finite,
  root: Schema.String,
  nodes: Schema.Record(Schema.String, Node),
  bindings: Schema.Record(Schema.String, Bindings),
  clocks: Schema.Record(Schema.String, Clock),
  inputs: Schema.Record(Schema.String, Input),
});

const pathOf = (path: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>): string =>
  path.map((each) => String(typeof each === "object" ? each.key : each)).join(".");

const toIssues = (issue: SchemaIssue.Issue): ReadonlyArray<Issue> =>
  SchemaIssue.makeFormatterStandardSchemaV1()(issue).issues.map(({ path = [], message }) => ({ path: pathOf(path), message }));

export function decodeScene(input: unknown): Scene<{}> {
  const decoded = Schema.decodeUnknownResult(SceneShape)(input, { errors: "all" });
  if (Result.isFailure(decoded)) throw new SceneError(toIssues(decoded.failure.issue));
  const ir = decoded.success as unknown as SceneIR;
  const issues = validateIR(ir);
  if (issues.length > 0) throw new SceneError(issues);
  return freeze({ ir, refs: {}, sources: {}, checks: [] });
}

export function encodeScene(scene: Scene): SceneIR {
  return JSON.parse(JSON.stringify(scene.ir));
}

function drivers(binding: Binding<unknown>): ReadonlyArray<string> {
  switch (binding.kind) {
    case "const":
      return [];
    case "keys":
      return [binding.clock];
    case "match":
      return [...Object.values(binding.cases), ...(binding.default === undefined ? [] : [binding.default])].flatMap(drivers);
  }
}

function chain(clocks: Readonly<Record<string, Clock>>, id: string): ReadonlyArray<string> {
  const out: string[] = [];
  for (let at: string | undefined = id; at !== undefined && !out.includes(at); at = clocks[at]?.parent) out.push(at);
  return out;
}

export function capabilities(scene: Scene): Capabilities {
  const { ir } = scene;
  const used = Object.values(ir.bindings).flatMap((bindings) => Object.values(bindings).flatMap((binding) => drivers(binding as Binding<unknown>)));
  const chains = used.map((id) => chain(ir.clocks, id));
  const kinds = new Set(Object.values(ir.nodes).map((node) => node.kind));
  return {
    animated: ir.duration > 0 && chains.some((ids) => ids.includes("time")),
    interactive: Object.keys(ir.inputs).length > 0,
    loops: chains.some((ids) => ids.some((id) => ir.clocks[id]?.kind === "loop")),
    holes: kinds.has("hole"),
    images: kinds.has("image"),
  };
}
