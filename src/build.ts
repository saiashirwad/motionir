import {
  timeline,
  type Animatable,
  type Choice,
  type Clock,
  type ClockId,
  type Id,
  type Input,
  type InputId,
  type Key,
  type Motion,
  type Node,
  type Pose,
  type Property,
  type Seconds,
  type Tracks,
} from "./model.ts";

declare const brand: unique symbol;

export type NodeRef<K extends Node["kind"] = Node["kind"]> = Id & { readonly [brand]: K };
export type ClockRef = ClockId & { readonly [brand]: "clock" };
export type ChoiceRef<V extends string = string> = InputId & { readonly [brand]: { readonly choice: V } };

export const time = timeline as string as ClockRef;

export type Source<T> =
  | { readonly kind: "keys"; readonly clock: ClockId; readonly keys: ReadonlyArray<Key<T>> }
  | { readonly kind: "when"; readonly input: InputId; readonly values: Readonly<Record<string, T>> };

export type Animations = { readonly [P in Property]?: Source<Animatable[P]> };

type Entry =
  | { readonly kind: "node"; readonly id: Id; readonly node: Node; readonly animations: Animations }
  | { readonly kind: "clock"; readonly id: ClockId; readonly clock: Clock }
  | { readonly kind: "input"; readonly id: InputId; readonly input: Input };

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
}

function* declare<I extends string, R>(id: I, ref: R, entries: ReadonlyArray<Entry>): Builder<I, R> {
  yield { id, ref, entries };
  return ref;
}

export function keys<const T>(clock: ClockRef, ...pairs: ReadonlyArray<readonly [at: number, value: T]>): Source<T> {
  return { kind: "keys", clock, keys: pairs.map(([at, value]) => ({ at, value })) };
}

export function when<V extends string, const T>(input: ChoiceRef<V>, values: { readonly [K in V]?: T }): Source<T> {
  return { kind: "when", input, values: values as Readonly<Record<string, T>> };
}

export function span<const I extends string>(id: I, start: Seconds, duration: Seconds, parent = time): Builder<I, ClockRef> {
  return declare(id, id as string as ClockRef, [{ kind: "clock", id, clock: { kind: "span", parent, start, duration } }]);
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

const leaf =
  <K extends Exclude<Node["kind"], "group">>(kind: K) =>
  <const I extends string>(id: I, animations: Animations = {}): Builder<I, NodeRef<K>> =>
    declare(id, id as string as NodeRef<K>, [{ kind: "node", id, node: { kind }, animations }]);

export const shape = leaf("shape");
export const text = leaf("text");
export const image = leaf("image");
export const hole = leaf("hole");

export function* group<const I extends string, Y extends Declaration>(
  id: I,
  body: () => Generator<Y, void>,
  animations: Animations = {},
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
  const children = nodes.filter((node) => !nested.has(node));
  return yield* declare(id, id as string as NodeRef<"group">, [{ kind: "node", id, node: { kind: "group", children }, animations }]);
}

export function motion<const Root extends string, Y extends Declaration>(
  root: Root,
  options: { readonly duration: Seconds },
  body: () => Generator<Y, void>,
): Built<Y | Declared<Root, NodeRef<"group">>> {
  const declarations = [...group(root, body)];
  const entries = declarations.flatMap((declared) => declared.entries);
  const nodes: Record<Id, Node> = {};
  const clocks: Record<ClockId, Clock> = {};
  const inputs: Record<InputId, Input> = {};
  const tracks: Record<Id, Record<string, unknown>> = {};
  const poses = new Map<string, Record<Id, Record<string, unknown>>>();

  const insert = <T>(table: Record<string, T>, id: string, value: T) => {
    if (Object.hasOwn(table, id)) throw new Error(`${id} is declared twice`);
    table[id] = value;
  };

  for (const entry of entries) {
    if (entry.kind === "node") insert(nodes, entry.id, entry.node);
    if (entry.kind === "clock") insert(clocks, entry.id, entry.clock);
    if (entry.kind === "input") insert(inputs, entry.id, entry.input);
  }

  for (const entry of entries) {
    if (entry.kind !== "node") continue;
    for (const [property, source] of Object.entries(entry.animations) as [Property, Source<unknown>][]) {
      if (source.kind === "keys") {
        (tracks[entry.id] ??= {})[property] = { clock: source.clock, keys: source.keys };
        continue;
      }
      if (inputs[source.input]?.kind !== "choice") throw new Error(`${source.input} is not a declared choice`);
      for (const [value, set] of Object.entries(source.values)) {
        const key = JSON.stringify([source.input, value]);
        const pose = poses.get(key) ?? {};
        (pose[entry.id] ??= {})[property] = set;
        poses.set(key, pose);
      }
    }
  }

  for (const [id, input] of Object.entries(inputs)) {
    if (input.kind !== "choice") continue;
    const values = Object.entries(input.values).map(([value, found]): [string, Choice] => [
      value,
      { ...found, set: (poses.get(JSON.stringify([id, value])) ?? {}) as Record<Id, Pose> },
    ]);
    inputs[id] = { ...input, values: Object.fromEntries(values) };
  }

  const refs = Object.fromEntries(declarations.map((declared) => [declared.id, declared.ref])) as Refs<
    Y | Declared<Root, NodeRef<"group">>
  >;
  const timed = { root, nodes, duration: options.duration, clocks, tracks: tracks as Tracks };
  const built: Motion =
    Object.keys(inputs).length > 0
      ? { kind: "interactive", ...timed, inputs }
      : Object.keys(tracks).length > 0 || Object.keys(clocks).length > 0
        ? { kind: "animation", ...timed }
        : { kind: "still", root, nodes };
  return { motion: built, refs };
}
