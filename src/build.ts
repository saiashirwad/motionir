import { time as timeId, type Binding, type Bindings, type Clock, type Color, type Ease, type Input, type Location, type Node, type SceneIR, type Vec } from "./ir.ts";
import {
  SceneError,
  type ChoiceRef,
  type ClockRef,
  type ColorInput,
  type Driver,
  type GroupMembers,
  type GroupProps,
  type NodeRef,
  type RangeRef,
  type Scene,
  type Scope,
  type SpanOptions,
  type StaggerOptions,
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
  const full = digits.length <= 4 ? [...digits].map((d) => d + d).join("") : digits;
  const channel = (i: number) => parseInt(full.slice(i * 2, i * 2 + 2) || "ff", 16) / 255;
  return [channel(0), channel(1), channel(2), channel(3)];
}

const alwaysTrue: Binding<boolean> = { kind: "const", value: true };
const alwaysFalse: Binding<boolean> = { kind: "const", value: false };

export const time: ClockRef = { ref: "clock", id: timeId, started: alwaysTrue, active: alwaysTrue };

export function keys<const T>(
  driver: Driver,
  ...pairs: ReadonlyArray<readonly [at: number, value: T, ease?: Ease]>
): Binding<T> {
  return { kind: "keys", clock: driver.id, keys: pairs.map(([at, value, ease = easing.linear]) => ({ at, value, ease })) };
}

const srcDir = new URL(".", import.meta.url).pathname;

