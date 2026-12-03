import {
  timeline,
  type Animatable,
  type Choice,
  type Clock,
  type ClockId,
  type Color,
  type Ease,
  type Id,
  type Input,
  type InputId,
  type Key,
  type Motion,
  type Node,
  type Pose,
  type Property,
  type Seconds,
  type Stroke,
  type Tracks,
  type Vec,
} from "./model.ts";

declare const brand: unique symbol;

export type NodeRef<K extends Node["kind"] = Node["kind"]> = Id & { readonly [brand]: K };
export type ClockRef = ClockId & { readonly [brand]: "clock" };
export type ChoiceRef<V extends string = string> = InputId & { readonly [brand]: { readonly choice: V } };

export const time = timeline as string as ClockRef;

export type Source<T> =
  | { readonly kind: "keys"; readonly clock: ClockId; readonly keys: ReadonlyArray<Key<T>> }
  | { readonly kind: "when"; readonly input: InputId; readonly values: Readonly<Record<string, T>> };

export type Props = { readonly [P in Property]?: Animatable[P] | Source<Animatable[P]> };

export type Start = Seconds | { readonly after: ClockId; readonly gap: Seconds };

type Static = Animatable[Property];

const isSource = (value: Static | Source<unknown>): value is Source<unknown> => typeof value === "object" && !Array.isArray(value);

type Tuple<T, N extends number, R extends ReadonlyArray<T> = []> = number extends N ? ReadonlyArray<T> : R["length"] extends N ? R : Tuple<T, N, readonly [...R, T]>;

export interface Location {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

type Entry =
  | { readonly kind: "node"; readonly id: Id; readonly node: Node; readonly props: Props; readonly source: Location }
  | { readonly kind: "clock"; readonly id: ClockId; readonly clock: Exclude<Clock, { kind: "span" }>; readonly source: Location }
  | {
      readonly kind: "span";
      readonly id: ClockId;
      readonly parent: ClockId;
      readonly start: Start;
      readonly duration: Seconds;
      readonly source: Location;
    }
  | { readonly kind: "input"; readonly id: InputId; readonly input: Input; readonly source: Location };

type Declarable = Entry extends infer E ? (E extends Entry ? Omit<E, "source"> : never) : never;

export interface Declared<I extends string, R> {
  readonly id: I;
  readonly ref: R;
  readonly entries: ReadonlyArray<Entry>;
}

type Declaration = Declared<string, unknown>;

export type Builder<I extends string, R, Y extends Declaration = never> = Generator<Y | Declared<I, R>, R>;

export type Refs<Y extends Declaration> = { readonly [D in Y as D["id"]]: D["ref"] };

export interface Built<Y extends Declaration> {
  readonly motion: Motion;
  readonly refs: Refs<Y>;
  readonly sources: Readonly<Record<Id, Location>>;
}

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

function caller(): Location {
  const frames = (new Error().stack ?? "").split("\n").slice(1);
  const frame = frames.find((line) => !line.includes("/src/build.ts") && /\d+:\d+\)?$/.test(line));
  const match = frame?.match(/\(?([^()\s]+):(\d+):(\d+)\)?$/);
  return match === null || match === undefined
    ? { file: "unknown", line: 0, column: 0 }
    : { file: match[1]!, line: Number(match[2]), column: Number(match[3]) };
}

function* declare<I extends string, R>(id: I, ref: R, entries: ReadonlyArray<Declarable>): Builder<I, R> {
  const source = caller();
  yield { id, ref, entries: entries.map((entry) => ({ ...entry, source }) as Entry) };
  return ref;
}

export function keys<const T>(
  clock: ClockRef,
  ...pairs: ReadonlyArray<readonly [at: number, value: T] | readonly [at: number, value: T, ease: Ease]>
): Source<T> {
  return { kind: "keys", clock, keys: pairs.map(([at, value, ease = easing.linear]) => ({ at, value, ease })) };
}

