import { capabilities } from "./capabilities.ts";
import {
  clamp,
  defaults,
  isOvershoot,
  mixPaint,
  paintMaxAlpha,
  samplePaintColor,
} from "./evaluate.ts";
import {
  own,
  type Ease,
  type Layer,
  type Paint,
  type PathSeg,
  type Property,
  type SceneIR,
  type Vec,
} from "./ir.ts";
import { ellipseSegments, rectSegments, trimSegments } from "./path.ts";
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
  ellipseSegments,
  irOf,
  isContainer,
  isOvershoot,
  mixPaint,
  own,
  paintMaxAlpha,
  parentsOf,
  pathBounds,
  rectSegments,
  samplePaintColor,
  trimSegments,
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
  readonly until?: number;
  readonly fps?: number;
  readonly precision?: number;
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

export function resolveDuration(ir: SceneIR, options?: EmitOptions): number {
  return options?.until ?? ir.duration;
}

export function createReport(
  target: string,
  ir: SceneIR,
  duration: number,
  notes: ReadonlyArray<FeatureNote>,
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
  return {
    target,
    duration,
    size: ir.size,
    capabilities: capabilities(ir),
    counts: { native, baked, approximated, dropped },
    notes,
    ok: dropped === 0,
  };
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
      return { output, report: createReport(name, ir, duration, notes) };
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

export function segmentCovering<T>(
  curve: Curve<T>,
  t: number,
): Segment<T> | undefined {
  return curve.segments.find(
    (seg) => seg.from <= t + 1e-12 && t <= seg.to + 1e-12 && seg.to > seg.from,
  );
}

export function combineCurves<A, B, C>(
  a: Curve<A>,
  b: Curve<B>,
  duration: number,
  sameA: (x: A, y: A) => boolean,
  sameB: (x: B, y: B) => boolean,
  combine: (va: A, vb: B) => C,
  exactWith: (
    active: "a" | "b",
    aSeg: Segment<A> | undefined,
    bSeg: Segment<B> | undefined,
    va: A,
    vb: B,
  ) => boolean,
): Curve<C> {
  const evalAt = (t: number): C => combine(a.at(t), b.at(t));
  if (duration <= 0) {
    const value = evalAt(0);
    return {
      exact: true,
      segments: [
        {
          from: 0,
          to: 0,
          start: value,
          end: value,
          ease: stepEase,
          exact: true,
        },
      ],
      at: evalAt,
    };
  }
  const rawMarks: number[] = [0, duration];
  for (const seg of a.segments) rawMarks.push(seg.from, seg.to);
  for (const seg of b.segments) rawMarks.push(seg.from, seg.to);
  const marks = rawMarks
    .filter((t) => t >= 0 && t <= duration)
    .toSorted((x, y) => x - y)
    .filter((t, i, arr) => i === 0 || t - arr[i - 1]! > 1e-9);
  const segments: Segment<C>[] = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const from = marks[i]!;
    const to = marks[i + 1]!;
    const mid = (from + to) / 2;
    const aSeg = segmentCovering(a, mid);
    const bSeg = segmentCovering(b, mid);
    const aFlat =
      aSeg === undefined ||
      (aSeg.exact &&
        (aSeg.ease.kind === "step" || sameA(aSeg.start, aSeg.end)));
    const bFlat =
      bSeg === undefined ||
      (bSeg.exact &&
        (bSeg.ease.kind === "step" || sameB(bSeg.start, bSeg.end)));
    if (aFlat && bFlat) {
      const val = combine(a.at(mid), b.at(mid));
      segments.push({
        from,
        to,
        start: val,
        end: val,
        ease: stepEase,
        exact: true,
      });
    } else if (!aFlat && bFlat && aSeg !== undefined) {
      const vb = b.at(mid);
      const aStart =
        Math.abs(aSeg.from - from) <= 1e-9 ? aSeg.start : a.at(from);
      const aEnd = Math.abs(aSeg.to - to) <= 1e-9 ? aSeg.end : a.at(to);
      const full =
        aSeg.exact &&
        Math.abs(aSeg.from - from) <= 1e-9 &&
        Math.abs(aSeg.to - to) <= 1e-9 &&
        exactWith("a", aSeg, bSeg, aSeg.start, vb);
      segments.push(
        full
          ? {
              from,
              to,
              start: combine(aSeg.start, vb),
              end: combine(aSeg.end, vb),
              ease: aSeg.ease,
              exact: true,
            }
          : {
              from,
              to,
              start: combine(aStart, vb),
              end: combine(aEnd, vb),
              ease: linearEase,
              exact: false,
            },
      );
    } else if (aFlat && !bFlat && bSeg !== undefined) {
      const va = a.at(mid);
      const bStart =
        Math.abs(bSeg.from - from) <= 1e-9 ? bSeg.start : b.at(from);
      const bEnd = Math.abs(bSeg.to - to) <= 1e-9 ? bSeg.end : b.at(to);
      const full =
        bSeg.exact &&
        Math.abs(bSeg.from - from) <= 1e-9 &&
        Math.abs(bSeg.to - to) <= 1e-9 &&
        exactWith("b", aSeg, bSeg, va, bSeg.start);
      segments.push(
        full
          ? {
              from,
              to,
              start: combine(va, bSeg.start),
              end: combine(va, bSeg.end),
              ease: bSeg.ease,
              exact: true,
            }
          : {
              from,
              to,
              start: combine(va, bStart),
              end: combine(va, bEnd),
              ease: linearEase,
              exact: false,
            },
      );
    } else {
      const aStart =
        aSeg !== undefined && Math.abs(aSeg.from - from) <= 1e-9
          ? aSeg.start
          : a.at(from);
      const aEnd =
        aSeg !== undefined && Math.abs(aSeg.to - to) <= 1e-9
          ? aSeg.end
          : a.at(to);
      const bStart =
        bSeg !== undefined && Math.abs(bSeg.from - from) <= 1e-9
          ? bSeg.start
          : b.at(from);
      const bEnd =
        bSeg !== undefined && Math.abs(bSeg.to - to) <= 1e-9
          ? bSeg.end
          : b.at(to);
      segments.push({
        from,
        to,
        start: combine(aStart, bStart),
        end: combine(aEnd, bEnd),
        ease: linearEase,
        exact: false,
      });
    }
  }
  return { exact: segments.every((s) => s.exact), segments, at: evalAt };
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
  segmentsCurve?: Curve<ReadonlyArray<PathSeg>>,
): readonly [number, number, number, number] {
  const box =
    layer.kind === "path" && segmentsCurve !== undefined
      ? pathBounds(segmentsCurve.at(t))
      : undefined;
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
