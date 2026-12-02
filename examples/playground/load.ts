import { Result, Schema } from "effect";
import type { Location } from "../../src/build.ts";
import type { Diagnostic } from "../../src/lint.ts";
import { validate } from "../../src/validate.ts";
import { demos } from "../demos.ts";
import { allProofs, seconds, type ProofItem } from "./proofs.ts";
import sourceLocations from "./sources.json";
import { ticksOf, type Tick } from "./ticks.ts";
import type { Checked } from "../../src/validate.ts";

export const Query = Schema.Struct({ demo: Schema.optionalKey(Schema.String) });

export type Loaded =
  | {
      readonly kind: "ready";
      readonly title: string;
      readonly scene: Checked;
      readonly duration: number;
      readonly proofs: ReadonlyArray<ProofItem>;
      readonly facts: ReadonlyArray<readonly [label: string, value: string]>;
      readonly ticks: ReadonlyArray<Tick>;
      readonly sources: Readonly<Record<string, Location>>;
    }
  | { readonly kind: "invalid"; readonly title: string; readonly diagnostics: ReadonlyArray<Diagnostic> };

export const load = (search: string): Loaded => {
  const query = Schema.decodeUnknownResult(Query)(Object.fromEntries(new URLSearchParams(search)));
  const requested = Result.isSuccess(query) ? query.success.demo ?? "launch" : "launch";
  const name = demos[requested] === undefined ? "launch" : requested;
  const demo = demos[name]!;
  const title = `${demo.title} · motionir`;
  const result = validate(demo.motion);
  if (result.kind === "invalid") return { kind: "invalid", title, diagnostics: result.diagnostics };
  const scene = result.motion;
  const duration = scene.kind === "still" ? 0 : scene.duration;
  return {
    kind: "ready",
    title,
    scene,
    duration,
    proofs: allProofs(demo.audit(scene), scene),
    facts: [...demo.facts(scene), ["Duration", seconds(duration)]],
    ticks: ticksOf(duration),
    sources: (sourceLocations as Record<string, Record<string, Location>>)[name] ?? {},
  };
};