export function when<V extends string, const T>(input: ChoiceRef<V>, values: { readonly [K in V]?: T }): Source<T> {
  return { kind: "when", input, values: values as Readonly<Record<string, T>> };
}

export function after(clock: ClockRef, gap: Seconds = 0): Start {
  return { after: clock, gap };
}

export function span<const I extends string>(id: I, start: Start, duration: Seconds, parent = time): Builder<I, ClockRef> {
  return declare(id, id as string as ClockRef, [{ kind: "span", id, parent, start, duration }]);
}

export function stagger<const I extends string, const N extends number>(
  id: I,
  options: { readonly count: N; readonly start: Start; readonly duration: Seconds; readonly step: Seconds; readonly parent?: ClockRef },
): Builder<I, Tuple<ClockRef, N>> {
  const ids = Array.from({ length: options.count }, (_, i) => `${id}.${i}`);
  const shift = (start: Start, by: Seconds): Start => (typeof start === "number" ? start + by : { ...start, gap: start.gap + by });
  return declare(
    id,
    ids as ReadonlyArray<string> as Tuple<ClockRef, N>,
    ids.map((each, i) => ({ kind: "span", id: each, parent: options.parent ?? time, start: shift(options.start, i * options.step), duration: options.duration })),
  );
}

export function loop<const I extends string>(id: I, period: Seconds, parent = time): Builder<I, ClockRef> {
  return declare(id, id as string as ClockRef, [{ kind: "clock", id, clock: { kind: "loop", parent, period } }]);
}

export function choice<const I extends string, const V extends string>(
  id: I,
  values: readonly [V, ...V[]],
  transition: Seconds = 0,
): Builder<I, ChoiceRef<V>> {
  const choices = Object.fromEntries(values.map((value): [string, Choice] => [value, { transition, set: {} }]));
  return declare(id, id as string as ChoiceRef<V>, [{ kind: "input", id, input: { kind: "choice", initial: values[0], values: choices } }]);
}

export function range<const I extends string>(id: I, min: number, max: number, initial = min): Builder<I, ClockRef> {
  return declare(id, id as string as ClockRef, [
    { kind: "input", id, input: { kind: "range", initial, min, max } },
    { kind: "clock", id, clock: { kind: "input", input: id } },
  ]);
}

interface Outline {
  readonly stroke?: { readonly color: Color; readonly width: number };
}

const strokeOf = (stroke: Outline["stroke"]): Stroke => (stroke === undefined ? { kind: "none" } : { kind: "solid", ...stroke });

const averageAdvance = 0.56;
const lineHeight = 1.25;

function node<K extends Node["kind"], const I extends string>(id: I, content: Extract<Node, { kind: K }>, props: Props): Builder<I, NodeRef<K>> {
  return declare(id, id as string as NodeRef<K>, [{ kind: "node", id, node: content, props }]);
}

export function rect<const I extends string>(
  id: I,
  { radius = 0, stroke, ...props }: Props & Outline & { readonly radius?: number } = {},
): Builder<I, NodeRef<"rect">> {
  return node(id, { kind: "rect", radius, stroke: strokeOf(stroke) }, props);
}

export function ellipse<const I extends string>(id: I, { stroke, ...props }: Props & Outline = {}): Builder<I, NodeRef<"ellipse">> {
  return node(id, { kind: "ellipse", stroke: strokeOf(stroke) }, props);
}

export function path<const I extends string>(
  id: I,
  points: ReadonlyArray<Vec>,
  { closed = false, stroke, ...props }: Props & Outline & { readonly closed?: boolean } = {},
): Builder<I, NodeRef<"path">> {
  return node(id, { kind: "path", points, closed, stroke: strokeOf(stroke) }, props);
}

export function text<const I extends string>(
  id: I,
  content: string,
  { font = "system-ui, sans-serif", fontSize = 16, weight = 400, ...props }: Props & { readonly font?: string; readonly fontSize?: number; readonly weight?: number } = {},
): Builder<I, NodeRef<"text">> {
  const estimate: Vec = [content.length * fontSize * averageAdvance, fontSize * lineHeight];
  return node(id, { kind: "text", content, font, fontSize, weight }, { size: estimate, ...props });
}

