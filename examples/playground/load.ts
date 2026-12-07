import { Result, Schema } from "effect";
import type { Location, Scene } from "motionir";
import { prove } from "motionir/prove";
import { demos } from "../demos.ts";
import { proofsOf, seconds, type ProofItem } from "./proofs.ts";
import sourceLocations from "./sources.json";
import { ticksOf, type Tick } from "./ticks.ts";

export const Query = Schema.Struct({ demo: Schema.optionalKey(Schema.String) });

export interface Loaded {
  readonly title: string;
  readonly scene: Scene;
  readonly duration: number;
  readonly proofs: ReadonlyArray<ProofItem>;
  readonly facts: ReadonlyArray<readonly [label: string, value: string]>;
  readonly ticks: ReadonlyArray<Tick>;
  readonly sources: Readonly<Record<string, Location>>;
}

export const load = (search: string): Loaded => {
  const query = Schema.decodeUnknownResult(Query)(Object.fromEntries(new URLSearchParams(search)));
  const requested = Result.isSuccess(query) ? query.success.demo ?? "launch" : "launch";
  const name = demos[requested] === undefined ? "launch" : requested;
  const demo = demos[name]!;
  const { scene } = demo;
  const duration = scene.ir.duration;
  return {
    title: `${demo.title} · motionir`,
    scene,
    duration,
    proofs: proofsOf(prove(scene, demo.checks)),
    facts: [...demo.facts(), ["Duration", seconds(duration)]],
    ticks: ticksOf(duration),
    sources: (sourceLocations as Record<string, Record<string, Location>>)[name] ?? {},
  };
};