function caller(): Location {
  const frames = (new Error().stack ?? "").split("\n").slice(1);
  const found = frames
    .map((line) => line.match(/\(?([^()\s]+):(\d+):(\d+)\)?$/))
    .find((match) => match !== null && match[1]!.includes("/") && !match[1]!.includes(srcDir));
  return found === null || found === undefined
    ? { file: "unknown", line: 0, column: 0 }
    : { file: found[1]!.replace(/^file:\/\//, ""), line: Number(found[2]), column: Number(found[3]) };
}

const isBinding = (value: unknown): value is Binding<unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && "kind" in value;

const toBinding = <T>(value: Value<T>): Binding<T> => (isBinding(value) ? (value as Binding<T>) : { kind: "const", value: value as T });

const toColor = (value: unknown): unknown => (typeof value === "string" ? hex(value) : value);

function toColorBinding(binding: Binding<unknown>): Binding<unknown> {
  switch (binding.kind) {
    case "const":
      return { kind: "const", value: toColor(binding.value) };
    case "keys":
      return { kind: "keys", clock: binding.clock, keys: binding.keys.map((key) => ({ ...key, value: toColor(key.value) })) };
    case "match": {
      const cases = Object.fromEntries(Object.entries(binding.cases).map(([key, each]) => [key, toColorBinding(each)]));
      return binding.default === undefined
        ? { kind: "match", input: binding.input, cases }
        : { kind: "match", input: binding.input, cases, default: toColorBinding(binding.default) };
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
  readonly nodes: Record<string, Node>;
  readonly children: Map<string, string[]>;
  readonly bindings: Record<string, Record<string, Binding<unknown>>>;
  readonly clocks: Record<string, Clock>;
  readonly inputs: Record<string, Input>;
  readonly sources: Record<string, Location>;
  readonly taken: Set<string>;
}

const structural = new Set(["points", "closed", "font", "fontSize", "weight", "src", "stroke"]);
const reservedKeys = ["ref", "id", "kind"] as const;

function claim(state: State, table: string, id: string, source: Location): void {
  if (state.taken.has(id)) throw new SceneError([{ path: `${table}.${id}`, message: `${id} is declared twice` }]);
  state.taken.add(id);
  state.sources[id] = source;
}

function propBindings(props: object): Record<string, Binding<unknown>> {
  const out: Record<string, Binding<unknown>> = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || structural.has(key)) continue;
    const binding = toBinding(value);
    out[key] = key === "fill" ? toColorBinding(binding) : binding;
  }
  const stroke = (props as { readonly stroke?: { readonly width?: Value<number>; readonly color?: Value<ColorInput> } }).stroke;
  if (stroke?.width !== undefined) out.strokeWidth = toBinding(stroke.width);
  if (stroke?.color !== undefined) out.strokeColor = toColorBinding(toBinding(stroke.color));
  return out;
}

function resolveStart(state: State, id: string, options: SpanOptions, parent: string): number {
  if (options.start !== undefined && options.after !== undefined) {
    throw new SceneError([{ path: `clocks.${id}`, message: "specify either start or after, not both" }]);
  }
  if (options.after === undefined) return options.start ?? 0;
  const before = state.clocks[options.after.id];
  if (before?.kind !== "span" || before.parent !== parent) {
    throw new SceneError([{ path: `clocks.${id}`, message: `can only start after a span with the same parent, not ${options.after.id}` }]);
  }
  return before.start + before.duration + (options.gap ?? 0);
}

function spanBindings(parent: string, start: number, duration: number): { readonly started: Binding<boolean>; readonly active: Binding<boolean> } {
  const started: Binding<boolean> =
    start <= 0
      ? alwaysTrue
      : { kind: "keys", clock: parent, keys: [{ at: 0, value: false, ease: easing.step }, { at: start, value: true, ease: easing.linear }] };
  const active: Binding<boolean> =
    duration <= 0
      ? alwaysFalse
      : start <= 0
        ? { kind: "keys", clock: parent, keys: [{ at: 0, value: true, ease: easing.step }, { at: start + duration, value: false, ease: easing.linear }] }
        : {
            kind: "keys",
            clock: parent,
            keys: [
              { at: 0, value: false, ease: easing.step },
              { at: start, value: true, ease: easing.step },
              { at: start + duration, value: false, ease: easing.linear },
            ],
          };
  return { started, active };
}

function choiceRef<V extends string>(id: string, values: ReadonlyArray<V>): ChoiceRef<V> {
  return {
    ref: "choice",
    id,
    values,
    match<const T>(cases: { readonly [K in V]?: Value<T> }, options?: { readonly default?: Value<T> }): Binding<T> {
      const entries = Object.entries(cases).map(([value, each]) => [value, toBinding(each as Value<T>)] as const);
      const base = { kind: "match", input: id, cases: Object.fromEntries(entries) } as const;
      return options?.default === undefined ? base : { ...base, default: toBinding(options.default) };
    },
    is(...picked: ReadonlyArray<V>): Binding<boolean> {
      return {
        kind: "match",
        input: id,
        cases: Object.fromEntries(picked.map((value) => [value, { kind: "const", value: true } as const])),
        default: { kind: "const", value: false },
      };
    },
  };
}

function makeScope(state: State, prefix: string, group: string): Scope {
  const full = (id: string) => `${prefix}${id}`;
  const parentId = (driver: Driver | undefined) => driver?.id ?? timeId;

  const declareNode = <K extends Node["kind"]>(id: string, node: Extract<Node, { kind: K }>, props: object, source: Location): NodeRef<K> => {
    const nodeId = full(id);
    claim(state, "nodes", nodeId, source);
    state.nodes[nodeId] = node;
    state.children.get(group)!.push(nodeId);
    if (node.kind === "group") state.children.set(nodeId, []);
    const bound = propBindings(props);
    if (Object.keys(bound).length > 0) state.bindings[nodeId] = bound;
    return { ref: "node", id: nodeId, kind: node.kind };
  };

  const declareClock = (id: string, clock: Clock, source: Location): ClockRef => {
    claim(state, "clocks", id, source);
    state.clocks[id] = clock;
    const flags = clock.kind === "span" ? spanBindings(clock.parent, clock.start, clock.duration) : { started: alwaysTrue, active: alwaysTrue };
    return { ref: "clock", id, ...flags };
  };

  function buildGroup<T = void>(id: string, body: (g: Scope) => T): [T] extends [void] ? NodeRef<"group"> : NodeRef<"group"> & T;
  function buildGroup<T = void>(id: string, props: GroupProps, body: (g: Scope) => T): [T] extends [void] ? NodeRef<"group"> : NodeRef<"group"> & T;
  function buildGroup(
    id: string,
    second: GroupProps | ((g: Scope) => unknown),
    third?: (g: Scope) => unknown,
  ): NodeRef<"group"> {
    const source = caller();
    const props = typeof second === "function" ? {} : second;
    const body = typeof second === "function" ? second : third!;
    const ref = declareNode(id, { kind: "group", children: [] }, props, source);
    const result = body(makeScope(state, `${ref.id}/`, ref.id));
    if (result === undefined) return ref;
    if (typeof result !== "object" || result === null || Array.isArray(result)) {
      throw new SceneError([{ path: `nodes.${ref.id}`, message: "group body must return a plain object or void" }]);
    }
    const members = result as GroupMembers;
    for (const key of reservedKeys) {
      if (Object.hasOwn(members, key)) {
        throw new SceneError([{ path: `nodes.${ref.id}`, message: `group return key "${key}" collides with NodeRef` }]);
      }
    }
    return { ...members, ...ref };
  }

  const self: Scope = {
    node: { ref: "node", id: group, kind: "group" },
    group: buildGroup,
    rect: (id, props = {}) => declareNode(id, { kind: "rect" }, props, caller()),
    ellipse: (id, props = {}) => declareNode(id, { kind: "ellipse" }, props, caller()),
    path: (id, props) => declareNode(id, { kind: "path", points: props.points, closed: props.closed ?? false }, props, caller()),
    text: (id, props) =>
      declareNode(
        id,
        { kind: "text", font: props.font ?? "system-ui, sans-serif", fontSize: props.fontSize ?? 16, weight: props.weight ?? 400 },
        props,
        caller(),
      ),
    image: (id, props) => declareNode(id, { kind: "image", src: props.src }, props, caller()),
    hole: (id, props = {}) => declareNode(id, { kind: "hole" }, props, caller()),
    span(id, options) {
      const source = caller();
      const clockId = full(id);
      const parent = parentId(options.parent);
      const start = resolveStart(state, clockId, options, parent);
      return declareClock(clockId, { kind: "span", parent, start, duration: options.duration }, source);
    },
    stagger(id, options: StaggerOptions) {
      const source = caller();
      const parent = parentId(options.parent);
      const base = resolveStart(state, full(id), options, parent);
      return Array.from({ length: options.count }, (_, i) =>
        declareClock(`${full(id)}/${i}`, { kind: "span", parent, start: base + i * options.step, duration: options.duration }, source),
      );
    },
    loop(id, options) {
      return declareClock(full(id), { kind: "loop", parent: parentId(options.parent), period: options.period }, caller());
    },
    choice<const V extends string>(
      id: string,
      values: ReadonlyArray<V>,
      options: { readonly initial?: NoInfer<V>; readonly transition?: number; readonly ease?: Ease } = {},
    ): ChoiceRef<V> {
      const source = caller();
      const inputId = full(id);
      claim(state, "inputs", inputId, source);
      state.inputs[inputId] = {
        kind: "choice",
        values,
        initial: options.initial ?? values[0] ?? "",
        transition: options.transition ?? 0,
        ease: options.ease ?? easing.linear,
      };
      return choiceRef(inputId, values);
    },
    range(id, options): RangeRef {
      const source = caller();
      const inputId = full(id);
      claim(state, "inputs", inputId, source);
      state.inputs[inputId] = { kind: "range", min: options.min, max: options.max, initial: options.initial ?? options.min };
      return { ref: "range", id: inputId, min: options.min, max: options.max };
    },
  };
  return self;
}

const rootId = "root";

export function scene<R>(options: { readonly size: Vec; readonly duration?: number }, body: (s: Scope) => R): Scene<R> {
  const state: State = {
    nodes: { [rootId]: { kind: "group", children: [] } },
    children: new Map([[rootId, []]]),
    bindings: {},
    clocks: {},
    inputs: {},
    sources: {},
    taken: new Set([rootId]),
  };
  const refs = body(makeScope(state, "", rootId));
  const nodes = Object.fromEntries(
    Object.entries(state.nodes).map(([id, node]): [string, Node] => [id, node.kind === "group" ? { kind: "group", children: state.children.get(id) ?? [] } : node]),
  );
  const draft: SceneIR = {
    size: options.size,
    duration: options.duration ?? 0,
    root: rootId,
    nodes,
    bindings: state.bindings as Readonly<Record<string, Bindings>>,
    clocks: state.clocks,
    inputs: state.inputs,
  };
  const issues = validateIR(draft);
  if (issues.length > 0) throw new SceneError(issues);
  const ir: SceneIR = JSON.parse(JSON.stringify(draft));
  return freeze({ ir, refs, sources: state.sources });
}
