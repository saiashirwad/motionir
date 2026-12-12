import { caller } from "./caller.ts";
import { resolveConnectGeometry } from "./connect.ts";
import { defaultChecks } from "./defaults.ts";
import { stringsOf } from "./evaluate.ts";
import { inter } from "./fonts/inter.ts";
import {
  freeze,
  own,
  rootClock,
  type Binding,
  type Bindings,
  type ClipShape,
  type Clock,
  type Color,
  type Ease,
  type Layer,
  type Location,
  type Paint,
  type PaintStop,
  type PathSeg,
  type SceneIR,
  type StrokeStyle,
  type Vec,
} from "./ir.ts";
import {
  alignLayers,
  attachLayer,
  layoutGrid,
  layoutStack,
  normalizePadding,
  type BuildState,
} from "./layout.ts";
import { baselineOf, boxOf, stackOf, uncovered } from "./text.ts";
import {
  mkScene,
  SceneError,
  type BoxProps,
  type BoxRef,
  type CameraProps,
  type Check,
  type ChoiceRef,
  type ChoiceValues,
  type ClipProps,
  type ClockRef,
  type ColorInput,
  type ConnectLabelProps,
  type ConnectProps,
  type ConnectRef,
  type Driver,
  type FormatOptions,
  type GridProps,
  type GroupMembers,
  type GroupProps,
  type LayerRef,
  type PaintInput,
  type PathBuilder,
  type PathInput,
  type Prop,
  type RangeRef,
  type Scene,
  type SceneOptions,
  type Scope,
  type SpanOptions,
  type StackProps,
  type StaggerOptions,
  type StrokeProps,
  type TextMetrics,
  type TextProps,
  type TextStyle,
  type UnwrapValue,
  type Value,
  type VecValue,
} from "./types.ts";
import { validateIR } from "./validate.ts";

export const easing = {
  linear: { kind: "linear" },
  step: { kind: "step" },
  in: cubic(0.42, 0, 1, 1),
  out: cubic(0, 0, 0.58, 1),
  inOut: cubic(0.42, 0, 0.58, 1),
  back: cubic(0.34, 1.56, 0.64, 1),
} as const satisfies Record<string, Ease>;

export function cubic(x1: number, y1: number, x2: number, y2: number): Ease {
  return { kind: "cubic", x1, y1, x2, y2 };
}

const hexPattern =
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function hex(color: string): Color {
  if (!hexPattern.test(color)) {
    throw new SceneError([
      {
        path: "color",
        message: `invalid hex color ${JSON.stringify(color)}; expected #RGB, #RGBA, #RRGGBB or #RRGGBBAA`,
      },
    ]);
  }
  const digits = color.slice(1);
  const full =
    digits.length <= 4 ? [...digits].map((d) => d + d).join("") : digits;
  const channel = (i: number) =>
    parseInt(full.slice(i * 2, i * 2 + 2) || "ff", 16) / 255;
  return [channel(0), channel(1), channel(2), channel(3)];
}

type StopInput = readonly [at: number, color: ColorInput];

const toColorValue = (value: ColorInput): Color =>
  typeof value === "string" ? hex(value) : value;
const toStops = (stops: ReadonlyArray<StopInput>): ReadonlyArray<PaintStop> =>
  stops.map(([at, color]) => [at, toColorValue(color)]);

export function solid(color: ColorInput): Paint {
  return { kind: "solid", color: toColorValue(color) };
}

export function linear(
  from: Vec,
  to: Vec,
  stops: ReadonlyArray<StopInput>,
): Paint {
  return { kind: "linear", from, to, stops: toStops(stops) };
}

export function radial(
  center: Vec,
  radius: number,
  stops: ReadonlyArray<StopInput>,
): Paint {
  return { kind: "radial", center, radius, stops: toStops(stops) };
}

export function conic(
  center: Vec,
  angle: number,
  stops: ReadonlyArray<StopInput>,
): Paint {
  return { kind: "conic", center, angle, stops: toStops(stops) };
}

class PathBuilderNode {}

function makePathBuilder(
  segments: ReadonlyArray<PathSeg>,
  current: Vec,
  start: Vec,
): PathBuilder {
  return Object.assign(Object.create(PathBuilderNode.prototype), {
    segments,
    move: (to: Vec) =>
      makePathBuilder([...segments, { kind: "move", to }], to, to),
    line: (to: Vec) =>
      makePathBuilder(
        [...segments, { kind: "line", to }],
        to,
        segments.length === 0 ? to : start,
      ),
    quad(cp: Vec, to: Vec) {
      const c1: Vec = [
        current[0] + (2 / 3) * (cp[0] - current[0]),
        current[1] + (2 / 3) * (cp[1] - current[1]),
      ];
      const c2: Vec = [
        to[0] + (2 / 3) * (cp[0] - to[0]),
        to[1] + (2 / 3) * (cp[1] - to[1]),
      ];
      return makePathBuilder(
        [...segments, { kind: "cubic", c1, c2, to }],
        to,
        segments.length === 0 ? current : start,
      );
    },
    cubic: (c1: Vec, c2: Vec, to: Vec) =>
      makePathBuilder(
        [...segments, { kind: "cubic", c1, c2, to }],
        to,
        segments.length === 0 ? current : start,
      ),
    arc(center: Vec, radius: number, startDeg: number, endDeg: number) {
      const a0 = (startDeg * Math.PI) / 180;
      const a1 = (endDeg * Math.PI) / 180;
      const [cx, cy] = center;
      const first: Vec = [
        cx + radius * Math.cos(a0),
        cy + radius * Math.sin(a0),
      ];
      const next: PathSeg[] = [...segments];
      let nextStart = start;
      if (next.length === 0) {
        next.push({ kind: "move", to: first });
        nextStart = first;
      } else if (
        Math.hypot(first[0] - current[0], first[1] - current[1]) > 1e-9
      ) {
        next.push({ kind: "line", to: first });
      }
      const delta = a1 - a0;
      const steps = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
      const step = delta / steps;
      let cursor = first;
      for (let i = 0; i < steps; i++) {
        const t0 = a0 + i * step;
        const t1 = t0 + step;
        const alpha = (4 / 3) * Math.tan((t1 - t0) / 4);
        const p0: Vec = [
          cx + radius * Math.cos(t0),
          cy + radius * Math.sin(t0),
        ];
        const p3: Vec = [
          cx + radius * Math.cos(t1),
          cy + radius * Math.sin(t1),
        ];
        const c1: Vec = [
          p0[0] - alpha * radius * Math.sin(t0),
          p0[1] + alpha * radius * Math.cos(t0),
        ];
        const c2: Vec = [
          p3[0] + alpha * radius * Math.sin(t1),
          p3[1] - alpha * radius * Math.cos(t1),
        ];
        next.push({ kind: "cubic", c1, c2, to: p3 });
        cursor = p3;
      }
      return makePathBuilder(next, cursor, nextStart);
    },
    close: () =>
      makePathBuilder([...segments, { kind: "close" }], start, start),
  });
}

