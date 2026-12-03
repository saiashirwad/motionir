import { clockPieces, properties } from "./evaluate.ts";
import type { Event, Id, InputId } from "./model.ts";
import { ancestors } from "./space.ts";
import { inputsOf, ownerOf } from "./tables.ts";
import type { Checked } from "./validate.ts";

export function influences(motion: Checked, nodes: ReadonlyArray<Id>): ReadonlySet<InputId> {
  const family = new Set<Id>();
  const down = (id: Id) => {
    family.add(id);
    const node = motion.nodes[id];
    if (node?.kind === "group") node.children.forEach(down);
  };
  for (const node of nodes) {
    down(node);
    for (const above of ancestors(motion, node)) family.add(above);
  }
  const inputs = new Set<InputId>();
  for (const id of family) {
    for (const property of properties) {
      const owner = ownerOf(motion, id, property);
      if (owner.kind === "choice") inputs.add(owner.input);
      if (owner.kind === "track") {
        const { driver } = clockPieces(motion, owner.track.clock);
        if (driver.kind === "range") inputs.add(driver.input);
      }
    }
  }
  return inputs;
}

export function scenarios(motion: Checked, relevant: ReadonlySet<InputId> = new Set(Object.keys(inputsOf(motion)))): ReadonlyArray<ReadonlyArray<Event>> {
  return Object.entries(inputsOf(motion)).filter(([input]) => relevant.has(input)).reduce<ReadonlyArray<ReadonlyArray<Event>>>(
    (all, [input, found]) => {
      const options: ReadonlyArray<ReadonlyArray<Event>> =
        found.kind === "choice"
          ? [[], ...Object.keys(found.values).filter((v) => v !== found.initial).map((value): Event[] => [{ kind: "choose", at: 0, input, value }])]
          : [[], ...[found.min, found.max].map((value): Event[] => [{ kind: "set", at: 0, input, value }])];
      return all.flatMap((events) => options.map((more) => [...events, ...more]));
    },
    [[]],
  );
}
