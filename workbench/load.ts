import { OutcomeSchema, SceneSchema } from "@motionir/effect/schema";
import type { LoadedScene } from "@motionir/effect";
import { Schema } from "effect";
import type { Outcome } from "motionir/prove";
import { proofsOf, seconds } from "./proofs.ts";
import { ticksOf } from "./ticks.ts";

export const Loaded = Schema.Struct({
  name: Schema.String,
  scene: Schema.Struct({ ...SceneSchema.fields, refs: Schema.Struct({}) }),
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
});
export type Loaded = typeof Loaded.Type;

export const loadedOf = (
  name: string,
  { file, scene: { ir, sources } }: LoadedScene,
  outcomes: ReadonlyArray<Outcome>,
): Loaded => {
  const [width, height] = ir.size;
  return {
    name,
    scene: { ir, refs: {}, sources },
    duration: ir.duration,
    proofs: proofsOf(outcomes),
    facts: [
      ["File", file],
      ["Size", `${width}×${height}`],
      ["Duration", seconds(ir.duration)],
    ],
    ticks: ticksOf(ir.duration),
  };
};
