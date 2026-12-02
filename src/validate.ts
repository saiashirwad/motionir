import { Result, Schema, SchemaIssue } from "effect";
import { audit, rule, type Diagnostic, type Structure, type Use } from "./lint.ts";
import { ClockId, InputId, Motion, NodeId, Subject, timeline, type Id, type Property } from "./model.ts";
import { clocksOf, inputsOf, tracksIn, tracksOf } from "./tables.ts";

declare const checked: unique symbol;

export type Checked<M extends Motion = Motion> = M & { readonly [checked]: true };

export type Validation<M extends Motion = Motion> =
  | { readonly kind: "valid"; readonly motion: Checked<M> }
  | { readonly kind: "invalid"; readonly diagnostics: ReadonlyArray<Diagnostic> };

const has = (table: object, id: string) => Object.hasOwn(table, id);
const isClock = (motion: Motion, id: ClockId) => id === timeline || has(clocksOf(motion), id);

const none = Schema.Struct({});

const tree = rule("tree", {
  options: none,
  data: Schema.Union([
    Schema.Struct({ problem: Schema.Literal("unknown-root"), root: NodeId }),
    Schema.Struct({ problem: Schema.Literal("unknown-child"), child: NodeId }),
    Schema.Struct({ problem: Schema.Literal("second-parent"), child: NodeId }),
    Schema.Struct({ problem: Schema.Literal("unreachable") }),
  ]),
  *check({ motion }: Structure) {
    if (!has(motion.nodes, motion.root)) {
      yield { at: { kind: "motion" }, related: [], data: { problem: "unknown-root", root: motion.root } as const, evidence: { kind: "static" } };
      return;
    }
    const seen = new Set<Id>([motion.root]);
    const stack: Id[] = [motion.root];
    for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
      const node = motion.nodes[id];
      if (node?.kind !== "group") continue;
      for (const child of node.children) {
        if (!has(motion.nodes, child)) {
          yield { at: { kind: "node", node: id }, related: [], data: { problem: "unknown-child", child } as const, evidence: { kind: "static" } };
        } else if (seen.has(child)) {
          yield { at: { kind: "node", node: child }, related: [], data: { problem: "second-parent", child } as const, evidence: { kind: "static" } };
        } else {
          seen.add(child);
          stack.push(child);
        }
      }
    }
    for (const node of Object.keys(motion.nodes)) {
      if (!seen.has(node)) yield { at: { kind: "node", node }, related: [], data: { problem: "unreachable" } as const, evidence: { kind: "static" } };
    }
  },
  describe: (data) =>
    data.problem === "unknown-root" ? `unknown root ${data.root}`
    : data.problem === "unknown-child" ? `unknown child ${data.child}`
    : data.problem === "second-parent" ? "has more than one parent"
    : "is not reachable from the root",
});

const clocks = rule("clocks", {
  options: none,
  data: Schema.Union([
    Schema.Struct({ problem: Schema.Literal("reserved") }),
    Schema.Struct({ problem: Schema.Literal("unknown-input"), input: InputId }),
    Schema.Struct({ problem: Schema.Literal("not-a-range"), input: InputId, found: Schema.String }),
    Schema.Struct({ problem: Schema.Literal("unknown-parent"), parent: ClockId }),
    Schema.Struct({ problem: Schema.Literal("period"), period: Schema.Number }),
  ]),
  *check({ motion }: Structure) {
    if (motion.kind === "still") return;
    if (has(motion.clocks, timeline)) {
      yield { at: { kind: "clock", clock: timeline }, related: [], data: { problem: "reserved" } as const, evidence: { kind: "static" } };
    }
    for (const [clock, found] of Object.entries(motion.clocks)) {
      const at: Subject = { kind: "clock", clock };
      if (found.kind === "input") {
        const input = inputsOf(motion)[found.input];
        const related: Subject[] = [{ kind: "input", input: found.input }];
        if (input === undefined) yield { at, related, data: { problem: "unknown-input", input: found.input } as const, evidence: { kind: "static" } };
        else if (input.kind !== "range") {
          yield { at, related, data: { problem: "not-a-range", input: found.input, found: input.kind } as const, evidence: { kind: "static" } };
        }
        continue;
      }
      if (!isClock(motion, found.parent)) {
        yield { at, related: [], data: { problem: "unknown-parent", parent: found.parent } as const, evidence: { kind: "static" } };
      }
      if (found.kind === "loop" && !(found.period > 0)) {
        yield { at, related: [], data: { problem: "period", period: found.period } as const, evidence: { kind: "static" } };
      }
    }
  },
  describe: (data) =>
    data.problem === "reserved" ? `${timeline} is reserved for the motion's timeline`
    : data.problem === "unknown-input" ? `unknown input ${data.input}`
    : data.problem === "not-a-range" ? `input ${data.input} is a ${data.found}, expected a range`
    : data.problem === "unknown-parent" ? `unknown parent ${data.parent}`
    : "period must be positive",
});