const isPathBuilder = (value: unknown): value is PathBuilder =>
  value instanceof PathBuilderNode;

export function path(): PathBuilder {
  return makePathBuilder([], [0, 0], [0, 0]);
}

const segmentsOf = (input: PathInput): ReadonlyArray<PathSeg> =>
  Array.isArray(input) ? input : (input as PathBuilder).segments;

function toSegmentsBinding(
  input: Value<PathInput>,
): Binding<ReadonlyArray<PathSeg>> {
  if (Array.isArray(input) || isPathBuilder(input)) {
    return { kind: "const", value: segmentsOf(input) };
  }
  return mapBinding(input as Binding<PathInput>, segmentsOf);
}

function pointsToSegments(
  points: ReadonlyArray<Vec>,
  closed: boolean,
): ReadonlyArray<PathSeg> {
  const segments: PathSeg[] = points.map((to, i) =>
    i === 0 ? { kind: "move", to } : { kind: "line", to },
  );
  if (closed && segments.length > 0) segments.push({ kind: "close" });
  return segments;
}

const alwaysTrue: Binding<boolean> = { kind: "const", value: true };
const alwaysFalse: Binding<boolean> = { kind: "const", value: false };

export const time: ClockRef = {
  ref: "clock",
  id: rootClock,
  started: alwaysTrue,
  active: alwaysTrue,
};

export function keyframes<
  const Pairs extends ReadonlyArray<
    readonly [at: number, value: unknown, ease?: Ease]
  >,
>(driver: Driver, ...pairs: Pairs): Binding<Pairs[number][1]> {
  return {
    kind: "keyframes",
    clock: driver.id,
    keyframes: pairs.map(([at, value, ease = easing.linear]) => ({
      at,
      value,
      ease,
    })),
  };
}

type BuilderScalar = number | string | boolean | Vec | Color | Paint;

const isTuple = (
  value: BuilderScalar | Binding<BuilderScalar>,
): value is Vec | Color => Array.isArray(value);

const isBindingValue = <T extends BuilderScalar>(
  value: Value<T>,
): value is Binding<T> => {
  const item: BuilderScalar | Binding<T> = value;
  if (
    typeof item === "number" ||
    typeof item === "string" ||
    typeof item === "boolean" ||
    isTuple(item)
  ) {
    return false;
  }
  switch (item.kind) {
    case "const":
    case "keyframes":
    case "match":
    case "vec":
    case "add":
      return true;
    case "solid":
    case "linear":
    case "radial":
    case "conic":
      return false;
  }
};

const toBinding = <T extends BuilderScalar>(value: Value<T>): Binding<T> =>
  isBindingValue(value) ? value : { kind: "const", value };

function toVecBinding(value: VecValue): Binding<Vec> {
  if (Array.isArray(value)) {
    const x = toBinding<number>(value[0]);
    const y = toBinding<number>(value[1]);
    if (x.kind === "const" && y.kind === "const")
      return { kind: "const", value: [x.value, y.value] };
    return { kind: "vec", x, y };
  }
  return value as Binding<Vec>;
}

function isVecInput(value: Value<number> | VecValue): value is VecValue {
  if (typeof value === "number") return false;
  if (Array.isArray(value)) return true;
  const binding = value as Binding<unknown>;
  switch (binding.kind) {
    case "const":
      return Array.isArray(binding.value);
    case "keyframes":
      return Array.isArray(binding.keyframes[0]?.value);
    case "match": {
      const sample = Object.values(binding.cases)[0] ?? binding.default;
      return (
        sample !== undefined && isVecInput(sample as Value<number> | VecValue)
      );
    }
    case "vec":
      return true;
    case "add":
      return (
        binding.terms.length > 0 &&
        isVecInput(binding.terms[0]! as Value<number> | VecValue)
      );
  }
}

export function format(
  driver: Driver,
  fn: (value: number) => string,
  options: FormatOptions,
): Binding<string> {
  const { step } = options;
  if (!Number.isFinite(step) || step <= 0) {
    throw new SceneError([
      {
        path: "format",
        message: "format step must be a positive finite number",
      },
    ]);
  }
  const from = options.from ?? (driver.ref === "range" ? driver.min : 0);
  const to =
    options.to ??
    (driver.ref === "range" ? driver.max : (driver.duration ?? driver.period));
  if (to === undefined) {
    throw new SceneError([
      {
        path: "format",
        message: "format() requires options.to when driven by time",
      },
    ]);
  }
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
    throw new SceneError([
      {
        path: "format",
        message: "format domain must have finite bounds with from <= to",
      },
    ]);
  }
  const count = Math.floor((to - from) / step + 1e-9);
  const entries: Array<{ readonly at: number; readonly value: string }> = [];
  const push = (at: number) => {
    const value = fn(at);
    const prev = entries[entries.length - 1];
    if (prev !== undefined && prev.value === value) return;
    entries.push({ at, value });
  };
  for (let i = 0; i <= count; i++) push(Math.min(to, from + i * step));
  if (to - (from + count * step) > 1e-9) push(to);
  if (entries.length === 1) return { kind: "const", value: entries[0]!.value };
  return {
    kind: "keyframes",
    clock: driver.id,
    keyframes: entries.map(({ at, value }) => ({
      at,
      value,
      ease: easing.step,
    })),
  };
}

export function match<
  const P extends readonly [ChoiceRef<string>, ...ChoiceRef<string>[]],
  const R,
