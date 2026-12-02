import type { Diagnostic } from "./lint.ts";
import { timeline, type ClockId, type Id, type Motion, type Property, type Subject } from "./model.ts";
import { clocksOf, inputsOf, tracksIn, tracksOf } from "./tables.ts";

declare const checked: unique symbol;

export type Checked<M extends Motion = Motion> = M & { readonly [checked]: true };

export type Validation<M extends Motion> =
  | { readonly kind: "valid"; readonly motion: Checked<M> }
  | { readonly kind: "invalid"; readonly diagnostics: ReadonlyArray<Diagnostic> };

interface Problem {
  readonly at: Subject;
  readonly related: ReadonlyArray<Subject>;
  readonly message: string;
}

interface Structural {
  readonly name: string;
  check(motion: Motion): Iterable<Problem>;
}

export function validate<M extends Motion>(motion: M): Validation<M> {
  const diagnostics = structure.flatMap((rule) =>
    Array.from(rule.check(motion), ({ at, related, message }): Diagnostic => ({
      at,
      related,
      message,
      data: undefined,
      evidence: { kind: "static" },
      rule: rule.name,
      label: rule.name,
      severity: "error",
      options: undefined,
    })),
  );
  return diagnostics.length === 0
    ? { kind: "valid", motion: motion as Checked<M> }
    : { kind: "invalid", diagnostics };
}

const has = (table: object, id: string) => Object.hasOwn(table, id);
const isClock = (motion: Motion, id: ClockId) => id === timeline || has(clocksOf(motion), id);

const tree: Structural = {
  name: "tree",
  *check(motion) {
    if (!has(motion.nodes, motion.root)) {
      yield { at: { kind: "motion" }, related: [], message: `unknown root ${motion.root}` };
      return;
    }
    const seen = new Set<Id>([motion.root]);
    const stack: Id[] = [motion.root];
    for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
      const node = motion.nodes[id];
      if (node?.kind !== "group") continue;
      for (const child of node.children) {
        if (!has(motion.nodes, child)) yield { at: { kind: "node", node: id }, related: [], message: `unknown child ${child}` };
        else if (seen.has(child)) yield { at: { kind: "node", node: child }, related: [], message: "has more than one parent" };
        else {
          seen.add(child);
          stack.push(child);
        }
      }
    }
    for (const node of Object.keys(motion.nodes)) {
      if (!seen.has(node)) yield { at: { kind: "node", node }, related: [], message: "is not reachable from the root" };
    }
  },
};

const clocks: Structural = {
  name: "clocks",
  *check(motion) {
    if (motion.kind === "still") return;
    if (!(motion.duration >= 0)) yield { at: { kind: "motion" }, related: [], message: "duration must not be negative" };
    if (has(motion.clocks, timeline)) {
      yield { at: { kind: "clock", clock: timeline }, related: [], message: `${timeline} is reserved for the motion's timeline` };
    }
    for (const [clock, found] of Object.entries(motion.clocks)) {
      const at: Subject = { kind: "clock", clock };
      if (found.kind === "input") {
        const input = inputsOf(motion)[found.input];
        const related: Subject[] = [{ kind: "input", input: found.input }];
        if (input === undefined) yield { at, related, message: `unknown input ${found.input}` };
        else if (input.kind !== "range") yield { at, related, message: `input ${found.input} is a ${input.kind}, expected a range` };
        continue;
      }
      if (!isClock(motion, found.parent)) yield { at, related: [], message: `unknown parent ${found.parent}` };
      if (found.kind === "span" && !(found.duration >= 0)) yield { at, related: [], message: "duration must not be negative" };
      if (found.kind === "loop" && !(found.period > 0)) yield { at, related: [], message: "period must be positive" };
    }
  },
};

const clockCycles: Structural = {
  name: "clock-cycles",
  *check(motion) {
    const table = clocksOf(motion);
    for (const clock of Object.keys(table)) {
      const seen = new Set<ClockId>();
      let found = table[clock];
      while (found !== undefined && found.kind !== "input" && !seen.has(found.parent)) {
        if (found.parent === clock) {
          yield { at: { kind: "clock", clock }, related: [], message: "is its own ancestor" };
          break;
        }
        seen.add(found.parent);
        found = table[found.parent];
      }
    }
  },
};

