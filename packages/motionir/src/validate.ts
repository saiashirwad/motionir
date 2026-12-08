import {
  time,
  type Binding,
  type ClipShape,
  type Ease,
  type Paint,
  type PathSeg,
  type Property,
  type SceneIR,
} from "./ir.ts";
import type { Issue } from "./types.ts";

const has = (table: object, key: string): boolean => Object.hasOwn(table, key);
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const issue = (path: string, message: string): Issue => ({ path, message });
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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

const vector = (
  value: unknown,
  length: number,
): value is ReadonlyArray<number> =>
  Array.isArray(value) && value.length === length && value.every(finite);

function stopsMessage(stops: unknown): string | undefined {
  if (!Array.isArray(stops) || stops.length < 2)
    return "gradient paint needs at least two stops";
  let prev = -Infinity;
  for (const stop of stops) {
    if (
      !Array.isArray(stop) ||
      stop.length !== 2 ||
      !finite(stop[0]) ||
      stop[0] < 0 ||
      stop[0] > 1 ||
      !vector(stop[1], 4)
    ) {
      return "gradient paint stops must be [offset, color] pairs in [0, 1]";
    }
    if (stop[0] < prev) return "gradient stops must be sorted by at";
    prev = stop[0];
  }
  return undefined;
}

function paintMessage(value: unknown): string | undefined {
  if (!isRecord(value)) return "fill must be a paint object";
  const paint = value as unknown as Paint;
  switch (paint.kind) {
    case "solid":
      return vector(paint.color, 4)
        ? undefined
        : "solid paint color must be four finite numbers";
    case "linear":
      return !vector(paint.from, 2) || !vector(paint.to, 2)
        ? "linear paint needs finite from and to vectors"
        : stopsMessage(paint.stops);
    case "radial":
      if (!vector(paint.center, 2))
        return "radial paint needs a finite center vector";
      if (!finite(paint.radius) || paint.radius <= 0)
        return "radial gradient radius must be a positive finite number";
      return stopsMessage(paint.stops);
    case "conic":
      return !vector(paint.center, 2) || !finite(paint.angle)
        ? "conic paint needs finite center and angle"
        : stopsMessage(paint.stops);
    default:
      return "unknown paint kind";
  }
}

function segmentIssues(
  path: string,
  segments: ReadonlyArray<PathSeg>,
): ReadonlyArray<Issue> {
  if (!Array.isArray(segments))
    return [issue(path, "segments must be an array")];
  const out: Issue[] = [];
  segments.forEach((seg, i) => {
    const at = `${path}.segments.${i}`;
    if (!isRecord(seg)) {
      out.push(issue(at, "segment must be an object"));
      return;
    }
    switch (seg.kind) {
      case "move":
      case "line":
        if (!vector(seg.to, 2))
          out.push(issue(at, `${seg.kind} segment needs a finite to vector`));
        break;
      case "cubic":
        if (!vector(seg.c1, 2) || !vector(seg.c2, 2) || !vector(seg.to, 2))
          out.push(
            issue(at, "cubic segment needs finite c1, c2 and to vectors"),
          );
        break;
      case "close":
        break;
      default:
        out.push(issue(at, "unknown path segment kind"));
    }
  });
  return out;
}

function clipShapeIssues(path: string, shape: ClipShape): ReadonlyArray<Issue> {
  if (!isRecord(shape)) return [issue(path, "clip shape must be an object")];
  switch (shape.kind) {
    case "rect":
    case "ellipse":
      return [];
    case "path":
      return segmentIssues(`${path}.shape`, shape.segments);
    default:
      return [issue(path, "unknown clip shape kind")];
  }
}

function valueMessage(property: Property, value: unknown): string | undefined {
  switch (property) {
    case "offset":
    case "scale":
      return vector(value, 2)
        ? undefined
        : `${property} must be two finite numbers`;
    case "size":
      return !vector(value, 2)
        ? "size must be two finite numbers"
        : value.some((n) => n < 0)
          ? "size components must not be negative"
          : undefined;
    case "fill":
      return paintMessage(value);
    case "strokeColor":
      return vector(value, 4)
        ? undefined
        : "strokeColor must be four finite numbers";
    case "visible":
      return typeof value === "boolean"
        ? undefined
        : "visible must be a boolean";
    case "content":
      return typeof value === "string" ? undefined : "content must be a string";
    default:
      return finite(value) ? undefined : `${property} must be a finite number`;
  }
}