export function image<const I extends string>(id: I, src: string, props: Props = {}): Builder<I, NodeRef<"image">> {
  return node(id, { kind: "image", src }, props);
}

export function hole<const I extends string>(id: I, props: Props = {}): Builder<I, NodeRef<"hole">> {
  return node(id, { kind: "hole" }, props);
}

export function* group<const I extends string, Y extends Declaration>(
  id: I,
  body: () => Generator<Y, void>,
  props: Props = {},
): Builder<I, NodeRef<"group">, Y> {
  const nodes: Id[] = [];
  const nested = new Set<Id>();
  for (const declared of body()) {
    for (const entry of declared.entries) {
      if (entry.kind !== "node") continue;
      nodes.push(entry.id);
      if (entry.node.kind === "group") for (const child of entry.node.children) nested.add(child);
    }
    yield declared;
  }
  const children = nodes.filter((child) => !nested.has(child));
  return yield* node(id, { kind: "group", children }, props);
}

function mapEntry(entry: Entry, rename: (id: string) => string): Entry {
  switch (entry.kind) {
    case "node":
      return {
        ...entry,
        id: rename(entry.id),
        node: entry.node.kind === "group" ? { ...entry.node, children: entry.node.children.map(rename) } : entry.node,
        props: Object.fromEntries(
          Object.entries(entry.props).map(([property, value]: [string, Static | Source<unknown>]) => [
            property,
            !isSource(value) ? value
            : value.kind === "keys" ? { ...value, clock: rename(value.clock) }
            : { ...value, input: rename(value.input) },
          ]),
        ),
      };
    case "span":
      return {
        ...entry,
        id: rename(entry.id),
        parent: rename(entry.parent),
        start: typeof entry.start === "number" ? entry.start : { ...entry.start, after: rename(entry.start.after) },
      };
    case "clock":
      return {
        ...entry,
        id: rename(entry.id),
        clock: entry.clock.kind === "loop" ? { ...entry.clock, parent: rename(entry.clock.parent) } : { ...entry.clock, input: rename(entry.clock.input) },
      };
    case "input":
      return { ...entry, id: rename(entry.id) };
  }
}

function mapRef(ref: unknown, rename: (id: string) => string): unknown {
  if (typeof ref === "string") return rename(ref);
  if (Array.isArray(ref)) return ref.map((each) => mapRef(each, rename));
  if (typeof ref === "object" && ref !== null) return Object.fromEntries(Object.entries(ref).map(([key, value]) => [key, mapRef(value, rename)]));
  return ref;
}

export function* scope<const P extends string, Y extends Declaration>(prefix: P, body: () => Generator<Y, void>): Builder<P, Refs<Y>> {
  const declarations = [...body()];
  const inner = new Set(declarations.flatMap((declared) => declared.entries.map((entry) => entry.id)));
  const rename = (id: string) => (inner.has(id) ? `${prefix}.${id}` : id);
  const refs = Object.fromEntries(declarations.map((declared) => [declared.id, mapRef(declared.ref, rename)])) as Refs<Y>;
  yield { id: prefix, ref: refs, entries: declarations.flatMap((declared) => declared.entries.map((entry) => mapEntry(entry, rename))) };
  return refs;
}

function insert<T>(table: Record<string, T>, id: string, value: T): void {
  if (Object.hasOwn(table, id)) throw new Error(`${id} is declared twice`);
  table[id] = value;
}

function resolveStarts(entries: ReadonlyArray<Entry>): (id: ClockId) => Seconds {
  const spans = new Map(entries.flatMap((entry) => (entry.kind === "span" ? [[entry.id, entry] as const] : [])));
  const startOf = (id: ClockId, seen: ReadonlySet<ClockId>): Seconds => {
    const found = spans.get(id);
    if (found === undefined) throw new Error(`${id} is not a span`);
    if (typeof found.start === "number") return found.start;
    const before = spans.get(found.start.after);
    if (before === undefined || before.parent !== found.parent || seen.has(id)) {
      throw new Error(`${id} can only start after a span with the same parent`);
    }
    return startOf(before.id, new Set([...seen, id])) + before.duration + found.start.gap;
  };
  return (id) => startOf(id, new Set());
}

