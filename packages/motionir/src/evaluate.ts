import type {
  Binding,
  Box,
  Color,
  Ease,
  Event,
  Paint,
  PaintStop,
  Property,
  PropertyMap,
  SceneIR,
  Trace,
  Vec,
} from "./ir.ts";
import type { FrameInput } from "./types.ts";

export type Base = Omit<Trace, "time">;

export type Mix<T> = (a: T, b: T, u: number) => T;

const clearColor: Color = [0, 0, 0, 0];

export const transparentPaint: Paint = { kind: "solid", color: clearColor };

export const defaults: PropertyMap = {
  offset: [0, 0],
  rotate: 0,
  scale: [1, 1],
  opacity: 1,
  size: [0, 0],
  fill: transparentPaint,
  radius: 0,
  strokeWidth: 0,
  strokeColor: clearColor,
  visible: true,
  content: "",
};

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpVec = (a: Vec, b: Vec, u: number): Vec => [
  lerp(a[0], b[0], u),
  lerp(a[1], b[1], u),
];
const lerpColor = (a: Color, b: Color, u: number): Color => [
  lerp(a[0], b[0], u),
  lerp(a[1], b[1], u),
  lerp(a[2], b[2], u),
  lerp(a[3], b[3], u),
];
const pick = <T>(a: T, b: T, u: number): T => (u <= 0 ? a : b);

export function sampleStops(
  stops: ReadonlyArray<PaintStop>,
  at: number,
): Color {
  const first = stops[0]!;
  if (at <= first[0] || stops.length === 1) return first[1];
  const last = stops[stops.length - 1]!;
  if (at >= last[0]) return last[1];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (at <= b[0]) {
      const span = b[0] - a[0];
      return span <= 0 ? b[1] : lerpColor(a[1], b[1], (at - a[0]) / span);
    }
  }
  return last[1];
}

function lerpStops(
  a: ReadonlyArray<PaintStop>,
  b: ReadonlyArray<PaintStop>,
  u: number,
): ReadonlyArray<PaintStop> {
  const offsets = [
    ...new Set([...a.map(([at]) => at), ...b.map(([at]) => at)]),
  ].sort((x, y) => x - y);
  return offsets.map((at): PaintStop => [
    at,
    lerpColor(sampleStops(a, at), sampleStops(b, at), u),
  ]);
}

function liftSolid(
  color: Color,
  template: Exclude<Paint, { readonly kind: "solid" }>,
): Exclude<Paint, { readonly kind: "solid" }> {
  const stops: ReadonlyArray<PaintStop> = template.stops.map(([at]) => [
    at,
    color,
  ]);
  return { ...template, stops };
}

export function samplePaintColor(paint: Paint, offset: number): Color {
  return paint.kind === "solid"
    ? paint.color
    : sampleStops(paint.stops, offset);
}

export function mixPaint(a: Paint, b: Paint, u: number): Paint {
  if (u === 0) return a;
  if (u === 1) return b;
  if (a.kind === "solid" && b.kind === "solid")
    return { kind: "solid", color: lerpColor(a.color, b.color, u) };
  if (a.kind === "solid" && b.kind !== "solid")
    return mixPaint(liftSolid(a.color, b), b, u);
  if (a.kind !== "solid" && b.kind === "solid")
    return mixPaint(a, liftSolid(b.color, a), u);
  if (a.kind === "linear" && b.kind === "linear") {
    return {
      kind: "linear",
      from: lerpVec(a.from, b.from, u),
      to: lerpVec(a.to, b.to, u),
      stops: lerpStops(a.stops, b.stops, u),
    };
  }
  if (a.kind === "radial" && b.kind === "radial") {
    return {
      kind: "radial",
      center: lerpVec(a.center, b.center, u),
      radius: lerp(a.radius, b.radius, u),
      stops: lerpStops(a.stops, b.stops, u),
    };
  }
  if (a.kind === "conic" && b.kind === "conic") {
    return {
      kind: "conic",
      center: lerpVec(a.center, b.center, u),
      angle: lerp(a.angle, b.angle, u),
      stops: lerpStops(a.stops, b.stops, u),
    };
  }
  return u < 0.5 ? a : b;
}

