import { capabilities } from "./capabilities.ts";
import {
  clamp,
  defaults,
  horizon,
  isOvershoot,
  mixPaint,
  paintMaxAlpha,
  samplePaintColor,
} from "./evaluate.ts";
import type {
  Ease,
  Event,
  Layer,
  Paint,
  Property,
  SceneIR,
  Vec,
} from "./ir.ts";
import { pathBounds } from "./space.ts";
import { clipsOf, isContainer, parentsOf } from "./tree.ts";
import {
  irOf,
  type Capabilities,
  type Curve,
  type SceneLike,
  type Segment,
} from "./types.ts";

export {
  clamp,
  clipsOf,
  defaults,
  irOf,
  isContainer,
  isOvershoot,
  mixPaint,
  paintMaxAlpha,
  parentsOf,
  pathBounds,
  samplePaintColor,
};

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

export interface LowerContext {
  readonly duration: number;
  readonly fps: number;
  readonly precision: number;
  readonly notes: FeatureNote[];
}

export interface TargetQueryOptions {
  readonly params?: Readonly<Record<string, string | number>>;
  readonly events?: ReadonlyArray<Event>;
  readonly until: number;
}

export interface TargetContext extends LowerContext {
  readonly ir: SceneIR;
  readonly queryOptions: TargetQueryOptions;
}

export interface CurveAtom<T> {
  readonly t0: number;
  readonly t1: number;
  readonly v0: T;
  readonly v1: T;
  readonly ease: Ease;
}

export interface AtomizedCurve<T> {
  readonly animated: boolean;
  readonly initial: T;
  readonly endValue: T;
  readonly atoms: ReadonlyArray<CurveAtom<T>>;
}

export interface AtomizeOptions<A, B> {
  readonly layer: string;
  readonly property: Property;
  readonly ctx: LowerContext;
  readonly transform: (value: A) => B;
  readonly same: (a: B, b: B) => boolean;
  readonly trackNote?: boolean;
  readonly bakeOvershoot?: boolean;
  readonly overshootDetail?: string;
}

const linearEase: Ease = { kind: "linear" };
const stepEase: Ease = { kind: "step" };

export class TargetError extends Error {
  readonly target: string;
  readonly report: EmitReport;

