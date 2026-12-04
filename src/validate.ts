import { time, type Binding, type Ease, type Property, type SceneIR } from "./ir.ts";
import type { Issue } from "./types.ts";

const has = (table: object, key: string): boolean => Object.hasOwn(table, key);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const issue = (path: string, message: string): Issue => ({ path, message });
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const properties: ReadonlyArray<Property> = [
  "offset",
  "rotate",
  "scale",
  "opacity",
  "size",
  "fill",
  "radius",
  "strokeWidth",
  "strokeColor",
  "visible",
  "content",
];

const vector = (value: unknown, length: number): value is ReadonlyArray<number> =>
  Array.isArray(value) && value.length === length && value.every(finite);

function valueMessage(property: Property, value: unknown): string | undefined {
  switch (property) {
    case "offset":
    case "scale":
      return vector(value, 2) ? undefined : `${property} must be two finite numbers`;
    case "size":
      return !vector(value, 2) ? "size must be two finite numbers" : value.some((n) => n < 0) ? "size components must not be negative" : undefined;
    case "fill":
    case "strokeColor":
      return vector(value, 4) ? undefined : `${property} must be four finite numbers`;
    case "visible":
      return typeof value === "boolean" ? undefined : "visible must be a boolean";
    case "content":
      return typeof value === "string" ? undefined : "content must be a string";
    default:
      return finite(value) ? undefined : `${property} must be a finite number`;
  }
}

function easeIssues(path: string, ease: Ease | undefined): ReadonlyArray<Issue> {
  if (!isRecord(ease)) return [issue(path, "ease must be an object")];
  if (ease.kind === "linear" || ease.kind === "step") return [];
  if (ease.kind !== "cubic") return [issue(path, "unknown ease kind")];
  if (![ease.x1, ease.y1, ease.x2, ease.y2].every(finite)) return [issue(path, "cubic ease needs four finite numbers")];
  return ease.x1 >= 0 && ease.x1 <= 1 && ease.x2 >= 0 && ease.x2 <= 1 ? [] : [issue(path, "cubic ease x1 and x2 must be within [0, 1]")];
}

const isDriver = (ir: SceneIR, id: string): boolean => id === time || has(ir.clocks, id) || ir.inputs[id]?.kind === "range";

function bindingIssues(ir: SceneIR, path: string, property: Property, binding: Binding<unknown>): ReadonlyArray<Issue> {
  if (!isRecord(binding)) return [issue(path, "binding must be an object")];
  switch (binding.kind) {
    case "const": {
      const message = valueMessage(property, binding.value);
      return message === undefined ? [] : [issue(path, message)];
    }
    case "keys": {
      const out: Issue[] = [];
      if (typeof binding.clock !== "string" || !isDriver(ir, binding.clock)) out.push(issue(path, `unknown clock or range ${String(binding.clock)}`));
      if (!Array.isArray(binding.keys) || binding.keys.length === 0) return [...out, issue(path, "keys must not be empty")];
      binding.keys.forEach((key, i) => {
        const at = `${path}.keys.${i}`;
        if (!finite(key?.at)) out.push(issue(at, "at must be a finite number"));
        else if (i > 0 && finite(binding.keys[i - 1]?.at) && key.at < binding.keys[i - 1]!.at) out.push(issue(at, "keys must be sorted by at"));
        const message = valueMessage(property, key?.value);
        if (message !== undefined) out.push(issue(at, message));
        out.push(...easeIssues(at, key?.ease));
      });
      return out;
    }
    case "match": {
      const input = ir.inputs[binding.input];
      if (input === undefined) return [issue(path, `unknown input ${binding.input}`)];
      if (input.kind !== "choice") return [issue(path, `match input ${binding.input} is not a choice`)];
      const cases = isRecord(binding.cases) ? Object.entries(binding.cases) : [];
      const out = cases.flatMap(([value, each]) => [
        ...(input.values.includes(value) ? [] : [issue(`${path}.cases.${value}`, `${value} is not a value of ${binding.input}`)]),
        ...bindingIssues(ir, `${path}.cases.${value}`, property, each),
      ]);
      return binding.default === undefined ? out : [...out, ...bindingIssues(ir, `${path}.default`, property, binding.default)];
    }
    default:
      return [issue(path, "unknown binding kind")];
  }
}

function headerIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const out: Issue[] = [];
  if (!vector(ir.size, 2) || ir.size.some((n) => n <= 0)) out.push(issue("size", "size must be two positive finite numbers"));
  if (!finite(ir.duration) || ir.duration < 0) out.push(issue("duration", "duration must be a finite number >= 0"));
  return out;
}

function idIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const tables = { nodes: ir.nodes, clocks: ir.clocks, inputs: ir.inputs };
  const out: Issue[] = [];
  const owner = new Map<string, string>();
  for (const [name, table] of Object.entries(tables)) {
    for (const id of Object.keys(table)) {
      if (id === time) out.push(issue(`${name}.${id}`, `${time} is a reserved id`));
      const first = owner.get(id);
      if (first === undefined) owner.set(id, name);
      else out.push(issue(`${name}.${id}`, `id is already declared in ${first}`));
    }
  }
  return out;
}

function treeIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const root = ir.nodes[ir.root];
  if (root === undefined) return [issue("root", `unknown root ${ir.root}`)];
  if (root.kind !== "group") return [issue(`nodes.${ir.root}`, "root must be a group")];
  const out: Issue[] = [];
  const parents = new Map<string, string>();
  const visit = (id: string, path: ReadonlyArray<string>): void => {
    const node = ir.nodes[id];
    if (node?.kind !== "group") return;
    const seen = new Set<string>();
    for (const child of node.children) {
      if (!has(ir.nodes, child)) out.push(issue(`nodes.${id}`, `unknown child ${child}`));
      else if (seen.has(child)) out.push(issue(`nodes.${id}`, `duplicate child ${child}`));
      else if (path.includes(child)) out.push(issue(`nodes.${id}`, `cycle through ${child}`));
      else if (parents.has(child)) out.push(issue(`nodes.${child}`, "has more than one parent"));
      else {
        parents.set(child, id);
        visit(child, [...path, child]);
      }
      seen.add(child);
    }
  };
  visit(ir.root, [ir.root]);
  for (const id of Object.keys(ir.nodes)) {
    if (id !== ir.root && !parents.has(id)) out.push(issue(`nodes.${id}`, "is not reachable from the root"));
  }
  return out;
}

function nodeIssues(ir: SceneIR): ReadonlyArray<Issue> {
  return Object.entries(ir.nodes).flatMap(([id, node]): ReadonlyArray<Issue> => {
    const path = `nodes.${id}`;
    switch (node.kind) {
      case "text":
        return [
          ...(finite(node.fontSize) && node.fontSize > 0 ? [] : [issue(path, "fontSize must be a positive finite number")]),
          ...(finite(node.weight) ? [] : [issue(path, "weight must be a finite number")]),
        ];
      case "path":
        return node.points.every((p) => vector(p, 2)) ? [] : [issue(path, "points must be pairs of finite numbers")];
      default:
        return [];
    }
  });
}

function clockIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const out: Issue[] = [];
  for (const [id, clock] of Object.entries(ir.clocks)) {
    const path = `clocks.${id}`;
    if (!isDriver(ir, clock.parent)) out.push(issue(path, `unknown clock or range ${String(clock.parent)}`));
    if (clock.kind === "span") {
      if (!finite(clock.start)) out.push(issue(path, "start must be a finite number"));
      if (!finite(clock.duration) || clock.duration < 0) out.push(issue(path, "duration must be a finite number >= 0"));
    } else if (!finite(clock.period) || clock.period <= 0) out.push(issue(path, "period must be a finite number > 0"));
    const seen = new Set<string>([id]);
    for (let at = ir.clocks[clock.parent]; at !== undefined; at = ir.clocks[at.parent]) {
      if (seen.has(at.parent)) {
        if (at.parent === id) out.push(issue(path, "clock parents form a cycle"));
        break;
      }
      seen.add(at.parent);
    }
  }
  return out;
}

function inputIssues(ir: SceneIR): ReadonlyArray<Issue> {
  return Object.entries(ir.inputs).flatMap(([id, input]): ReadonlyArray<Issue> => {
    const path = `inputs.${id}`;
    if (input.kind === "range") {
      if (![input.min, input.max, input.initial].every(finite)) return [issue(path, "min, max and initial must be finite numbers")];
      return [
        ...(input.min > input.max ? [issue(path, "min must not exceed max")] : []),
        ...(input.initial < input.min || input.initial > input.max ? [issue(path, "initial must be within min and max")] : []),
      ];
    }
    const out: Issue[] = [];
    if (input.values.length === 0) out.push(issue(path, "values must not be empty"));
    if (new Set(input.values).size !== input.values.length) out.push(issue(path, "values must be unique"));
    if (!input.values.includes(input.initial)) out.push(issue(path, `initial ${input.initial} is not one of the values`));
    if (!finite(input.transition) || input.transition < 0) out.push(issue(path, "transition must be a finite number >= 0"));
    return [...out, ...easeIssues(path, input.ease)];
  });
}

function bindingTableIssues(ir: SceneIR): ReadonlyArray<Issue> {
  return Object.entries(ir.bindings).flatMap(([id, bindings]): ReadonlyArray<Issue> => {
    if (!has(ir.nodes, id)) return [issue(`bindings.${id}`, "binding for unknown node")];
    return Object.entries(bindings).flatMap(([property, binding]) =>
      properties.includes(property as Property)
        ? bindingIssues(ir, `bindings.${id}.${property}`, property as Property, binding as Binding<unknown>)
        : [issue(`bindings.${id}.${property}`, "unknown property")],
    );
  });
}

export function validateIR(ir: SceneIR): ReadonlyArray<Issue> {
  return [
    ...headerIssues(ir),
    ...idIssues(ir),
    ...treeIssues(ir),
    ...nodeIssues(ir),
    ...clockIssues(ir),
    ...inputIssues(ir),
    ...bindingTableIssues(ir),
  ];
}