>(params: P, fn: (...values: ChoiceValues<P>) => R): Binding<UnwrapValue<R>> {
  if (params.length === 0) {
    throw new SceneError([
      { path: "match", message: "match requires at least one choice param" },
    ]);
  }
  const toLeaf = (value: unknown): Binding<unknown> => {
    if (
      Array.isArray(value) &&
      value.length === 2 &&
      (isBindingValue(value[0] as Value<BuilderScalar>) ||
        isBindingValue(value[1] as Value<BuilderScalar>))
    ) {
      return toVecBinding(value as unknown as VecValue);
    }
    return toBinding(value as Value<BuilderScalar>);
  };
  const build = (
    index: number,
    picked: ReadonlyArray<string>,
  ): Binding<unknown> => {
    if (index === params.length)
      return toLeaf(fn(...(picked as unknown as ChoiceValues<P>)));
    const current = params[index]!;
    return {
      kind: "match",
      param: current.id,
      cases: Object.fromEntries(
        current.values.map((val) => [val, build(index + 1, [...picked, val])]),
      ),
    };
  };
  return build(0, []) as Binding<UnwrapValue<R>>;
}

export function add(
  first: Value<number>,
  second: Value<number>,
  ...rest: ReadonlyArray<Value<number>>
): Binding<number>;
export function add(
  first: VecValue,
  second: VecValue,
  ...rest: ReadonlyArray<VecValue>
): Binding<Vec>;
export function add(
  first: Value<number> | VecValue,
  second: Value<number> | VecValue,
  ...rest: ReadonlyArray<Value<number> | VecValue>
): Binding<number> | Binding<Vec> {
  const all = [first, second, ...rest];
  if (all.some(isVecInput)) {
    const flat: Binding<Vec>[] = [];
    let cx = 0;
    let cy = 0;
    for (const item of all) {
      const bound = toVecBinding(item as VecValue);
      if (bound.kind === "const") {
        cx += bound.value[0];
        cy += bound.value[1];
      } else if (bound.kind === "add") {
        for (const term of bound.terms) {
          if (term.kind === "const") {
            cx += term.value[0];
            cy += term.value[1];
          } else {
            flat.push(term);
          }
        }
      } else {
        flat.push(bound);
      }
    }
    if (flat.length === 0) return { kind: "const", value: [cx, cy] };
    if (cx !== 0 || cy !== 0) flat.push({ kind: "const", value: [cx, cy] });
    return flat.length === 1 ? flat[0]! : { kind: "add", terms: flat };
  }
  const flat: Binding<number>[] = [];
  let sum = 0;
  for (const item of all) {
    const bound = toBinding(item as Value<number>);
    if (bound.kind === "const") {
      sum += bound.value;
    } else if (bound.kind === "add") {
      for (const term of bound.terms) {
        if (term.kind === "const") sum += term.value;
        else flat.push(term);
      }
    } else {
      flat.push(bound);
    }
  }
  if (flat.length === 0) return { kind: "const", value: sum };
  if (sum !== 0) flat.push({ kind: "const", value: sum });
  return flat.length === 1 ? flat[0]! : { kind: "add", terms: flat };
}

const toPaint = (value: PaintInput): Paint => {
  if (typeof value === "string") return { kind: "solid", color: hex(value) };
  if (isTuple(value)) return { kind: "solid", color: value };
  return value;
};

function mapBinding<A, B>(
  binding: Binding<A>,
  map: (value: A) => B,
): Binding<B> {
  const anyBinding = binding as Binding<unknown>;
  switch (anyBinding.kind) {
    case "const":
      return { kind: "const", value: map(anyBinding.value as A) };
    case "keyframes":
      return {
        kind: "keyframes",
        clock: anyBinding.clock,
        keyframes: anyBinding.keyframes.map((key) => ({
          ...key,
          value: map(key.value as A),
        })),
      };
    case "match": {
      const cases = Object.fromEntries(
        Object.entries(anyBinding.cases).map(([key, each]) => [
          key,
          mapBinding(each as Binding<A>, map),
        ]),
      );
      return anyBinding.default === undefined
        ? { kind: "match", param: anyBinding.param, cases }
        : {
            kind: "match",
            param: anyBinding.param,
            cases,
            default: mapBinding(anyBinding.default as Binding<A>, map),
          };
    }
    case "vec":
    case "add":
      throw new Error(`cannot map ${anyBinding.kind} binding`);
  }
}

function negateNumber(binding: Binding<number>): Binding<number> {
  if (binding.kind === "add")
    return { kind: "add", terms: binding.terms.map(negateNumber) };
  return mapBinding(binding, (n) => -n);
}

function negateVec(binding: Binding<Vec>): Binding<Vec> {
  if (binding.kind === "vec")
    return {
      kind: "vec",
      x: negateNumber(binding.x),
      y: negateNumber(binding.y),
    };
  if (binding.kind === "add")
    return { kind: "add", terms: binding.terms.map(negateVec) };
  return mapBinding(binding, ([x, y]): Vec => [-x, -y]);
}

const reservedKeys = ["ref", "id", "kind"] as const;

function claim(
  state: BuildState,
  table: string,
  id: string,
  source: Location,
): void {
  if (state.taken.has(id))
    throw new SceneError([
      { path: `${table}.${id}`, message: `${id} is declared twice` },
    ]);
  state.taken.add(id);
  state.sources[id] = source;
}

interface BindableProps {
  readonly offset?: Prop<"offset">;
  readonly pivot?: Prop<"pivot">;
  readonly rotate?: Prop<"rotate">;
  readonly scale?: Prop<"scale">;
  readonly opacity?: Prop<"opacity">;
  readonly visible?: Prop<"visible">;
  readonly size?: Prop<"size">;
  readonly radius?: Prop<"radius">;
  readonly fill?: Prop<"fill">;
  readonly content?: Prop<"content">;
  readonly segments?: Binding<ReadonlyArray<PathSeg>>;
  readonly stroke?: StrokeProps;
}