  constructor(target: string, report: EmitReport) {
    const dropped = report.notes.filter((note) => note.handling === "dropped");
    const summary = dropped
      .map(
        (note) =>
          `${note.layer === undefined ? "" : `${note.layer}: `}${note.feature} (${note.detail})`,
      )
      .join("; ");
    super(
      `${target} dropped ${dropped.length} feature${dropped.length === 1 ? "" : "s"}: ${summary}`,
    );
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

export function createTarget<Out, Opts extends EmitOptions = EmitOptions>(
  name: string,
  supports: Readonly<Record<string, Handling>>,
  render: (
    ir: SceneIR,
    duration: number,
    options: Opts,
  ) => { readonly output: Out; readonly notes: ReadonlyArray<FeatureNote> },
): Target<Out, Opts> {
  return {
    name,
    supports,
    emit(scene: SceneLike, options = {} as Opts): EmitResult<Out> {
      const ir = irOf(scene);
      const duration = resolveDuration(ir, options);
      const { output, notes } = render(ir, duration, options);
      const report = createReport(
        name,
        ir,
        duration,
        notes,
        options.strict ?? false,
      );
      return { output, report };
    },
  };
}

export function initTargetContext(
  ir: SceneIR,
  duration: number,
  options: EmitOptions = {},
): TargetContext {
  const notes: FeatureNote[] = [];
  const paramNames = Object.keys(ir.params);
  if (paramNames.length > 0) {
    notes.push({
      feature: "interactive",
      handling: "baked",
      detail: `interactive params (${paramNames.join(", ")}) baked for the emitted trace`,
    });
  }
  return {
    ir,
    duration,
    fps: options.fps ?? 60,
    precision: options.precision ?? 4,
    notes,
    queryOptions: {
      ...(options.params === undefined ? {} : { params: options.params }),
      ...(options.events === undefined ? {} : { events: options.events }),
      until: duration,
    },
  };
}

export function formatNumber(value: number, precision = 4): string {
  const cleaned = Math.abs(value) < 10 ** -(precision + 2) ? 0 : value;
  const fixed = cleaned.toFixed(precision);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

export function mapCurve<A, B>(
  curve: Curve<A>,
  map: (value: A) => B,
): Curve<B> {
  return {
    exact: curve.exact,
    segments: curve.segments.map((seg): Segment<B> => ({
      from: seg.from,
      to: seg.to,
      start: map(seg.start),
      end: map(seg.end),
      ease: seg.ease,
      exact: seg.exact,
    })),
    at: (t) => map(curve.at(t)),
  };
}

export function isStaticCurve<T>(
  curve: Curve<T>,
  same: (a: T, b: T) => boolean,
): boolean {
  if (!curve.exact) return false;
  const first = curve.at(0);
  return curve.segments.every(
    (seg) => same(seg.start, first) && same(seg.end, first),
  );
}

export function atomizeCurve<A, B>(
  curve: Curve<A>,
  opts: AtomizeOptions<A, B>,
): AtomizedCurve<B> {
  const {
    layer,
    property,
    ctx,
    transform,
    same,
    trackNote = true,
    bakeOvershoot = false,
  } = opts;
  const { duration, fps, notes } = ctx;
  const initial = transform(curve.at(0));
  if (duration <= 0 || curve.segments.length === 0) {
    return { animated: false, initial, endValue: initial, atoms: [] };
  }

  const endValue = transform(curve.at(duration));
  const constant =
    curve.exact &&
    same(initial, endValue) &&
    curve.segments.every(
      (seg) =>
        same(transform(seg.start), initial) &&
        same(transform(seg.end), initial),
    );
  if (constant) {
    return { animated: false, initial, endValue, atoms: [] };
  }

  const atoms: CurveAtom<B>[] = [];
  let bakedBlend = false;
  let bakedOvershoot = false;

  for (const seg of curve.segments) {
    if (seg.to <= seg.from) continue;
    const vStart = transform(seg.start);
    const vEnd = transform(seg.end);
    const overshoot = bakeOvershoot && isOvershoot(seg.ease);
    if (!seg.exact || overshoot) {
      if (!seg.exact && !bakedBlend && trackNote) {
        bakedBlend = true;
        notes.push({
          feature: "blend",
          handling: "baked",
          layer,
          property,
          detail: `non-exact curve segment baked at ${fps} fps`,
        });
      }
      if (overshoot && !bakedOvershoot && trackNote) {
        bakedOvershoot = true;
        notes.push({
          feature: "easing.overshoot",
          handling: "baked",
          layer,
          property,
          detail:
            opts.overshootDetail ??
            `overshoot cubic bezier outside [0, 1] baked at ${fps} fps`,
        });
      }
      const steps = Math.max(2, Math.ceil((seg.to - seg.from) * fps));
      for (let i = 0; i < steps; i++) {
        const t0 = seg.from + ((seg.to - seg.from) * i) / steps;
        const t1 = seg.from + ((seg.to - seg.from) * (i + 1)) / steps;
        const p0 = i === 0 ? vStart : transform(curve.at(t0));
        const p1 = i + 1 === steps ? vEnd : transform(curve.at(t1));
        atoms.push({ t0, t1, v0: p0, v1: p1, ease: linearEase });
      }
      continue;
    }
    if (seg.ease.kind === "step") {
      atoms.push({
        t0: seg.from,
        t1: seg.to,
        v0: vStart,
        v1: vEnd,
        ease: stepEase,
      });
      continue;
    }
    atoms.push({
      t0: seg.from,
      t1: seg.to,
      v0: vStart,
      v1: vEnd,
      ease: seg.ease,
    });
  }

  return { animated: atoms.length > 0, initial, endValue, atoms };
}

export function paintKindsOf(
  curve: Curve<Paint>,
  duration: number,
): ReadonlySet<Paint["kind"]> {
  const kinds = new Set<Paint["kind"]>([curve.at(0).kind]);
  for (const seg of curve.segments) {
    kinds.add(seg.start.kind);
    kinds.add(seg.end.kind);
  }
  if (duration > 0) kinds.add(curve.at(duration).kind);
  return kinds;
}

export function paintIsTransparent(
  curve: Curve<Paint>,
  duration: number,
): boolean {
  if (paintMaxAlpha(curve.at(0)) > 0) return false;
  if (duration > 0 && paintMaxAlpha(curve.at(duration)) > 0) return false;
  return curve.segments.every(
    (seg) => paintMaxAlpha(seg.start) === 0 && paintMaxAlpha(seg.end) === 0,
  );
}

export function unifiedOffsets(
  curve: Curve<Paint>,
  duration: number,
): ReadonlyArray<number> {
  const set = new Set<number>();
  const collect = (paint: Paint) => {
    if (paint.kind === "solid") return;
    for (const [offset] of paint.stops) set.add(offset);
  };
  collect(curve.at(0));
  for (const seg of curve.segments) {
    collect(seg.start);
    collect(seg.end);
  }
  if (duration > 0) collect(curve.at(duration));
  if (set.size < 2) {
    set.add(0);
    set.add(1);
  }
  return [...set].sort((a, b) => a - b);
}

export function firstPaintOf<K extends Paint["kind"]>(
  curve: Curve<Paint>,
  kind?: K,
): Paint | undefined {
  const match = (paint: Paint) =>
    kind === undefined ? paint.kind !== "solid" : paint.kind === kind;
  for (const seg of curve.segments) if (match(seg.start)) return seg.start;
  for (const seg of curve.segments) if (match(seg.end)) return seg.end;
  const initial = curve.at(0);
  return match(initial) ? initial : undefined;
}

export function layerBoundsAt(
  layer: Layer,
  sizeCurve: Curve<Vec>,
  t: number,
): readonly [number, number, number, number] {
  const box = layer.kind === "path" ? pathBounds(layer.segments) : undefined;
  if (box !== undefined)
    return [
      box.min[0],
      box.min[1],
      box.max[0] - box.min[0],
      box.max[1] - box.min[1],
    ];
  const [w, h] = sizeCurve.at(t);
  return [-w / 2, -h / 2, w, h];
}
