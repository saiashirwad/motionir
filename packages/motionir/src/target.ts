import { capabilities } from "./capabilities.ts";
import { defaults, horizon, mixPaint, paintMaxAlpha } from "./evaluate.ts";
import type { Event, Property, SceneIR, Vec } from "./ir.ts";
import { pathBounds } from "./space.ts";
import { clipsOf, isContainer, parentsOf } from "./tree.ts";
import { irOf, type Capabilities, type SceneLike } from "./types.ts";

export { clipsOf, defaults, irOf, isContainer, mixPaint, paintMaxAlpha, parentsOf, pathBounds };

export type Handling = "native" | "baked" | "approximated" | "dropped";

export interface FeatureNote {
  readonly feature: string;
  readonly handling: Handling;
  readonly layer?: string;
  readonly property?: Property;
  readonly detail: string;
}

export interface HandlingCounts {
  readonly native: number;
  readonly baked: number;
  readonly approximated: number;
  readonly dropped: number;
}

export interface EmitOptions {
  readonly params?: Readonly<Record<string, string | number>>;
  readonly events?: ReadonlyArray<Event>;
  readonly until?: number;
  readonly fps?: number;
  readonly precision?: number;
  readonly strict?: boolean;
}

export interface EmitReport {
  readonly target: string;
  readonly duration: number;
  readonly size: Vec;
  readonly capabilities: Capabilities;
  readonly counts: HandlingCounts;
  readonly notes: ReadonlyArray<FeatureNote>;
  readonly ok: boolean;
}

export interface EmitResult<Out> {
  readonly output: Out;
  readonly report: EmitReport;
}

export interface Target<Out, Opts extends EmitOptions = EmitOptions> {
  readonly name: string;
  readonly supports: Readonly<Record<string, Handling>>;
  emit(scene: SceneLike, options?: Opts): EmitResult<Out>;
}

export class TargetError extends Error {
  readonly target: string;
  readonly report: EmitReport;

  constructor(target: string, report: EmitReport) {
    const dropped = report.notes.filter((note) => note.handling === "dropped");
    const summary = dropped.map((note) => `${note.layer === undefined ? "" : `${note.layer}: `}${note.feature} (${note.detail})`).join("; ");
    super(`${target} dropped ${dropped.length} feature${dropped.length === 1 ? "" : "s"}: ${summary}`);
    this.name = "TargetError";
    this.target = target;
    this.report = report;
  }
}

export function resolveDuration(ir: SceneIR, options?: EmitOptions): number {
  return options?.until ?? horizon(ir, options?.events ?? []);
}

export function createReport(
  target: string,
  ir: SceneIR,
  duration: number,
  notes: ReadonlyArray<FeatureNote>,
  strict = false,
): EmitReport {
  let native = 0;
  let baked = 0;
  let approximated = 0;
  let dropped = 0;
  for (const note of notes) {
    if (note.handling === "native") native += 1;
    else if (note.handling === "baked") baked += 1;
    else if (note.handling === "approximated") approximated += 1;
    else dropped += 1;
  }
  const report: EmitReport = {
    target,
    duration,
    size: ir.size,
    capabilities: capabilities(ir),
    counts: { native, baked, approximated, dropped },
    notes,
    ok: dropped === 0,
  };
  if (strict && !report.ok) throw new TargetError(target, report);
  return report;
}

export function formatNumber(value: number, precision = 4): string {
  const cleaned = Math.abs(value) < 10 ** -(precision + 2) ? 0 : value;
  const fixed = cleaned.toFixed(precision);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}