function propBindings(props: BindableProps): Bindings {
  return {
    ...(props.offset === undefined
      ? {}
      : { offset: toVecBinding(props.offset) }),
    ...(props.pivot === undefined ? {} : { pivot: toVecBinding(props.pivot) }),
    ...(props.rotate === undefined ? {} : { rotate: toBinding(props.rotate) }),
    ...(props.scale === undefined ? {} : { scale: toVecBinding(props.scale) }),
    ...(props.opacity === undefined
      ? {}
      : { opacity: toBinding(props.opacity) }),
    ...(props.visible === undefined
      ? {}
      : { visible: toBinding(props.visible) }),
    ...(props.size === undefined ? {} : { size: toVecBinding(props.size) }),
    ...(props.radius === undefined ? {} : { radius: toBinding(props.radius) }),
    ...(props.fill === undefined
      ? {}
      : { fill: mapBinding(toBinding(props.fill), toPaint) }),
    ...(props.content === undefined
      ? {}
      : { content: toBinding(props.content) }),
    ...(props.segments === undefined ? {} : { segments: props.segments }),
    ...(props.stroke?.width === undefined
      ? {}
      : { strokeWidth: toBinding(props.stroke.width) }),
    ...(props.stroke?.color === undefined
      ? {}
      : {
          strokeColor: mapBinding(toBinding(props.stroke.color), toColorValue),
        }),
    ...(props.stroke?.trim === undefined
      ? {}
      : { strokeTrim: toVecBinding(props.stroke.trim) }),
  };
}

function strokeStyleOf(
  stroke: StrokeProps | undefined,
): StrokeStyle | undefined {
  if (stroke === undefined) return undefined;
  const style: StrokeStyle = {
    ...(stroke.cap !== undefined ? { cap: stroke.cap } : {}),
    ...(stroke.join !== undefined ? { join: stroke.join } : {}),
    ...(stroke.dash !== undefined && stroke.dash.length > 0
      ? { dash: [...stroke.dash] }
      : {}),
  };
  return Object.keys(style).length > 0 ? style : undefined;
}

function resolveStart(
  state: BuildState,
  id: string,
  options: SpanOptions,
  parent: string,
): number {
  if (options.start !== undefined && options.after !== undefined) {
    throw new SceneError([
      {
        path: `clocks.${id}`,
        message: "specify either start or after, not both",
      },
    ]);
  }
  if (options.after === undefined) return options.start ?? 0;
  const before = own(state.clocks, options.after.id);
  if (before?.kind !== "span" || before.parent !== parent) {
    throw new SceneError([
      {
        path: `clocks.${id}`,
        message: `can only start after a span with the same parent, not ${options.after.id}`,
      },
    ]);
  }
  return before.start + before.duration + (options.gap ?? 0);
}

function spanBindings(
  parent: string,
  start: number,
  duration: number,
): { readonly started: Binding<boolean>; readonly active: Binding<boolean> } {
  const started: Binding<boolean> =
    start <= 0
      ? alwaysTrue
      : {
          kind: "keyframes",
          clock: parent,
          keyframes: [
            { at: 0, value: false, ease: easing.step },
            { at: start, value: true, ease: easing.linear },
          ],
        };
  let active: Binding<boolean>;
  if (duration <= 0) active = alwaysFalse;
  else if (start <= 0)
    active = {
      kind: "keyframes",
      clock: parent,
      keyframes: [
        { at: 0, value: true, ease: easing.step },
        { at: start + duration, value: false, ease: easing.linear },
      ],
    };
  else
    active = {
      kind: "keyframes",
      clock: parent,
      keyframes: [
        { at: 0, value: false, ease: easing.step },
        { at: start, value: true, ease: easing.step },
        { at: start + duration, value: false, ease: easing.linear },
      ],
    };
  return { started, active };
}

function choiceRef<V extends string>(
  id: string,
  values: ReadonlyArray<V>,
): ChoiceRef<V> {
  function match<const C extends { readonly [K in V]: Value<unknown> }>(
    cases: C,
  ): Binding<UnwrapValue<C[V]>>;
  function match<
    const C extends { readonly [K in V]?: Value<unknown> },
    const D,
  >(
    cases: C,
    options: { readonly default: Value<D> },
  ): Binding<UnwrapValue<C[keyof C]> | D>;
  function match(
    cases: Readonly<Record<string, Value<BuilderScalar> | undefined>>,
    options?: { readonly default?: Value<BuilderScalar> },
  ): Binding<BuilderScalar> {
    const entries = Object.entries(cases).flatMap(([value, each]) =>
      each === undefined ? [] : ([[value, toBinding(each)]] as const),
    );
    const base = {
      kind: "match",
      param: id,
      cases: Object.fromEntries(entries),
    } as const;
    return options?.default === undefined
      ? base
      : { ...base, default: toBinding(options.default) };
  }
  return {
    ref: "choice",
    id,
    values,
    match,
    is(...picked: ReadonlyArray<V>): Binding<boolean> {
      return {
        kind: "match",
        param: id,
        cases: Object.fromEntries(
          picked.map((value) => [
            value,
            { kind: "const", value: true } as const,
          ]),
        ),
        default: { kind: "const", value: false },
      };
    },
  };
}

function clipShapeOf(shape: ClipProps["shape"]): ClipShape {
  if (shape === undefined || shape === "rect") return { kind: "rect" };
  if (shape === "ellipse") return { kind: "ellipse" };
  return { kind: "path", segments: segmentsOf(shape) };
}

function attachMembers(
  ref: LayerRef<"group">,
  result: GroupMembers | void,
): LayerRef<"group"> {
  if (result === undefined) return ref;
  for (const key of reservedKeys) {
    if (Object.hasOwn(result, key)) {
      throw new SceneError([
        {
          path: `layers.${ref.id}`,
          message: `${ref.kind} return key "${key}" collides with LayerRef`,
        },
      ]);
    }
  }
  return { ...result, ...ref };
}

function validateZoomBinding(binding: Binding<number>, path: string): void {
  switch (binding.kind) {
    case "const":
      if (!Number.isFinite(binding.value) || binding.value <= 0) {
        throw new SceneError([
          { path, message: "camera zoom must be a positive finite number" },
        ]);
      }
      return;
    case "keyframes":
      for (const kf of binding.keyframes) {
        if (!Number.isFinite(kf.value) || kf.value <= 0) {
          throw new SceneError([
            { path, message: "camera zoom must be a positive finite number" },
          ]);
        }
      }
      return;
    case "match":
      for (const each of Object.values(binding.cases))
        validateZoomBinding(each, path);
      if (binding.default !== undefined)
        validateZoomBinding(binding.default, path);
      return;
    case "add":
      for (const term of binding.terms) validateZoomBinding(term, path);
      return;
  }
}

