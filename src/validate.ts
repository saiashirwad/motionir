import { lint, type Diagnostic, type Finding, type Rule } from "./lint.ts";
import type { Clock, ClockId, Id, Input, InputId, Motion } from "./model.ts";

declare const checked: unique symbol;

export type Checked<M extends Motion = Motion> = M & { readonly [checked]: true };

export type Validation<M extends Motion> =
  | { readonly kind: "valid"; readonly motion: Checked<M> }
  | { readonly kind: "invalid"; readonly diagnostics: ReadonlyArray<Diagnostic> };

export function validate<M extends Motion>(motion: M): Validation<M> {
  const diagnostics = lint<Motion>(motion, structure);
  return diagnostics.length === 0
    ? { kind: "valid", motion: motion as Checked<M> }
    : { kind: "invalid", diagnostics };
}

export const inputsOf = (motion: Motion): Readonly<Record<InputId, Input>> =>
  motion.kind === "interactive" ? motion.inputs : {};

const clocksOf = (motion: Motion): Readonly<Record<ClockId, Clock>> => (motion.kind === "still" ? {} : motion.clocks);

const has = (table: object, id: string) => Object.hasOwn(table, id);

function* input(motion: Motion, at: Finding["at"], id: InputId, expected: Input["kind"]): Generator<Finding> {
  const found = inputsOf(motion)[id];
  if (found === undefined) yield { at, message: `unknown input ${id}` };
  else if (found.kind !== expected) yield { at, message: `input ${id} is a ${found.kind}, expected a ${expected}` };
}

export const tree: Rule<Motion> = {
  name: "tree",
  *check(motion) {
    if (!has(motion.nodes, motion.root)) {
      yield { at: { kind: "motion" }, message: `unknown root ${motion.root}` };
      return;
    }
    const seen = new Set<Id>([motion.root]);
    const stack: Id[] = [motion.root];
    for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
      const node = motion.nodes[id];
      if (node?.kind !== "group") continue;
      for (const child of node.children) {
        if (!has(motion.nodes, child)) yield { at: { kind: "node", id }, message: `unknown child ${child}` };
        else if (seen.has(child)) yield { at: { kind: "node", id: child }, message: "has more than one parent" };
        else {
          seen.add(child);
          stack.push(child);
        }
      }
    }
    for (const id of Object.keys(motion.nodes)) {
      if (!seen.has(id)) yield { at: { kind: "node", id }, message: "is not reachable from the root" };
    }
  },
};

export const clockReferences: Rule<Motion> = {
  name: "clock-references",
  *check(motion) {
    const clocks = clocksOf(motion);
    for (const [id, clock] of Object.entries(clocks)) {
      const at = { kind: "clock", id } as const;
      if ("parent" in clock && !has(clocks, clock.parent)) yield { at, message: `unknown parent ${clock.parent}` };
      if (clock.kind === "input") yield* input(motion, at, clock.input, "range");
      if (clock.kind === "change") yield* input(motion, at, clock.input, "choice");
    }
  },
};

export const clockCycles: Rule<Motion> = {
  name: "clock-cycles",
  *check(motion) {
    const clocks = clocksOf(motion);
    for (const id of Object.keys(clocks)) {
      const seen = new Set<ClockId>();
      let clock = clocks[id];
      while (clock !== undefined && "parent" in clock && !seen.has(clock.parent)) {
        if (clock.parent === id) {
          yield { at: { kind: "clock", id }, message: "is its own ancestor" };
          break;
        }
        seen.add(clock.parent);
        clock = clocks[clock.parent];
      }
    }
  },
};

export const clockLengths: Rule<Motion> = {
  name: "clock-lengths",
  *check(motion) {
    for (const [id, clock] of Object.entries(clocksOf(motion))) {
      const at = { kind: "clock", id } as const;
      if (clock.kind === "loop" && !(clock.period > 0)) yield { at, message: "period must be positive" };
      if ("duration" in clock && !(clock.duration >= 0)) yield { at, message: "duration must not be negative" };
    }
  },
};

export const transitions: Rule<Motion> = {
  name: "transitions",
  *check(motion) {
    const seen = new Set<InputId>();
    for (const [id, clock] of Object.entries(clocksOf(motion))) {
      if (clock.kind !== "change") continue;
      if (seen.has(clock.input)) yield { at: { kind: "clock", id }, message: `input ${clock.input} already has a transition` };
      seen.add(clock.input);
    }
  },
};

export const inputRanges: Rule<Motion> = {
  name: "input-ranges",
  *check(motion) {
    for (const [id, found] of Object.entries(inputsOf(motion))) {
      if (found.kind === "range" && !(found.min <= found.max)) yield { at: { kind: "input", id }, message: "min is above max" };
    }
  },
};

export const lanes: Rule<Motion> = {
  name: "lanes",
  *check(motion) {
    if (motion.kind === "still") return;
    for (const [index, lane] of motion.lanes.entries()) {
      const at = { kind: "lane", index } as const;
      if (!has(motion.nodes, lane.node)) yield { at, message: `unknown node ${lane.node}` };
      if (!has(motion.clocks, lane.clock)) yield { at, message: `unknown clock ${lane.clock}` };
      if (lane.keys.length === 0) yield { at, message: "has no keys" };
      if (lane.keys.some((key, i) => i > 0 && !(key.t > lane.keys[i - 1]!.t))) {
        yield { at, message: "keys must be in increasing time" };
      }
    }
  },
};

export const variants: Rule<Motion> = {
  name: "variants",
  *check(motion) {
    if (motion.kind !== "interactive") return;
    const seen = new Set<string>();
    for (const [index, variant] of motion.variants.entries()) {
      const at = { kind: "variant", index } as const;
      yield* input(motion, at, variant.input, "choice");
      const found = motion.inputs[variant.input];
      if (found?.kind === "choice" && !found.values.includes(variant.value)) {
        yield { at, message: `${variant.value} is not a value of ${variant.input}` };
      }
      const key = JSON.stringify([variant.input, variant.value]);
      if (seen.has(key)) yield { at, message: `${variant.input} = ${variant.value} is already defined` };
      seen.add(key);
      for (const override of variant.set) {
        if (!has(motion.nodes, override.node)) yield { at, message: `unknown node ${override.node}` };
      }
    }
  },
};

export const singleOwner: Rule<Motion> = {
  name: "single-owner",
  *check(motion) {
    if (motion.kind === "still") return;
    const owners = new Map<string, Set<string>>();
    const own = (node: Id, property: string, owner: string) => {
      const key = `${node}.${property}`;
      owners.set(key, (owners.get(key) ?? new Set()).add(owner));
    };
    for (const [index, lane] of motion.lanes.entries()) own(lane.node, lane.kind, `lane ${index}`);
    if (motion.kind === "interactive") {
      for (const variant of motion.variants) {
        for (const override of variant.set) own(override.node, override.kind, `input ${variant.input}`);
      }
    }
    for (const [key, set] of owners) {
      if (set.size > 1) yield { at: { kind: "motion" }, message: `${key} is set by ${[...set].join(", ")}` };
    }
  },
};

export const structure: ReadonlyArray<Rule<Motion>> = [
  tree,
  clockReferences,
  clockCycles,
  clockLengths,
  transitions,
  inputRanges,
  lanes,
  variants,
  singleOwner,
];