const inputs: Structural = {
  name: "inputs",
  *check(motion) {
    for (const [input, found] of Object.entries(inputsOf(motion))) {
      const at: Subject = { kind: "input", input };
      if (found.kind === "range") {
        if (!(found.min <= found.max)) yield { at, related: [], message: "min is above max" };
        else if (!(found.initial >= found.min && found.initial <= found.max)) yield { at, related: [], message: "initial is outside min and max" };
        continue;
      }
      if (!has(found.values, found.initial)) yield { at, related: [], message: `initial ${found.initial} is not one of its values` };
      for (const [value, choice] of Object.entries(found.values)) {
        const at: Subject = { kind: "choice", input, value };
        if (!(choice.transition >= 0)) yield { at, related: [], message: "transition must not be negative" };
        for (const node of Object.keys(choice.set)) {
          if (!has(motion.nodes, node)) yield { at, related: [{ kind: "node", node }], message: `unknown node ${node}` };
        }
      }
    }
  },
};

const tracks: Structural = {
  name: "tracks",
  *check(motion) {
    for (const [node, properties] of Object.entries(tracksOf(motion))) {
      if (!has(motion.nodes, node)) yield { at: { kind: "node", node }, related: [], message: "has tracks but is not a node" };
      for (const [property, track] of tracksIn(properties)) {
        const at: Subject = { kind: "property", node, property };
        if (!isClock(motion, track.clock)) yield { at, related: [], message: `unknown clock ${track.clock}` };
        if (track.keys.length === 0) yield { at, related: [], message: "has no keys" };
        if (track.keys.some((key, i) => i > 0 && !(key.at > track.keys[i - 1]!.at))) {
          yield { at, related: [], message: "keys must be in increasing order" };
        }
      }
    }
  },
};

const singleOwner: Structural = {
  name: "single-owner",
  *check(motion) {
    const owners = new Map<string, { readonly node: Id; readonly property: Property; readonly by: Map<string, Subject> }>();
    const own = (node: Id, property: Property, owner: Subject) => {
      const key = JSON.stringify([node, property]);
      const entry = owners.get(key) ?? { node, property, by: new Map() };
      entry.by.set(JSON.stringify(owner), owner);
      owners.set(key, entry);
    };
    for (const [node, properties] of Object.entries(tracksOf(motion))) {
      for (const [property, track] of tracksIn(properties)) own(node, property, { kind: "clock", clock: track.clock });
    }
    for (const [input, found] of Object.entries(inputsOf(motion))) {
      if (found.kind !== "choice") continue;
      for (const choice of Object.values(found.values)) {
        for (const [node, pose] of Object.entries(choice.set)) {
          for (const property of Object.keys(pose) as Property[]) own(node, property, { kind: "input", input });
        }
      }
    }
    for (const { node, property, by } of owners.values()) {
      if (by.size > 1) {
        yield { at: { kind: "property", node, property }, related: [...by.values()], message: "has more than one owner" };
      }
    }
  },
};

const contents: Structural = {
  name: "contents",
  *check(motion) {
    for (const [node, found] of Object.entries(motion.nodes)) {
      const at: Subject = { kind: "node", node };
      if (found.kind === "path" && found.points.length < 2) yield { at, related: [], message: "a path needs at least two points" };
      if (found.kind === "rect" && !(found.radius >= 0)) yield { at, related: [], message: "radius must not be negative" };
      if (found.kind === "text" && !(found.fontSize > 0)) yield { at, related: [], message: "font size must be positive" };
      if ("stroke" in found && found.stroke.kind === "solid" && !(found.stroke.width >= 0)) {
        yield { at, related: [], message: "stroke width must not be negative" };
      }
    }
    for (const node of Object.keys(motion.rest)) {
      if (!has(motion.nodes, node)) yield { at: { kind: "node", node }, related: [], message: "has a rest pose but is not a node" };
    }
    if (!(motion.size[0] > 0 && motion.size[1] > 0)) yield { at: { kind: "motion" }, related: [], message: "stage size must be positive" };
  },
};

const structure: ReadonlyArray<Structural> = [tree, contents, clocks, clockCycles, inputs, tracks, singleOwner];