const clockCycles = rule("clock-cycles", {
  options: none,
  data: Schema.Struct({ clock: ClockId }),
  *check({ motion }: Structure) {
    const table = clocksOf(motion);
    for (const clock of Object.keys(table)) {
      const seen = new Set<ClockId>();
      let found = table[clock];
      while (found !== undefined && found.kind !== "input" && !seen.has(found.parent)) {
        if (found.parent === clock) {
          yield { at: { kind: "clock", clock }, related: [], data: { clock }, evidence: { kind: "static" } };
          break;
        }
        seen.add(found.parent);
        found = table[found.parent];
      }
    }
  },
  describe: () => "is its own ancestor",
});

const inputs = rule("inputs", {
  options: none,
  data: Schema.Union([
    Schema.Struct({ problem: Schema.Literal("range-order"), min: Schema.Number, max: Schema.Number }),
    Schema.Struct({ problem: Schema.Literal("initial-outside"), initial: Schema.Number, min: Schema.Number, max: Schema.Number }),
    Schema.Struct({ problem: Schema.Literal("initial-not-a-value"), initial: Schema.String }),
    Schema.Struct({ problem: Schema.Literal("unknown-node"), node: NodeId }),
  ]),
  *check({ motion }: Structure) {
    for (const [input, found] of Object.entries(inputsOf(motion))) {
      const at: Subject = { kind: "input", input };
      if (found.kind === "range") {
        const { min, max, initial } = found;
        if (!(min <= max)) yield { at, related: [], data: { problem: "range-order", min, max } as const, evidence: { kind: "static" } };
        else if (!(initial >= min && initial <= max)) {
          yield { at, related: [], data: { problem: "initial-outside", initial, min, max } as const, evidence: { kind: "static" } };
        }
        continue;
      }
      if (!has(found.values, found.initial)) {
        yield { at, related: [], data: { problem: "initial-not-a-value", initial: found.initial } as const, evidence: { kind: "static" } };
      }
      for (const [value, choice] of Object.entries(found.values)) {
        for (const node of Object.keys(choice.set)) {
          if (!has(motion.nodes, node)) {
            yield {
              at: { kind: "choice", input, value },
              related: [{ kind: "node", node }],
              data: { problem: "unknown-node", node } as const,
              evidence: { kind: "static" },
            };
          }
        }
      }
    }
  },
  describe: (data) =>
    data.problem === "range-order" ? "min is above max"
    : data.problem === "initial-outside" ? "initial is outside min and max"
    : data.problem === "initial-not-a-value" ? `initial ${data.initial} is not one of its values`
    : `unknown node ${data.node}`,
});

const tracks = rule("tracks", {
  options: none,
  data: Schema.Union([
    Schema.Struct({ problem: Schema.Literal("not-a-node") }),
    Schema.Struct({ problem: Schema.Literal("unknown-clock"), clock: ClockId }),
    Schema.Struct({ problem: Schema.Literal("no-keys") }),
    Schema.Struct({ problem: Schema.Literal("key-order") }),
  ]),
  *check({ motion }: Structure) {
    for (const [node, properties] of Object.entries(tracksOf(motion))) {
      if (!has(motion.nodes, node)) {
        yield { at: { kind: "node", node }, related: [], data: { problem: "not-a-node" } as const, evidence: { kind: "static" } };
      }
      for (const [property, track] of tracksIn(properties)) {
        const at: Subject = { kind: "property", node, property };
        if (!isClock(motion, track.clock)) {
          yield { at, related: [], data: { problem: "unknown-clock", clock: track.clock } as const, evidence: { kind: "static" } };
        }
        if (track.keys.length === 0) yield { at, related: [], data: { problem: "no-keys" } as const, evidence: { kind: "static" } };
        if (track.keys.some((key, i) => i > 0 && !(key.at > track.keys[i - 1]!.at))) {
          yield { at, related: [], data: { problem: "key-order" } as const, evidence: { kind: "static" } };
        }
      }
    }
  },
  describe: (data) =>
    data.problem === "not-a-node" ? "has tracks but is not a node"
    : data.problem === "unknown-clock" ? `unknown clock ${data.clock}`
    : data.problem === "no-keys" ? "has no keys"
    : "keys must be in increasing order",
});