function tables(entries: ReadonlyArray<Entry>) {
  const nodes: Record<Id, Node> = {};
  const clocks: Record<ClockId, Clock> = {};
  const inputs: Record<InputId, Input> = {};
  const sources: Record<Id, Location> = {};
  const startOf = resolveStarts(entries);
  for (const entry of entries) {
    sources[entry.id] ??= entry.source;
    switch (entry.kind) {
      case "node":
        insert(nodes, entry.id, entry.node);
        break;
      case "clock":
        insert(clocks, entry.id, entry.clock);
        break;
      case "span":
        insert(clocks, entry.id, { kind: "span", parent: entry.parent, start: startOf(entry.id), duration: entry.duration });
        break;
      case "input":
        insert(inputs, entry.id, entry.input);
        break;
    }
  }
  return { nodes, clocks, inputs, sources };
}

function animate(entries: ReadonlyArray<Entry>, inputs: Readonly<Record<InputId, Input>>) {
  const rest: Record<Id, Record<string, unknown>> = {};
  const tracks: Record<Id, Record<string, unknown>> = {};
  const poses = new Map<string, Record<Id, Record<string, unknown>>>();
  for (const entry of entries) {
    if (entry.kind !== "node") continue;
    for (const [property, value] of Object.entries(entry.props) as [Property, Static | Source<unknown>][]) {
      if (!isSource(value)) {
        (rest[entry.id] ??= {})[property] = value;
      } else if (value.kind === "keys") {
        (tracks[entry.id] ??= {})[property] = { clock: value.clock, keys: value.keys };
      } else {
        if (inputs[value.input]?.kind !== "choice") throw new Error(`${value.input} is not a declared choice`);
        for (const [choiceValue, set] of Object.entries(value.values)) {
          const key = JSON.stringify([value.input, choiceValue]);
          const pose = poses.get(key) ?? {};
          (pose[entry.id] ??= {})[property] = set;
          poses.set(key, pose);
        }
      }
    }
  }
  const posed = Object.fromEntries(
    Object.entries(inputs).map(([id, input]): [InputId, Input] => {
      if (input.kind !== "choice") return [id, input];
      const values = Object.entries(input.values).map(([value, found]): [string, Choice] => [
        value,
        { ...found, set: (poses.get(JSON.stringify([id, value])) ?? {}) as Record<Id, Pose> },
      ]);
      return [id, { ...input, values: Object.fromEntries(values) }];
    }),
  );
  return { rest: rest as Record<Id, Pose>, tracks: tracks as Tracks, inputs: posed };
}

export function motion<const Root extends string, Y extends Declaration>(
  root: Root,
  options: { readonly size: Vec; readonly duration: Seconds },
  body: () => Generator<Y, void>,
): Built<Y | Declared<Root, NodeRef<"group">>> {
  const declarations = [...group(root, body)];
  const entries = declarations.flatMap((declared) => declared.entries);
  const { nodes, clocks, sources, ...declared } = tables(entries);
  const { rest, tracks, inputs } = animate(entries, declared.inputs);
  const refs = Object.fromEntries(declarations.map((each) => [each.id, each.ref])) as Refs<Y | Declared<Root, NodeRef<"group">>>;
  const drawing = { size: options.size, root, nodes, rest };
  const timed = { ...drawing, duration: options.duration, clocks, tracks };
  const built: Motion =
    Object.keys(inputs).length > 0 ? { kind: "interactive", ...timed, inputs }
    : Object.keys(tracks).length > 0 || Object.keys(clocks).length > 0 ? { kind: "animation", ...timed }
    : { kind: "still", ...drawing };
  return { motion: built, refs, sources };
}