function easeIssues(
  path: string,
  ease: Ease | undefined,
): ReadonlyArray<Issue> {
  if (!isRecord(ease)) return [issue(path, "ease must be an object")];
  if (ease.kind === "linear" || ease.kind === "step") return [];
  if (ease.kind !== "cubic") return [issue(path, "unknown ease kind")];
  if (![ease.x1, ease.y1, ease.x2, ease.y2].every(finite))
    return [issue(path, "cubic ease needs four finite numbers")];
  return ease.x1 >= 0 && ease.x1 <= 1 && ease.x2 >= 0 && ease.x2 <= 1
    ? []
    : [issue(path, "cubic ease x1 and x2 must be within [0, 1]")];
}

const isDriver = (ir: SceneIR, id: string): boolean =>
  id === time || has(ir.clocks, id) || ir.params[id]?.kind === "range";

function bindingIssues(
  ir: SceneIR,
  path: string,
  property: Property,
  binding: Binding<unknown>,
): ReadonlyArray<Issue> {
  if (!isRecord(binding)) return [issue(path, "binding must be an object")];
  switch (binding.kind) {
    case "const": {
      const message = valueMessage(property, binding.value);
      return message === undefined ? [] : [issue(path, message)];
    }
    case "keyframes": {
      const out: Issue[] = [];
      if (typeof binding.clock !== "string" || !isDriver(ir, binding.clock))
        out.push(
          issue(path, `unknown clock or range ${String(binding.clock)}`),
        );
      if (!Array.isArray(binding.keyframes) || binding.keyframes.length === 0)
        return [...out, issue(path, "keyframes must not be empty")];
      binding.keyframes.forEach((kf, i) => {
        const at = `${path}.keyframes.${i}`;
        if (!finite(kf?.at)) out.push(issue(at, "at must be a finite number"));
        else if (
          i > 0 &&
          finite(binding.keyframes[i - 1]?.at) &&
          kf.at < binding.keyframes[i - 1]!.at
        )
          out.push(issue(at, "keyframes must be sorted by at"));
        const message = valueMessage(property, kf?.value);
        if (message !== undefined) out.push(issue(at, message));
        out.push(...easeIssues(at, kf?.ease));
      });
      return out;
    }
    case "match": {
      const param = ir.params[binding.param];
      if (param === undefined)
        return [issue(path, `unknown param ${binding.param}`)];
      if (param.kind !== "choice")
        return [issue(path, `match param ${binding.param} is not a choice`)];
      const cases = isRecord(binding.cases)
        ? Object.entries(binding.cases)
        : [];
      const out = cases.flatMap(([value, each]) => [
        ...(param.values.includes(value)
          ? []
          : [
              issue(
                `${path}.cases.${value}`,
                `${value} is not a value of ${binding.param}`,
              ),
            ]),
        ...bindingIssues(ir, `${path}.cases.${value}`, property, each),
      ]);
      return binding.default === undefined
        ? out
        : [
            ...out,
            ...bindingIssues(ir, `${path}.default`, property, binding.default),
          ];
    }
    default:
      return [issue(path, "unknown binding kind")];
  }
}

function headerIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const out: Issue[] = [];
  if (!vector(ir.size, 2) || ir.size.some((n) => n <= 0))
    out.push(issue("size", "size must be two positive finite numbers"));
  if (!finite(ir.duration) || ir.duration < 0)
    out.push(issue("duration", "duration must be a finite number >= 0"));
  return out;
}

function idIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const tables = { layers: ir.layers, clocks: ir.clocks, params: ir.params };
  const out: Issue[] = [];
  const owner = new Map<string, string>();
  for (const [name, table] of Object.entries(tables)) {
    for (const id of Object.keys(table)) {
      if (id === time)
        out.push(issue(`${name}.${id}`, `${time} is a reserved id`));
      const first = owner.get(id);
      if (first === undefined) owner.set(id, name);
      else
        out.push(issue(`${name}.${id}`, `id is already declared in ${first}`));
    }
  }
  return out;
}

function treeIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const root = ir.layers[ir.root];
  if (root === undefined) return [issue("root", `unknown root ${ir.root}`)];
  if (root.kind !== "group" && root.kind !== "clip")
    return [issue(`layers.${ir.root}`, "root must be a group or clip")];
  const out: Issue[] = [];
  const parents = new Map<string, string>();
  const visit = (id: string, path: ReadonlyArray<string>): void => {
    const layer = ir.layers[id];
    if (layer?.kind !== "group" && layer?.kind !== "clip") return;
    const seen = new Set<string>();
    for (const child of layer.children) {
      if (!has(ir.layers, child))
        out.push(issue(`layers.${id}`, `unknown child ${child}`));
      else if (seen.has(child))
        out.push(issue(`layers.${id}`, `duplicate child ${child}`));
      else if (path.includes(child))
        out.push(issue(`layers.${id}`, `cycle through ${child}`));
      else if (parents.has(child))
        out.push(issue(`layers.${child}`, "has more than one parent"));
      else {
        parents.set(child, id);
        visit(child, [...path, child]);
      }
      seen.add(child);
    }
  };
  visit(ir.root, [ir.root]);
  for (const id of Object.keys(ir.layers)) {
    if (id !== ir.root && !parents.has(id))
      out.push(issue(`layers.${id}`, "is not reachable from the root"));
  }
  return out;
}