export function isPaint(value: unknown): value is Paint {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "kind" in value &&
    ((value as Paint).kind === "solid" ||
      (value as Paint).kind === "linear" ||
      (value as Paint).kind === "radial" ||
      (value as Paint).kind === "conic")
  );
}

export function paintColors(paint: Paint): ReadonlyArray<Color> {
  return paint.kind === "solid"
    ? [paint.color]
    : paint.stops.map(([, color]) => color);
}

export function paintChannelRange(
  paint: Paint,
  channel: number,
): readonly [number, number] {
  if (paint.kind === "solid") {
    const v = paint.color[channel]!;
    return [v, v];
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const [, color] of paint.stops) {
    const v = color[channel]!;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

export function paintMaxAlpha(paint: Paint): number {
  return paintChannelRange(paint, 3)[1];
}

export function stringsOf(
  params: SceneIR["params"],
  binding: Binding<string> | undefined,
): ReadonlyArray<string> {
  if (binding === undefined) return [defaults.content];
  switch (binding.kind) {
    case "const":
      return [binding.value];
    case "keyframes":
      return binding.keyframes.map((key) => key.value);
    case "match": {
      const param = own(params, binding.param);
      return param?.kind !== "choice"
        ? []
        : param.values.flatMap((value) =>
            stringsOf(params, own(binding.cases, value) ?? binding.default),
          );
    }
  }
}

export function textBoxOf(ir: SceneIR, id: string, content: string): Box {
  const layer = own(ir.layers, id);
  if (layer?.kind !== "text") throw new Error(`${id} is not a text layer`);
  const box = own(layer.metrics, content);
  if (box === undefined)
    throw new Error(`${id} has no metrics for ${JSON.stringify(content)}`);
  return box;
}

export const sizeOf = ({ min, max }: Box): Vec => [
  max[0] - min[0],
  max[1] - min[1],
];

export const mix: { readonly [P in Property]: Mix<PropertyMap[P]> } = {
  offset: lerpVec,
  rotate: lerp,
  scale: lerpVec,
  opacity: lerp,
  size: lerpVec,
  fill: mixPaint,
  radius: lerp,
  strokeWidth: lerp,
  strokeColor: lerpColor,
  visible: pick,
  content: pick,
};

export const clamp = (t: number, min: number, max: number) =>
  Math.min(max, Math.max(min, t));

export const isOvershoot = (curve: Ease): boolean =>
  curve.kind === "cubic" &&
  (curve.y1 < 0 || curve.y1 > 1 || curve.y2 < 0 || curve.y2 > 1);

export const isDiscrete = (
  property: Property,
): property is "visible" | "content" =>
  property === "visible" || property === "content";

export const widthOf = (property: Property): number =>
  property === "fill" || property === "strokeColor"
    ? 4
    : property === "offset" || property === "scale" || property === "size"
      ? 2
      : isDiscrete(property)
        ? 0
        : 1;

export function rangeDriver(ir: SceneIR, id: string): string | undefined {
  let current = id;
  for (let i = 0; i <= Object.keys(ir.clocks).length; i++) {
    if (own(ir.params, current)?.kind === "range") return current;
    const clock = own(ir.clocks, current);
    if (clock === undefined || clock.kind === "since") return undefined;
    current = clock.parent;
  }
  return undefined;
}

export function sinceDriver(ir: SceneIR, id: string): string | undefined {
  let current = id;
  for (let i = 0; i <= Object.keys(ir.clocks).length; i++) {
    const clock = own(ir.clocks, current);
    if (clock === undefined) return undefined;
    if (clock.kind === "since") return current;
    current = clock.parent;
  }
  return undefined;
}

export function clockParam(ir: SceneIR, id: string): string | undefined {
  let current = id;
  for (let i = 0; i <= Object.keys(ir.clocks).length; i++) {
    if (own(ir.params, current)?.kind === "range") return current;
    const clock = own(ir.clocks, current);
    if (clock === undefined) return undefined;
    if (clock.kind === "since") return clock.param;
    current = clock.parent;
  }
  return undefined;
}

const memories = new WeakMap<SceneIR, Map<string, number>>();
const cutTables = new WeakMap<SceneIR, Map<string, ReadonlyArray<number>>>();

export function memory(ir: SceneIR, id: string): number {
  let table = memories.get(ir);
  if (table === undefined) {
    table = new Map();
    for (const [paramId, param] of Object.entries(ir.params))
      if (param.kind === "choice") table.set(paramId, param.transition);
    for (const clock of Object.values(ir.clocks))
      if (clock.kind === "since")
        table.set(
          clock.param,
          Math.max(table.get(clock.param) ?? 0, clock.duration),
        );
    memories.set(ir, table);
  }
  return table.get(id) ?? 0;
}

export function cutsOf(ir: SceneIR, id: string): ReadonlyArray<number> {
  let table = cutTables.get(ir);
  if (table === undefined) {
    const raw = new Map<string, Set<number>>();
    const add = (paramId: string, value: number) => {
      if (!(value > 0)) return;
      let set = raw.get(paramId);
      if (set === undefined) {
        set = new Set();
        raw.set(paramId, set);
      }
      set.add(value);
    };
    for (const [paramId, param] of Object.entries(ir.params))
      if (param.kind === "choice") add(paramId, param.transition);
    for (const clock of Object.values(ir.clocks))
      if (clock.kind === "since") add(clock.param, clock.duration);
    table = new Map();
    for (const [paramId, set] of raw)
      table.set(
        paramId,
        [...set].sort((a, b) => a - b),
      );
    cutTables.set(ir, table);
  }
  return table.get(id) ?? [];
}

export const own = <V>(
  record: Readonly<Record<string, V>>,
  id: string,
): V | undefined => (Object.hasOwn(record, id) ? record[id] : undefined);

export function normalize(input: FrameInput): Trace {
  if (typeof input === "number") return { time: input, params: {}, events: [] };
  return {
    time: input.time ?? 0,
    params: input.params ?? {},
    events: input.events ?? [],
  };
}

export function ease(curve: Ease, p: number): number {
  switch (curve.kind) {
    case "linear":
      return p;
    case "step":
      return p >= 1 ? 1 : 0;
    case "cubic": {
      if (p <= 0 || p >= 1) return p <= 0 ? 0 : 1;
      const { x1, y1, x2, y2 } = curve;
      const bezier = (a: number, b: number, t: number) =>
        3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
      let low = 0;
      let high = 1;
      for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2;
        if (bezier(x1, x2, middle) < p) low = middle;
        else high = middle;
      }
      return bezier(y1, y2, (low + high) / 2);
    }
  }
}

export type Rgb = readonly [number, number, number];

export const srgbThreshold = 0.03928;
const srgbLinear = (c: number): number => c / 12.92;
const srgbPower = (c: number): number => ((c + 0.055) / 1.055) ** 2.4;
export const srgbTransfer = (c: number): number =>
  c <= srgbThreshold ? srgbLinear(c) : srgbPower(c);
export const srgbSlope = (c: number): number =>
  (2.4 / 1.055) * ((c + 0.055) / 1.055) ** 1.4;
export const srgbJump =
  Math.abs(srgbLinear(srgbThreshold) - srgbPower(srgbThreshold)) * 2;

export const rgbOver = (color: Color, alpha: number, below: Rgb): Rgb => [
  color[0] * alpha + below[0] * (1 - alpha),
  color[1] * alpha + below[1] * (1 - alpha),
  color[2] * alpha + below[2] * (1 - alpha),
];

export const rgbLuminance = ([r, g, b]: Rgb): number =>
  0.2126 * srgbTransfer(r) +
  0.7152 * srgbTransfer(g) +
  0.0722 * srgbTransfer(b);

export function horizon(ir: SceneIR, events: ReadonlyArray<Event>): number {
  return events.reduce((latest, event) => {
    const param = own(ir.params, event.param);
    return Math.max(
      latest,
      event.at + (param?.kind === "choice" ? memory(ir, event.param) : 0),
    );
  }, ir.duration);
}
