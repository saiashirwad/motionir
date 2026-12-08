import { Schema } from "effect";
import { prove } from "motionir/prove";
import {
  CheckSchema,
  OutcomeSchema,
  SceneSchema,
} from "@motionir/effect/schema";
import { proofsOf, seconds } from "./proofs.ts";
import { ticksOf } from "./ticks.ts";

export const LoadedScene = Schema.Struct({
  ...SceneSchema.fields,
  refs: Schema.Struct({}),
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
  sources: SceneSchema.fields.sources,
});
export type Loaded = typeof Loaded.Type;

const relative = (file: string): string => {
  const marker = file.lastIndexOf("/examples/");
  return marker < 0 ? file : file.slice(marker + 1);
};

export const loadedOf = (
  name: string,
  module: Readonly<Record<string, unknown>>,
): Loaded => {
  const exported = Object.values(module);
  const found = exported.find(Schema.is(SceneSchema));
  if (found === undefined)
    throw new Error(`examples/${name}.ts exports no scene`);
  const scene = { ir: found.ir, refs: {}, sources: found.sources };
  const checks = exported.filter(Schema.is(Schema.Array(CheckSchema))).flat();
  const duration = scene.ir.duration;
  const [width, height] = scene.ir.size;
  return {
    name,
    scene,
    duration,
    proofs: proofsOf(prove(scene, checks).outcomes),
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
