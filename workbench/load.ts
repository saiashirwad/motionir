import { Schema } from "effect";
import type { Location, SceneIR } from "motionir";
import { prove, type Check } from "motionir/prove";
import { OutcomeSchema, SceneIRSchema } from "motionir/schema";
import { proofsOf, seconds } from "./proofs.ts";
import { ticksOf } from "./ticks.ts";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

const Location = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
});

const Sources = Schema.Record(Schema.String, Location);

export const LoadedScene = Schema.Struct({
  ir: SceneIRSchema,
  refs: Schema.Struct({}),
  sources: Sources,
});

export const Loaded = Schema.Struct({
  name: Schema.String,
  scene: LoadedScene,
  duration: Schema.Finite,
  proofs: Schema.Array(OutcomeSchema),
  facts: Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
  ticks: Schema.Array(
    Schema.Struct({
      at: Schema.Finite,
      label: Schema.NullOr(Schema.String),
      align: Schema.Literals(["start", "middle", "end"]),
    }),
  ),
  sources: Sources,
});
export type Loaded = typeof Loaded.Type;

const isScene = (
  value: unknown,
): value is {
  readonly ir: SceneIR;
  readonly sources: Readonly<Record<string, Location>>;
} => isRecord(value) && "ir" in value && "refs" in value && "sources" in value;

const isCheck = (value: unknown): value is Check =>
  isRecord(value) &&
  "label" in value &&
  "severity" in value &&
  "holds" in value;

const relative = (file: string): string => {
  const marker = file.lastIndexOf("/examples/");
  return marker < 0 ? file : file.slice(marker + 1);
};

export const loadedOf = (
  name: string,
  module: Readonly<Record<string, unknown>>,
): Loaded => {
  const exported = Object.values(module);
  const found = exported.find(isScene);
  if (found === undefined)
    throw new Error(`examples/${name}.ts exports no scene`);
  const scene = { ir: found.ir, refs: {}, sources: found.sources };
  const checks = exported.flatMap((value) =>
    Array.isArray(value) ? value.filter(isCheck) : [],
  );
  const duration = scene.ir.duration;
  const [width, height] = scene.ir.size;
  return {
    name,
    scene,
    duration,
    proofs: proofsOf(prove(scene, checks)),
    facts: [
      ["File", `examples/${name}.ts`],
      ["Size", `${width}×${height}`],
      ["Duration", seconds(duration)],
    ],
    ticks: ticksOf(duration),
    sources: Object.fromEntries(
      Object.entries(scene.sources).map(([id, location]) => [
        id,
        { ...location, file: relative(location.file) },
      ]),
    ),
  };
};