const singleOwner = rule("single-owner", {
  options: none,
  data: Schema.Struct({ owners: Schema.Array(Subject) }),
  *check({ motion }: Structure) {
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
        yield { at: { kind: "property", node, property }, related: [...by.values()], data: { owners: [...by.values()] }, evidence: { kind: "static" } };
      }
    }
  },
  describe: () => "has more than one owner",
});

const contents = rule("contents", {
  options: none,
  data: Schema.Union([
    Schema.Struct({ problem: Schema.Literal("short-path"), points: Schema.Number }),
    Schema.Struct({ problem: Schema.Literal("negative-radius"), radius: Schema.Number }),
    Schema.Struct({ problem: Schema.Literal("negative-stroke"), width: Schema.Number }),
    Schema.Struct({ problem: Schema.Literal("font-size"), fontSize: Schema.Number }),
    Schema.Struct({ problem: Schema.Literal("rest-without-node") }),
  ]),
  *check({ motion }: Structure) {
    for (const [node, found] of Object.entries(motion.nodes)) {
      const at: Subject = { kind: "node", node };
      if (found.kind === "path" && found.points.length < 2) {
        yield { at, related: [], data: { problem: "short-path", points: found.points.length } as const, evidence: { kind: "static" } };
      }
      if (found.kind === "rect" && !(found.radius >= 0)) {
        yield { at, related: [], data: { problem: "negative-radius", radius: found.radius } as const, evidence: { kind: "static" } };
      }
      if (found.kind === "text" && !(found.fontSize > 0)) {
        yield { at, related: [], data: { problem: "font-size", fontSize: found.fontSize } as const, evidence: { kind: "static" } };
      }
      if ("stroke" in found && found.stroke.kind === "solid" && !(found.stroke.width >= 0)) {
        yield { at, related: [], data: { problem: "negative-stroke", width: found.stroke.width } as const, evidence: { kind: "static" } };
      }
    }
    for (const node of Object.keys(motion.rest)) {
      if (!has(motion.nodes, node)) {
        yield { at: { kind: "node", node }, related: [], data: { problem: "rest-without-node" } as const, evidence: { kind: "static" } };
      }
    }
  },
  describe: (data) =>
    data.problem === "short-path" ? "a path needs at least two points"
    : data.problem === "negative-radius" ? "radius must not be negative"
    : data.problem === "negative-stroke" ? "stroke width must not be negative"
    : data.problem === "font-size" ? "font size must be positive"
    : "has a rest pose but is not a node",
});

export const structure: ReadonlyArray<Use<Structure>> = [tree(), contents(), clocks(), clockCycles(), inputs(), tracks(), singleOwner()];

export function validate<M extends Motion>(input: M): Validation<M>;
export function validate(input: unknown): Validation;
export function validate(input: unknown): Validation {
  const decoded = Schema.decodeUnknownResult(Motion)(input, { errors: "all" });
  if (Result.isFailure(decoded)) {
    return {
      kind: "invalid",
      diagnostics: SchemaIssue.makeFormatterStandardSchemaV1()(decoded.failure.issue).issues.map(({ path = [], message }): Diagnostic => {
        const where = path.map((key) => String(typeof key === "object" ? key.key : key)).join(".");
        return {
          at: { kind: "motion" },
          related: [],
          data: { path: where },
          evidence: { kind: "static" },
          rule: "schema",
          label: "schema",
          severity: "error",
          options: undefined,
          message: where === "" ? message : `${where}: ${message}`,
        };
      }),
    };
  }
  const diagnostics = audit(decoded.success, structure).flatMap((outcome) => outcome.diagnostics);
  return diagnostics.some((diagnostic) => diagnostic.severity === "error")
    ? { kind: "invalid", diagnostics }
    : { kind: "valid", motion: decoded.success as Checked };
}