function makeScope(
  state: BuildState,
  prefix: string,
  container: string,
): Scope {
  const full = (id: string) => `${prefix}${id}`;
  const parentId = (driver: Driver | undefined) => driver?.id ?? rootClock;

  const declareLayer = <K extends Layer["kind"]>(
    id: string,
    layer: Extract<Layer, { kind: K }>,
    props: BindableProps & { readonly bleed?: true },
    source: Location,
  ): LayerRef<K> => {
    const layerId = full(id);
    claim(state, "layers", layerId, source);
    state.layers[layerId] = props.bleed ? { ...layer, bleed: true } : layer;
    state.children.get(container)!.push(layerId);
    state.parents.set(layerId, container);
    if (layer.kind === "group") state.children.set(layerId, []);
    const bound = propBindings(props);
    if (Object.keys(bound).length > 0) state.bindings[layerId] = bound;
    return { ref: "layer", id: layerId, kind: layer.kind };
  };

  const declareGroupLayer = (
    id: string,
    props: GroupProps,
    source: Location,
  ): LayerRef<"group"> =>
    declareLayer(
      id,
      props.clip !== undefined
        ? { kind: "group", children: [], clip: clipShapeOf(props.clip.shape) }
        : { kind: "group", children: [] },
      props.clip !== undefined
        ? {
            ...props,
            ...(props.clip.size !== undefined ? { size: props.clip.size } : {}),
            ...(props.clip.radius !== undefined
              ? { radius: props.clip.radius }
              : {}),
          }
        : props,
      source,
    );

  const declareTextLayer = (
    id: string,
    props: TextProps,
    source: Location,
  ): LayerRef<"text"> => {
    const { fontSize = 16, weight = 400, anchor = "middle" } = props;
    const stack = stackOf(state.fonts, weight);
    if (stack.length === 0) {
      throw new SceneError([
        {
          path: `layers.${full(id)}`,
          message:
            "text layer requires at least one font in scene options.fonts",
        },
      ]);
    }
    const font = stack.map((face) => face.family).join(", ");
    const strings = stringsOf(state.params, toBinding(props.content));
    const issues = strings.flatMap((text) =>
      uncovered(stack, text).map((char) => ({
        path: `layers.${full(id)}`,
        message: `${font} has no glyph for ${JSON.stringify(char)}`,
      })),
    );
    if (issues.length > 0) throw new SceneError(issues);
    return declareLayer(
      id,
      {
        kind: "text",
        font,
        fontSize,
        weight,
        anchor,
        baseline: baselineOf(stack, fontSize),
        metrics: Object.fromEntries(
          strings.map((text) => [text, boxOf(stack, fontSize, anchor, text)]),
        ),
        ...(props.allowOverlap ? { allowOverlap: true } : {}),
        ...(props.decorative ? { decorative: true } : {}),
      },
      props,
      source,
    );
  };

  const declareClock = (
    id: string,
    clock: Clock,
    source: Location,
  ): ClockRef => {
    claim(state, "clocks", id, source);
    state.clocks[id] = clock;
    const flags =
      clock.kind === "span"
        ? spanBindings(clock.parent, clock.start, clock.duration)
        : { started: alwaysTrue, active: alwaysTrue };
    return clock.kind === "span"
      ? { ref: "clock", id, ...flags, duration: clock.duration }
      : { ref: "clock", id, ...flags, period: clock.period };
  };

  function buildGroup<T extends GroupMembers | void = void>(
    id: string,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  function buildGroup<T extends GroupMembers | void = void>(
    id: string,
    props: GroupProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  function buildGroup(
    id: string,
    second: GroupProps | ((g: Scope) => GroupMembers | void),
    third?: (g: Scope) => GroupMembers | void,
  ): LayerRef<"group"> {
    const source = caller();
    const props = typeof second === "function" ? {} : second;
    const body = typeof second === "function" ? second : third!;
    const ref = declareGroupLayer(id, props, source);
    const result = body(makeScope(state, `${ref.id}/`, ref.id));
    return attachMembers(ref, result);
  }

  const buildBox = (
    id: string,
    props: BoxProps,
    kind: "box" | "badge",
    source: Location,
  ): BoxRef => {
    const defaultPadding: Vec = kind === "badge" ? [12, 6] : [18, 12];
    const [px, py] = normalizePadding(
      props.padding,
      defaultPadding,
      `layers.${full(id)}.padding`,
    );
    if (
      props.minSize !== undefined &&
      (!Number.isFinite(props.minSize[0]) ||
        !Number.isFinite(props.minSize[1]) ||
        props.minSize[0] < 0 ||
        props.minSize[1] < 0)
    ) {
      throw new SceneError([
        {
          path: `layers.${full(id)}.minSize`,
          message: "minSize must be non-negative finite numbers",
        },
      ]);
    }
    const fontSize = props.fontSize ?? (kind === "badge" ? 12 : 14);
    const weight = props.weight ?? 600;
    const stack = stackOf(state.fonts, weight);
    if (stack.length === 0) {
      throw new SceneError([
        {
          path: `layers.${full(id)}`,
          message:
            "text layer requires at least one font in scene options.fonts",
        },
      ]);
    }
    const font = stack.map((face) => face.family).join(", ");
    const strings = stringsOf(state.params, toBinding(props.label));
    const missing = strings.flatMap((text) =>
      uncovered(stack, text).map((char) => ({
        path: `layers.${full(id)}/label`,
        message: `${font} has no glyph for ${JSON.stringify(char)}`,
      })),
    );
    if (missing.length > 0) throw new SceneError(missing);
    let maxW = 0;
    let maxH = 0;
    for (const text of strings) {
      const m = boxOf(stack, fontSize, "middle", text);
      maxW = Math.max(maxW, m.max[0] - m.min[0]);
      maxH = Math.max(maxH, m.max[1] - m.min[1]);
    }
    const autoSize: Vec = [
      Math.max(props.minSize?.[0] ?? 0, Math.ceil(maxW + px * 2)),
      Math.max(props.minSize?.[1] ?? 0, Math.ceil(maxH + py * 2)),
    ];
    const resolvedSize = props.size ?? autoSize;
    const defaultRadius =
      kind === "badge"
        ? (Array.isArray(resolvedSize) ? resolvedSize[1] : autoSize[1]) / 2
        : 10;
    const ref = declareGroupLayer(
      id,
      {
        ...(props.offset !== undefined ? { offset: props.offset } : {}),
        ...(props.pivot !== undefined ? { pivot: props.pivot } : {}),
        ...(props.rotate !== undefined ? { rotate: props.rotate } : {}),
        ...(props.scale !== undefined ? { scale: props.scale } : {}),
        ...(props.opacity !== undefined ? { opacity: props.opacity } : {}),
        ...(props.visible !== undefined ? { visible: props.visible } : {}),
        ...(props.bleed ? { bleed: true } : {}),
      },
      source,
    );
    const childPrefix = `${ref.id}/`;
    const declareChild = <K extends Layer["kind"]>(
      childId: string,
      layer: Extract<Layer, { kind: K }>,
      childProps: BindableProps,
    ): LayerRef<K> => {
      const fullChild = `${childPrefix}${childId}`;
      claim(state, "layers", fullChild, source);
      state.layers[fullChild] = layer;
      state.children.get(ref.id)!.push(fullChild);
      state.parents.set(fullChild, ref.id);
      const bound = propBindings(childProps);
      if (Object.keys(bound).length > 0) state.bindings[fullChild] = bound;
      return { ref: "layer", id: fullChild, kind: layer.kind };
    };
    const boxStroke = strokeStyleOf(props.stroke);
    const box = declareChild(
      "box",
      boxStroke !== undefined
        ? { kind: "rect", stroke: boxStroke }
        : { kind: "rect" },
      {
        size: resolvedSize,
        radius: props.radius ?? defaultRadius,
        ...(props.fill !== undefined ? { fill: props.fill } : {}),
        ...(props.stroke !== undefined ? { stroke: props.stroke } : {}),
      },
    );
    const label = declareChild(
      "label",
      {
        kind: "text",
        font,
        fontSize,
        weight,
        anchor: "middle",
        baseline: baselineOf(stack, fontSize),
        metrics: Object.fromEntries(
          strings.map((text) => [text, boxOf(stack, fontSize, "middle", text)]),
        ),
        ...(props.allowOverlap ? { allowOverlap: true } : {}),
        ...(props.decorative ? { decorative: true } : {}),
      },
      {
        content: props.label,
        ...(props.labelFill !== undefined ? { fill: props.labelFill } : {}),
      },
    );
    return { ...ref, box, label };
  };

  function buildStack<T extends GroupMembers | void = void>(
    id: string,
    props: StackProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T {
    const source = caller();
    const ref = declareGroupLayer(id, props, source);
    const result = body(makeScope(state, `${ref.id}/`, ref.id));
    layoutStack(
      state,
      ref.id,
      props.direction,
      props.gap ?? 0,
      props.align ?? "center",
    );
    return attachMembers(ref, result) as [T] extends [void]
      ? LayerRef<"group">
      : LayerRef<"group"> & T;
  }

  function buildGrid<T extends GroupMembers | void = void>(
    id: string,
    props: GridProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T {
    const source = caller();
    const ref = declareGroupLayer(id, props, source);
    const result = body(makeScope(state, `${ref.id}/`, ref.id));
    layoutGrid(
      state,
      ref.id,
      props.columns,
      props.gap ?? 0,
      props.align ?? "center",
    );
    return attachMembers(ref, result) as [T] extends [void]
      ? LayerRef<"group">
      : LayerRef<"group"> & T;
  }

  function buildConnect(
    id: string,
    from: LayerRef | Vec,
    to: LayerRef | Vec,
    props: ConnectProps = {},
    source: Location,
  ): ConnectRef {
    const geom = resolveConnectGeometry(
      state,
      container,
      from,
      to,
      props.fromSide ?? "auto",
      props.toSide ?? "auto",
      props.route ?? "straight",
      props.arrow ?? "end",
      props.arrowSize ?? 8,
      `layers.${full(id)}`,
    );

    let drawClock: ClockRef | undefined;
    if (props.draw === undefined) drawClock = undefined;
    else if ("ref" in props.draw) drawClock = props.draw;
    else drawClock = props.draw.clock;
    const drawEase =
      props.draw === undefined || "ref" in props.draw
        ? easing.out
        : (props.draw.ease ?? easing.out);
    const drawDuration =
      drawClock === undefined
        ? 0
        : (() => {
            const def = own(state.clocks, drawClock.id);
            if (def?.kind === "span")
              return def.duration > 0 ? def.duration : 1;
            if (def?.kind === "loop") return def.period;
            return state.duration > 0 ? state.duration : 1;
          })();

    const strokeColor = props.stroke?.color ?? "#64748b";
    const strokeProps: StrokeProps = {
      ...props.stroke,
      width: props.stroke?.width ?? 2,
      color: strokeColor,
      ...(props.stroke?.trim === undefined && drawClock !== undefined
        ? {
            trim: keyframes(
              drawClock,
              [0, [0, 0] as const, drawEase],
              [drawDuration, [0, 1] as const],
            ),
          }
        : {}),
    };
    const lineStroke = strokeStyleOf(strokeProps);

    const ref = declareGroupLayer(
      id,
      {
        ...(props.offset !== undefined ? { offset: props.offset } : {}),
        ...(props.pivot !== undefined ? { pivot: props.pivot } : {}),
        ...(props.rotate !== undefined ? { rotate: props.rotate } : {}),
        ...(props.scale !== undefined ? { scale: props.scale } : {}),
        ...(props.opacity !== undefined ? { opacity: props.opacity } : {}),
        ...(props.visible !== undefined ? { visible: props.visible } : {}),
        ...(props.bleed ? { bleed: true } : {}),
      },
      source,
    );

    const childPrefix = `${ref.id}/`;
    const declareChild = <K extends Layer["kind"]>(
      childId: string,
      layer: Extract<Layer, { kind: K }>,
      childProps: BindableProps,
    ): LayerRef<K> => {
      const fullChild = `${childPrefix}${childId}`;
      claim(state, "layers", fullChild, source);
      state.layers[fullChild] = layer;
      state.children.get(ref.id)!.push(fullChild);
      state.parents.set(fullChild, ref.id);
      const bound = propBindings(childProps);
      if (Object.keys(bound).length > 0) state.bindings[fullChild] = bound;
      return { ref: "layer", id: fullChild, kind: layer.kind };
    };

    const line = declareChild(
      "line",
      lineStroke !== undefined
        ? { kind: "path", stroke: lineStroke }
        : { kind: "path" },
      {
        segments: { kind: "const", value: geom.lineSegments },
        stroke: strokeProps,
      },
    );

    const arrowStart =
      geom.arrowStartSegments === undefined
        ? undefined
        : declareChild(
            "arrowStart",
            { kind: "path" },
            {
              segments: { kind: "const", value: geom.arrowStartSegments },
              fill: strokeColor,
              ...(drawClock !== undefined
                ? { visible: drawClock.started }
                : {}),
            },
          );

    const arrowEnd =
      geom.arrowEndSegments === undefined
        ? undefined
        : declareChild(
            "arrowEnd",
            { kind: "path" },
            {
              segments: { kind: "const", value: geom.arrowEndSegments },
              fill: strokeColor,
              ...(drawClock !== undefined
                ? {
                    opacity: keyframes(
                      drawClock,
                      [0, 0, easing.step],
                      [drawDuration * 0.85, 0, easing.out],
                      [drawDuration, 1],
                    ),
                  }
                : {}),
            },
          );

    let label: LayerRef<"text"> | undefined;
    if (props.label !== undefined) {
      let labelSpec: ConnectLabelProps;
      if (typeof props.label === "string") labelSpec = { content: props.label };
      else if ("content" in props.label) labelSpec = props.label;
      else labelSpec = { content: props.label };
      const fontSize = labelSpec.fontSize ?? 12;
      const weight = labelSpec.weight ?? 500;
      const stack = stackOf(state.fonts, weight);
      if (stack.length === 0) {
        throw new SceneError([
          {
            path: `layers.${ref.id}/label`,
            message:
              "text layer requires at least one font in scene options.fonts",
          },
        ]);
      }
      const font = stack.map((face) => face.family).join(", ");
      const strings = stringsOf(state.params, toBinding(labelSpec.content));
      const missing = strings.flatMap((text) =>
        uncovered(stack, text).map((char) => ({
          path: `layers.${ref.id}/label`,
          message: `${font} has no glyph for ${JSON.stringify(char)}`,
        })),
      );
      if (missing.length > 0) throw new SceneError(missing);
      const dx = labelSpec.offset?.[0] ?? 0;
      const dy = labelSpec.offset?.[1] ?? -12;
      label = declareChild(
        "label",
        {
          kind: "text",
          font,
          fontSize,
          weight,
          anchor: "middle",
          baseline: baselineOf(stack, fontSize),
          metrics: Object.fromEntries(
            strings.map((text) => [
              text,
              boxOf(stack, fontSize, "middle", text),
            ]),
          ),
          ...(labelSpec.allowOverlap ? { allowOverlap: true } : {}),
          ...(labelSpec.decorative ? { decorative: true } : {}),
        },
        {
          content: labelSpec.content,
          offset: [geom.midpoint[0] + dx, geom.midpoint[1] + dy],
          fill: labelSpec.fill ?? strokeColor,
        },
      );
    }

    return {
      ...ref,
      line,
      ...(arrowStart !== undefined ? { arrowStart } : {}),
      ...(arrowEnd !== undefined ? { arrowEnd } : {}),
      ...(label !== undefined ? { label } : {}),
    };
  }

  function buildCamera<T extends GroupMembers | void = void>(
    id: string,
    props: CameraProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T {
    const source = caller();
    const viewport = props.viewport ?? state.size;
    if (
      !Number.isFinite(viewport[0]) ||
      !Number.isFinite(viewport[1]) ||
      viewport[0] <= 0 ||
      viewport[1] <= 0
    ) {
      throw new SceneError([
        {
          path: `layers.${full(id)}.viewport`,
          message: "camera viewport must be two positive finite numbers",
        },
      ]);
    }
    const center: Vec = [viewport[0] / 2, viewport[1] / 2];
    const zoomBinding =
      props.zoom === undefined ? undefined : toBinding(props.zoom);
    if (zoomBinding !== undefined) {
      validateZoomBinding(zoomBinding, `layers.${full(id)}.zoom`);
    }
    let scaleBinding: Binding<Vec> | undefined;
    if (zoomBinding === undefined) scaleBinding = undefined;
    else if (zoomBinding.kind === "add")
      scaleBinding = { kind: "vec", x: zoomBinding, y: zoomBinding };
    else scaleBinding = mapBinding(zoomBinding, (z): Vec => [z, z]);
    const rotateBinding =
      props.rotate === undefined
        ? undefined
        : negateNumber(toBinding(props.rotate));
    const focusBinding = toVecBinding(props.focus ?? center);
    const panOffset = negateVec(focusBinding);

    const outerRef = declareGroupLayer(
      id,
      {
        offset: center,
        ...(scaleBinding !== undefined ? { scale: scaleBinding } : {}),
        ...(rotateBinding !== undefined ? { rotate: rotateBinding } : {}),
        ...(props.opacity !== undefined ? { opacity: props.opacity } : {}),
        ...(props.visible !== undefined ? { visible: props.visible } : {}),
        ...(props.clip !== undefined ? { clip: props.clip } : {}),
        ...(props.bleed ? { bleed: true } : {}),
      },
      source,
    );

    const panId = `${outerRef.id}/pan`;
    claim(state, "layers", panId, source);
    state.layers[panId] = { kind: "group", children: [] };
    state.children.get(outerRef.id)!.push(panId);
    state.parents.set(panId, outerRef.id);
    state.children.set(panId, []);
    state.bindings[panId] = { offset: panOffset };

    const result = body(makeScope(state, `${outerRef.id}/`, panId));
    return attachMembers(outerRef, result) as [T] extends [void]
      ? LayerRef<"group">
      : LayerRef<"group"> & T;
  }

  const self: Scope = {
    layer: { ref: "layer", id: container, kind: "group" },
    group: buildGroup,
    rect: (id, props = {}) => {
      const stroke = strokeStyleOf(props.stroke);
      return declareLayer(
        id,
        stroke !== undefined ? { kind: "rect", stroke } : { kind: "rect" },
        props,
        caller(),
      );
    },
    ellipse: (id, props = {}) => {
      const stroke = strokeStyleOf(props.stroke);
      return declareLayer(
        id,
        stroke !== undefined
          ? { kind: "ellipse", stroke }
          : { kind: "ellipse" },
        props,
        caller(),
      );
    },
    path: (id, props) => {
      const stroke = strokeStyleOf(props.stroke);
      const segments: Binding<ReadonlyArray<PathSeg>> =
        props.segments !== undefined
          ? toSegmentsBinding(props.segments)
          : {
              kind: "const",
              value: pointsToSegments(props.points, props.closed ?? false),
            };
      return declareLayer(
        id,
        stroke !== undefined ? { kind: "path", stroke } : { kind: "path" },
        { ...props, segments },
        caller(),
      );
    },
    text: (id, props) => declareTextLayer(id, props, caller()),
    image: (id, props) =>
      declareLayer(id, { kind: "image", src: props.src }, props, caller()),
    box: (id, props) => buildBox(id, props, "box", caller()),
    badge: (id, props) => buildBox(id, props, "badge", caller()),
    stack: buildStack,
    grid: buildGrid,
    align: (targets, options) => alignLayers(state, targets, options),
    attach: (target, anchor, options) => {
      attachLayer(state, target, anchor, options);
      return target;
    },
    connect: (id, from, to, props) =>
      buildConnect(id, from, to, props, caller()),
    camera: buildCamera,
    span(id, options) {
      const source = caller();
      const clockId = full(id);
      const parent = parentId(options.parent);
      const start = resolveStart(state, clockId, options, parent);
      return declareClock(
        clockId,
        { kind: "span", parent, start, duration: options.duration },
        source,
      );
    },
    stagger(id, options: StaggerOptions) {
      const source = caller();
      const parent = parentId(options.parent);
      const base = resolveStart(state, full(id), options, parent);
      return Array.from({ length: options.count }, (_, i) =>
        declareClock(
          `${full(id)}/${i}`,
          {
            kind: "span",
            parent,
            start: base + i * options.step,
            duration: options.duration,
          },
          source,
        ),
      );
    },
    loop(id, options) {
      return declareClock(
        full(id),
        {
          kind: "loop",
          parent: parentId(options.parent),
          period: options.period,
          ...(options.phase !== undefined && options.phase !== 0
            ? { phase: options.phase }
            : {}),
        },
        caller(),
      );
    },
    choice<const V extends string>(
      id: string,
      values: ReadonlyArray<V>,
      options: { readonly initial?: NoInfer<V> } = {},
    ): ChoiceRef<V> {
      const source = caller();
      const paramId = full(id);
      claim(state, "params", paramId, source);
      state.params[paramId] = {
        kind: "choice",
        values: [...values],
        initial: options.initial ?? values[0] ?? "",
      };
      return choiceRef(paramId, values);
    },
    range(id, options): RangeRef {
      const source = caller();
      const paramId = full(id);
      claim(state, "params", paramId, source);
      state.params[paramId] = {
        kind: "range",
        min: options.min,
        max: options.max,
        initial: options.initial ?? options.min,
      };
      return { ref: "range", id: paramId, min: options.min, max: options.max };
    },
  };
  return self;
}

const rootId = "root";

export function measureText(
  content: string,
  style: TextStyle = {},
): TextMetrics {
  const {
    fontSize = 16,
    weight = 400,
    anchor = "middle",
    fonts = inter,
  } = style;
  if (!Number.isFinite(fontSize) || fontSize <= 0) {
    throw new SceneError([
      {
        path: "measureText.fontSize",
        message: "fontSize must be a positive finite number",
      },
    ]);
  }
  if (!Number.isFinite(weight) || weight <= 0) {
    throw new SceneError([
      {
        path: "measureText.weight",
        message: "weight must be a positive finite number",
      },
    ]);
  }
  const stack = stackOf(fonts, weight);
  if (stack.length === 0) {
    throw new SceneError([
      {
        path: "measureText.fonts",
        message: "measureText requires at least one font",
      },
    ]);
  }
  const font = stack.map((face) => face.family).join(", ");
  const missing = uncovered(stack, content);
  if (missing.length > 0) {
    throw new SceneError(
      missing.map((char) => ({
        path: "measureText.content",
        message: `${font} has no glyph for ${JSON.stringify(char)}`,
      })),
    );
  }
  const box = boxOf(stack, fontSize, anchor, content);
  return {
    box,
    width: box.max[0] - box.min[0],
    height: box.max[1] - box.min[1],
    baseline: baselineOf(stack, fontSize),
  };
}

export function scene<R>(
  options: SceneOptions,
  body: (s: Scope) => R,
  checks?:
    | ((refs: R, scene: Scene<R>) => ReadonlyArray<Check>)
    | ReadonlyArray<Check>,
): Scene<R> {
  const state: BuildState = {
    size: options.size,
    duration: options.duration ?? 0,
    layers: { [rootId]: { kind: "group", children: [] } },
    children: new Map([[rootId, []]]),
    parents: new Map(),
    bindings: {},
    clocks: {},
    params: {},
    sources: {},
    taken: new Set([rootId]),
    fonts: options.fonts ?? inter,
  };
  const refs = body(makeScope(state, "", rootId));
  const layers = Object.fromEntries(
    Object.entries(state.layers).map(([id, layer]): [string, Layer] => {
      if (layer.kind === "group")
        return [
          id,
          {
            kind: "group",
            children: state.children.get(id) ?? [],
            ...(layer.clip !== undefined ? { clip: layer.clip } : {}),
            ...(layer.bleed ? { bleed: true } : {}),
          },
        ];
      return [id, layer];
    }),
  );
  const draft: SceneIR = {
    size: options.size,
    duration: options.duration ?? 0,
    root: rootId,
    layers,
    bindings: state.bindings as Readonly<Record<string, Bindings>>,
    clocks: state.clocks,
    params: state.params,
  };
  const issues = validateIR(draft);
  if (issues.length > 0) throw new SceneError(issues);
  const ir: SceneIR = JSON.parse(JSON.stringify(draft));
  const base = mkScene({ ir, refs, sources: state.sources, checks: [] });
  if (checks === undefined)
    return mkScene({
      ir,
      refs,
      sources: state.sources,
      checks: defaultChecks(base),
    });
  const list = typeof checks === "function" ? checks(refs, base) : checks;
  return mkScene({ ir, refs, sources: state.sources, checks: [...list] });
}