function layerIssues(ir: SceneIR): ReadonlyArray<Issue> {
  return Object.entries(ir.layers).flatMap(
    ([id, layer]): ReadonlyArray<Issue> => {
      const path = `layers.${id}`;
      switch (layer.kind) {
        case "text": {
          const out: Issue[] = [
            ...(finite(layer.fontSize) && layer.fontSize > 0
              ? []
              : [issue(path, "fontSize must be a positive finite number")]),
            ...(finite(layer.weight)
              ? []
              : [issue(path, "weight must be a finite number")]),
          ];
          if (layer.metrics !== undefined) {
            for (const [text, size] of Object.entries(layer.metrics)) {
              if (!vector(size, 2) || size.some((n) => n < 0))
                out.push(
                  issue(
                    `${path}.metrics.${text}`,
                    "metric size must be two non-negative finite numbers",
                  ),
                );
            }
          }
          return out;
        }
        case "path":
          return segmentIssues(path, layer.segments);
        case "clip":
          return clipShapeIssues(path, layer.shape);
        default:
          return [];
      }
    },
  );
}

function clockIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const out: Issue[] = [];
  for (const [id, clock] of Object.entries(ir.clocks)) {
    const path = `clocks.${id}`;
    if (!isDriver(ir, clock.parent))
      out.push(issue(path, `unknown clock or range ${String(clock.parent)}`));
    if (clock.kind === "span") {
      if (!finite(clock.start))
        out.push(issue(path, "start must be a finite number"));
      if (!finite(clock.duration) || clock.duration < 0)
        out.push(issue(path, "duration must be a finite number >= 0"));
    } else if (!finite(clock.period) || clock.period <= 0)
      out.push(issue(path, "period must be a finite number > 0"));
    const seen = new Set<string>([id]);
    for (
      let at = ir.clocks[clock.parent];
      at !== undefined;
      at = ir.clocks[at.parent]
    ) {
      if (seen.has(at.parent)) {
        if (at.parent === id)
          out.push(issue(path, "clock parents form a cycle"));
        break;
      }
      seen.add(at.parent);
    }
  }
  return out;
}

function paramIssues(ir: SceneIR): ReadonlyArray<Issue> {
  return Object.entries(ir.params).flatMap(
    ([id, param]): ReadonlyArray<Issue> => {
      const path = `params.${id}`;
      if (param.kind === "range") {
        if (![param.min, param.max, param.initial].every(finite))
          return [issue(path, "min, max and initial must be finite numbers")];
        return [
          ...(param.min > param.max
            ? [issue(path, "min must not exceed max")]
            : []),
          ...(param.initial < param.min || param.initial > param.max
            ? [issue(path, "initial must be within min and max")]
            : []),
        ];
      }
      const out: Issue[] = [];
      if (param.values.length === 0)
        out.push(issue(path, "values must not be empty"));
      if (new Set(param.values).size !== param.values.length)
        out.push(issue(path, "values must be unique"));
      if (!param.values.includes(param.initial))
        out.push(
          issue(path, `initial ${param.initial} is not one of the values`),
        );
      if (!finite(param.transition) || param.transition < 0)
        out.push(issue(path, "transition must be a finite number >= 0"));
      return [...out, ...easeIssues(path, param.ease)];
    },
  );
}

function bindingTableIssues(ir: SceneIR): ReadonlyArray<Issue> {
  return Object.entries(ir.bindings).flatMap(
    ([id, bindings]): ReadonlyArray<Issue> => {
      if (!has(ir.layers, id))
        return [issue(`bindings.${id}`, "binding for unknown layer")];
      return Object.entries(bindings).flatMap(([property, binding]) =>
        properties.includes(property as Property)
          ? bindingIssues(
              ir,
              `bindings.${id}.${property}`,
              property as Property,
              binding as Binding<unknown>,
            )
          : [issue(`bindings.${id}.${property}`, "unknown property")],
      );
    },
  );
}

export function validateIR(ir: SceneIR): ReadonlyArray<Issue> {
  return [
    ...headerIssues(ir),
    ...idIssues(ir),
    ...treeIssues(ir),
    ...layerIssues(ir),
    ...clockIssues(ir),
    ...paramIssues(ir),
    ...bindingTableIssues(ir),
  ];
}
