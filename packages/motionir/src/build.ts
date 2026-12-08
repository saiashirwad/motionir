import { estimateTextSize } from "./evaluate.ts";
import {
  time as timeId,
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
  type Param,
  type PathSeg,
  type SceneIR,
  type Vec,
} from "./ir.ts";
import {
  SceneError,
  type ChoiceRef,
  type ClipProps,
  type ClockRef,
  type ColorInput,
  type Driver,
  type GroupMembers,
  type GroupProps,
  type LayerRef,
  type PathBuilder,
  type PathInput,
  type RangeRef,
  type Scene,
  type SceneOptions,
  type Scope,
  type SpanOptions,
  type StaggerOptions,
  type UnwrapValue,
  type Value,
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

export function hex(color: string): Color {
  const digits = color.replace("#", "");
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

function makePathBuilder(
  segments: ReadonlyArray<PathSeg>,
  current: Vec,
  start: Vec,
): PathBuilder {
  return {
    segments,
    move: (to) => makePathBuilder([...segments, { kind: "move", to }], to, to),
    line: (to) =>
      makePathBuilder(
        [...segments, { kind: "line", to }],
        to,
        segments.length === 0 ? to : start,
      ),
    quad(cp, to) {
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
    cubic: (c1, c2, to) =>
      makePathBuilder(
        [...segments, { kind: "cubic", c1, c2, to }],
        to,
        segments.length === 0 ? current : start,
      ),
    arc(center, radius, startDeg, endDeg) {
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
  };
}

export function path(): PathBuilder {
  return makePathBuilder([], [0, 0], [0, 0]);
}

const segmentsOf = (input: PathInput): ReadonlyArray<PathSeg> =>
  Array.isArray(input) ? input : (input as PathBuilder).segments;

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
  id: timeId,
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

const srcDir = new URL(".", import.meta.url).pathname;

function caller(): Location {
  const frames = (new Error().stack ?? "").split("\n").slice(1);
  const found = frames
    .map((line) => line.match(/\(?([^()\s]+):(\d+):(\d+)\)?$/))
    .find(
      (match) =>
        match !== null &&
        match[1]!.includes("/") &&
        !match[1]!.includes(srcDir),
    );
  return found === null || found === undefined
    ? { file: "unknown", line: 0, column: 0 }
    : {
        file: found[1]!.replace(/^file:\/\//, ""),
        line: Number(found[2]),
        column: Number(found[3]),
      };
}

const isBinding = (value: unknown): value is Binding<unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  "kind" in value &&
  ((value as { readonly kind: unknown }).kind === "const" ||
    (value as { readonly kind: unknown }).kind === "keyframes" ||
    (value as { readonly kind: unknown }).kind === "match");

const toBinding = <T>(value: Value<T>): Binding<T> =>
  isBinding(value)
    ? (value as Binding<T>)
    : { kind: "const", value: value as T };

function toPaint(value: unknown): unknown {
  if (typeof value === "string") return { kind: "solid", color: hex(value) };
  if (Array.isArray(value)) return { kind: "solid", color: value };
  return value;
}

function mapBinding(
  binding: Binding<unknown>,
  map: (value: unknown) => unknown,
): Binding<unknown> {
  switch (binding.kind) {
    case "const":
      return { kind: "const", value: map(binding.value) };
    case "keyframes":
      return {
        kind: "keyframes",
        clock: binding.clock,
        keyframes: binding.keyframes.map((key) => ({
          ...key,
          value: map(key.value),
        })),
      };
    case "match": {
      const cases = Object.fromEntries(
        Object.entries(binding.cases).map(([key, each]) => [
          key,
          mapBinding(each, map),
        ]),
      );
      return binding.default === undefined
        ? { kind: "match", param: binding.param, cases }
        : {
            kind: "match",
            param: binding.param,
            cases,
            default: mapBinding(binding.default, map),
          };
    }
  }
}

export function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const each of Object.values(value)) freeze(each);
  }
  return value;
}

interface State {
  readonly layers: Record<string, Layer>;
  readonly children: Map<string, string[]>;
  readonly bindings: Record<string, Record<string, Binding<unknown>>>;
  readonly clocks: Record<string, Clock>;
  readonly params: Record<string, Param>;
  readonly sources: Record<string, Location>;
  readonly taken: Set<string>;
}

const structural = new Set([
  "points",
  "closed",
  "segments",
  "shape",
  "font",
  "fontSize",
  "weight",
  "src",
  "stroke",
]);
const reservedKeys = ["ref", "id", "kind"] as const;

function claim(
  state: State,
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

function propBindings(props: object): Record<string, Binding<unknown>> {
  const out: Record<string, Binding<unknown>> = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || structural.has(key)) continue;
    const binding = toBinding(value);
    out[key] = key === "fill" ? mapBinding(binding, toPaint) : binding;
  }
  const stroke = (
    props as {
      readonly stroke?: {
        readonly width?: Value<number>;
        readonly color?: Value<ColorInput>;
      };
    }
  ).stroke;
  if (stroke?.width !== undefined) out.strokeWidth = toBinding(stroke.width);
  if (stroke?.color !== undefined)
    out.strokeColor = mapBinding(toBinding(stroke.color), (v) =>
      typeof v === "string" ? hex(v) : v,
    );
  return out;
}

function resolveStart(
  state: State,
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
  const before = state.clocks[options.after.id];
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
  const active: Binding<boolean> =
    duration <= 0
      ? alwaysFalse
      : start <= 0
        ? {
            kind: "keyframes",
            clock: parent,
            keyframes: [
              { at: 0, value: true, ease: easing.step },
              { at: start + duration, value: false, ease: easing.linear },
            ],
          }
        : {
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
  return {
    ref: "choice",
    id,
    values,
    match<
      const C extends { readonly [K in V]?: Value<unknown> },
      const D = never,
    >(
      cases: C,
      options?: { readonly default?: Value<D> },
    ): Binding<UnwrapValue<C[keyof C]> | D> {
      type Out = UnwrapValue<C[keyof C]> | D;
      const entries = Object.entries(cases).map(
        ([value, each]) => [value, toBinding(each as Value<Out>)] as const,
      );
      const base = {
        kind: "match",
        param: id,
        cases: Object.fromEntries(entries),
      } as const;
      return options?.default === undefined
        ? base
        : { ...base, default: toBinding(options.default as Value<Out>) };
    },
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

function attachMembers<K extends "group" | "clip">(
  ref: LayerRef<K>,
  result: unknown,
): LayerRef<K> {
  if (result === undefined) return ref;
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    throw new SceneError([
      {
        path: `layers.${ref.id}`,
        message: `${ref.kind} body must return a plain object or void`,
      },
    ]);
  }
  const members = result as GroupMembers;
  for (const key of reservedKeys) {
    if (Object.hasOwn(members, key)) {
      throw new SceneError([
        {
          path: `layers.${ref.id}`,
          message: `${ref.kind} return key "${key}" collides with LayerRef`,
        },
      ]);
    }
  }
  return { ...members, ...ref };
}

function makeScope(
  state: State,
  prefix: string,
  container: string,
  containerKind: "group" | "clip",
): Scope {
  const full = (id: string) => `${prefix}${id}`;
  const parentId = (driver: Driver | undefined) => driver?.id ?? timeId;

  const declareLayer = <K extends Layer["kind"]>(
    id: string,
    layer: Extract<Layer, { kind: K }>,
    props: object,
    source: Location,
  ): LayerRef<K> => {
    const layerId = full(id);
    claim(state, "layers", layerId, source);
    state.layers[layerId] = layer;
    state.children.get(container)!.push(layerId);
    if (layer.kind === "group" || layer.kind === "clip")
      state.children.set(layerId, []);
    const bound = propBindings(props);
    if (Object.keys(bound).length > 0) state.bindings[layerId] = bound;
    return { ref: "layer", id: layerId, kind: layer.kind };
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
    return { ref: "clock", id, ...flags };
  };

  function buildGroup<T = void>(
    id: string,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  function buildGroup<T = void>(
    id: string,
    props: GroupProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"group"> : LayerRef<"group"> & T;
  function buildGroup(
    id: string,
    second: GroupProps | ((g: Scope) => unknown),
    third?: (g: Scope) => unknown,
  ): LayerRef<"group"> {
    const source = caller();
    const props = typeof second === "function" ? {} : second;
    const body = typeof second === "function" ? second : third!;
    const ref = declareLayer(
      id,
      { kind: "group", children: [] },
      props,
      source,
    );
    const result = body(makeScope(state, `${ref.id}/`, ref.id, "group"));
    return attachMembers(ref, result);
  }

  function buildClip<T = void>(
    id: string,
    props: ClipProps,
    body: (g: Scope) => T,
  ): [T] extends [void] ? LayerRef<"clip"> : LayerRef<"clip"> & T {
    const source = caller();
    const ref = declareLayer(
      id,
      { kind: "clip", shape: clipShapeOf(props.shape), children: [] },
      props,
      source,
    );
    const result = body(makeScope(state, `${ref.id}/`, ref.id, "clip"));
    return attachMembers(ref, result) as [T] extends [void]
      ? LayerRef<"clip">
      : LayerRef<"clip"> & T;
  }

  const self: Scope = {
    layer: { ref: "layer", id: container, kind: containerKind },
    group: buildGroup,
    clip: buildClip,
    rect: (id, props = {}) =>
      declareLayer(id, { kind: "rect" }, props, caller()),
    ellipse: (id, props = {}) =>
      declareLayer(id, { kind: "ellipse" }, props, caller()),
    path: (id, props) =>
      declareLayer(
        id,
        {
          kind: "path",
          segments:
            "segments" in props && props.segments !== undefined
              ? segmentsOf(props.segments)
              : pointsToSegments(props.points, props.closed ?? false),
        },
        props,
        caller(),
      ),
    text: (id, props) =>
      declareLayer(
        id,
        {
          kind: "text",
          font: props.font ?? "system-ui, sans-serif",
          fontSize: props.fontSize ?? 16,
          weight: props.weight ?? 400,
        },
        props,
        caller(),
      ),
    image: (id, props) =>
      declareLayer(id, { kind: "image", src: props.src }, props, caller()),
    hole: (id, props = {}) =>
      declareLayer(id, { kind: "hole" }, props, caller()),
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
        },
        caller(),
      );
    },
    choice<const V extends string>(
      id: string,
      values: ReadonlyArray<V>,
      options: {
        readonly initial?: NoInfer<V>;
        readonly transition?: number;
        readonly ease?: Ease;
      } = {},
    ): ChoiceRef<V> {
      const source = caller();
      const paramId = full(id);
      claim(state, "params", paramId, source);
      state.params[paramId] = {
        kind: "choice",
        values,
        initial: options.initial ?? values[0] ?? "",
        transition: options.transition ?? 0,
        ease: options.ease ?? easing.linear,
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

function collectStrings(
  binding: Binding<string> | undefined,
  out: Set<string>,
): void {
  if (binding === undefined) return;
  switch (binding.kind) {
    case "const":
      out.add(binding.value);
      return;
    case "keyframes":
      for (const kf of binding.keyframes) out.add(kf.value);
      return;
    case "match":
      for (const each of Object.values(binding.cases))
        collectStrings(each, out);
      collectStrings(binding.default, out);
      return;
  }
}

const rootId = "root";

export function scene<R>(
  options: SceneOptions,
  body: (s: Scope) => R,
): Scene<R> {
  const state: State = {
    layers: { [rootId]: { kind: "group", children: [] } },
    children: new Map([[rootId, []]]),
    bindings: {},
    clocks: {},
    params: {},
    sources: {},
    taken: new Set([rootId]),
  };
  const refs = body(makeScope(state, "", rootId, "group"));
  const measure =
    options.measureText ??
    ((text, style) => estimateTextSize(text, style.fontSize));
  const layers = Object.fromEntries(
    Object.entries(state.layers).map(([id, layer]): [string, Layer] => {
      if (layer.kind === "group")
        return [id, { kind: "group", children: state.children.get(id) ?? [] }];
      if (layer.kind === "clip")
        return [
          id,
          {
            kind: "clip",
            shape: layer.shape,
            children: state.children.get(id) ?? [],
          },
        ];
      if (layer.kind === "text") {
        const strings = new Set<string>();
        collectStrings(
          state.bindings[id]?.content as Binding<string> | undefined,
          strings,
        );
        if (strings.size > 0) {
          const style = {
            font: layer.font,
            fontSize: layer.fontSize,
            weight: layer.weight,
          };
          const metrics = Object.fromEntries(
            [...strings].map((text) => [text, measure(text, style)]),
          );
          return [id, { ...layer, metrics }];
        }
      }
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
  return freeze({ ir, refs, sources: state.sources });
}
