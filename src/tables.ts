import type { Choice, Clock, ClockId, Id, Input, InputId, Motion, Property, Track, Tracks } from "./model.ts";

export const clocksOf = (motion: Motion): Readonly<Record<ClockId, Clock>> => (motion.kind === "still" ? {} : motion.clocks);
export const inputsOf = (motion: Motion): Readonly<Record<InputId, Input>> => (motion.kind === "interactive" ? motion.inputs : {});
export const tracksOf = (motion: Motion): Tracks => (motion.kind === "still" ? {} : motion.tracks);

export const tracksIn = (tracks: Tracks[Id]) =>
  Object.entries(tracks).flatMap(([property, track]) => (track === undefined ? [] : [[property as Property, track as Track<Property>] as const]));

export type Owner<P extends Property> =
  | { readonly kind: "track"; readonly track: Track<P> }
  | { readonly kind: "choice"; readonly input: InputId; readonly initial: string; readonly values: Readonly<Record<string, Choice>> }
  | { readonly kind: "rest" };

interface Index {
  readonly parents: ReadonlyMap<Id, Id>;
  readonly choices: ReadonlyMap<string, InputId>;
}

const indexes = new WeakMap<Motion, Index>();

const ownerKey = (node: Id, property: Property) => JSON.stringify([node, property]);

export function indexOf(motion: Motion): Index {
  const cached = indexes.get(motion);
  if (cached !== undefined) return cached;
  const parents = new Map<Id, Id>();
  for (const [id, node] of Object.entries(motion.nodes)) {
    if (node.kind === "group") for (const child of node.children) parents.set(child, id);
  }
  const choices = new Map<string, InputId>();
  for (const [input, found] of Object.entries(inputsOf(motion))) {
    if (found.kind !== "choice") continue;
    for (const choice of Object.values(found.values)) {
      for (const [node, pose] of Object.entries(choice.set)) {
        for (const property of Object.keys(pose) as Property[]) choices.set(ownerKey(node, property), input);
      }
    }
  }
  const index = { parents, choices };
  indexes.set(motion, index);
  return index;
}

export function ownerOf<P extends Property>(motion: Motion, node: Id, property: P): Owner<P> {
  const track = tracksOf(motion)[node]?.[property];
  if (track !== undefined) return { kind: "track", track };
  const input = indexOf(motion).choices.get(ownerKey(node, property));
  const found = input === undefined ? undefined : inputsOf(motion)[input];
  if (input === undefined || found?.kind !== "choice") return { kind: "rest" };
  return { kind: "choice", input, initial: found.initial, values: found.values };
}
