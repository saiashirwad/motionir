import { stringsOf } from "./evaluate.ts";
import {
  own,
  properties,
  rootClock,
  type Binding,
  type Bindings,
  type Color,
  type Ease,
  type Paint,
  type PathSeg,
  type Property,
  type PropertyMap,
  type SceneIR,
  type StrokeStyle,
  type Trace,
  type Vec,
} from "./ir.ts";
import type { Issue } from "./types.ts";

const has = (table: object, key: string): boolean => Object.hasOwn(table, key);
const issue = (path: string, message: string): Issue => ({ path, message });
const finite = (...values: ReadonlyArray<number>): boolean =>
  values.every(Number.isFinite);

function stopsMessage(
  stops: Extract<Paint, { stops: unknown }>["stops"],
): string | undefined {
  if (stops.length < 2) return "gradient paint needs at least two stops";
  if (
    stops.some(
      ([at, color]) =>
        !finite(at, ...color) ||
        at < 0 ||
        at > 1 ||
        color.some((c) => c < 0 || c > 1),
    )
  )
    return "gradient paint stops must be [offset, color] pairs in [0, 1]";
  return stops.some(([at], i) => i > 0 && at < stops[i - 1]![0])
    ? "gradient stops must be sorted by at"
    : undefined;
}

function paintMessage(paint: Paint): string | undefined {
  switch (paint.kind) {
    case "solid":
      if (!finite(...paint.color))
        return "solid paint color must be four finite numbers";
      return paint.color.some((c) => c < 0 || c > 1)
        ? "solid paint color channels must be within [0, 1]"
        : undefined;
    case "linear":
      return finite(...paint.from, ...paint.to)
        ? stopsMessage(paint.stops)
        : "linear paint needs finite from and to vectors";
    case "radial":
      if (!finite(...paint.center))
        return "radial paint needs a finite center vector";
      if (!finite(paint.radius) || paint.radius <= 0)
        return "radial gradient radius must be a positive finite number";
      return stopsMessage(paint.stops);
    case "conic":
      return finite(...paint.center, paint.angle)
        ? stopsMessage(paint.stops)
        : "conic paint needs finite center and angle";
  }
}

const pair =
  (name: string) =>
  (value: Vec): string | undefined =>
    finite(...value) ? undefined : `${name} must be two finite numbers`;

const scalar =
  (name: string) =>
  (value: number): string | undefined =>
    finite(value) ? undefined : `${name} must be a finite number`;

const valueMessage: {
  readonly [P in Property]: (value: PropertyMap[P]) => string | undefined;
} = {
  offset: pair("offset"),
  pivot: pair("pivot"),
  rotate: scalar("rotate"),
  scale: pair("scale"),
  opacity: (value) =>
    scalar("opacity")(value) ??
    (value < 0 || value > 1 ? "opacity must be within [0, 1]" : undefined),
  size: (value) =>
    pair("size")(value) ??
    (value.some((side) => side < 0)
      ? "size components must not be negative"
      : undefined),
  fill: paintMessage,
  radius: (value) =>
    scalar("radius")(value) ??
    (value < 0 ? "radius must not be negative" : undefined),
  strokeWidth: (value) =>
    scalar("strokeWidth")(value) ??
    (value < 0 ? "strokeWidth must not be negative" : undefined),
  strokeColor: (value: Color) => {
    if (!finite(...value)) return "strokeColor must be four finite numbers";
    if (value.some((c) => c < 0 || c > 1))
      return "strokeColor channels must be within [0, 1]";
    return undefined;
  },
  strokeTrim: (value: Vec) =>
    pair("strokeTrim")(value) ??
    (value[0] < 0 || value[0] > 1 || value[1] < 0 || value[1] > 1
      ? "strokeTrim must be within [0, 1]"
      : undefined),
  visible: () => undefined,
  content: () => undefined,
  segments: (value: ReadonlyArray<PathSeg>) => {
    for (const seg of value) {
      switch (seg.kind) {
        case "move":
        case "line":
          if (!finite(...seg.to))
            return `${seg.kind} segment needs a finite to vector`;
          break;
        case "cubic":
          if (!finite(...seg.c1, ...seg.c2, ...seg.to))
            return "cubic segment needs finite c1, c2 and to vectors";
          break;
        case "close":
          break;
      }
    }
    return undefined;
  },
};

function segmentIssues(
  path: string,
  segments: ReadonlyArray<PathSeg>,
): ReadonlyArray<Issue> {
  return segments.flatMap((seg, i) => {
    const at = `${path}.segments.${i}`;
    switch (seg.kind) {
      case "move":
      case "line":
        return finite(...seg.to)
          ? []
          : [issue(at, `${seg.kind} segment needs a finite to vector`)];
      case "cubic":
        return finite(...seg.c1, ...seg.c2, ...seg.to)
          ? []
          : [issue(at, "cubic segment needs finite c1, c2 and to vectors")];
      case "close":
        return [];
    }
  });
}

function strokeStyleIssues(
  path: string,
  stroke: StrokeStyle | undefined,
): ReadonlyArray<Issue> {
  if (stroke?.dash === undefined) return [];
  if (stroke.dash.some((d) => !finite(d) || d < 0)) {
    return [
      issue(
        `${path}.stroke.dash`,
        "stroke dash entries must be non-negative finite numbers",
      ),
    ];
  }
  return [];
}

function easeIssues(path: string, ease: Ease): ReadonlyArray<Issue> {
  if (ease.kind !== "cubic") return [];
  if (!finite(ease.x1, ease.y1, ease.x2, ease.y2))
    return [issue(path, "cubic ease needs four finite numbers")];
  return ease.x1 >= 0 && ease.x1 <= 1 && ease.x2 >= 0 && ease.x2 <= 1
    ? []
    : [issue(path, "cubic ease x1 and x2 must be within [0, 1]")];
}

const isDriver = (ir: SceneIR, id: string): boolean =>
  id === rootClock ||
  has(ir.clocks, id) ||
  own(ir.params, id)?.kind === "range";

const vecProperties = new Set<Property>([
  "offset",
  "pivot",
  "scale",
  "size",
  "strokeTrim",
]);

const scalarProperties = new Set<Property>([
  "rotate",
  "opacity",
  "radius",
  "strokeWidth",
]);

function bindingIssues<P extends Property>(
  ir: SceneIR,
  path: string,
  property: P,
  binding: Binding<PropertyMap[P]>,
): ReadonlyArray<Issue> {
  const anyBinding = binding as Binding<unknown>;
  switch (anyBinding.kind) {
    case "const": {
      const message = valueMessage[property](
        anyBinding.value as PropertyMap[P],
      );
      return message === undefined ? [] : [issue(path, message)];
    }
    case "keyframes": {
      const out = isDriver(ir, anyBinding.clock)
        ? []
        : [issue(path, `unknown clock or range ${anyBinding.clock}`)];
      if (anyBinding.keyframes.length === 0)
        return [...out, issue(path, "keyframes must not be empty")];
      return [
        ...out,
        ...anyBinding.keyframes.flatMap((kf, i) => {
          const at = `${path}.keyframes.${i}`;
          const before = anyBinding.keyframes[i - 1];
          const message = valueMessage[property](kf.value as PropertyMap[P]);
          let atIssues: ReadonlyArray<Issue> = [];
          if (!finite(kf.at))
            atIssues = [issue(at, "at must be a finite number")];
          else if (before !== undefined && kf.at < before.at)
            atIssues = [issue(at, "keyframes must be sorted by at")];
          else if (before !== undefined && kf.at === before.at)
            atIssues = [
              issue(at, "keyframes must have strictly increasing at times"),
            ];
          return [
            ...atIssues,
            ...(message === undefined ? [] : [issue(at, message)]),
            ...easeIssues(at, kf.ease),
          ];
        }),
      ];
    }
    case "match": {
      const param = own(ir.params, anyBinding.param);
      if (param === undefined)
        return [issue(path, `unknown param ${anyBinding.param}`)];
      if (param.kind !== "choice")
        return [issue(path, `match param ${anyBinding.param} is not a choice`)];
      return [
        ...Object.entries(anyBinding.cases).flatMap(([value, each]) => [
          ...(param.values.includes(value)
            ? []
            : [
                issue(
                  `${path}.cases.${value}`,
                  `${value} is not a value of ${anyBinding.param}`,
                ),
              ]),
          ...bindingIssues(
            ir,
            `${path}.cases.${value}`,
            property,
            each as Binding<PropertyMap[P]>,
          ),
        ]),
        ...(anyBinding.default === undefined
          ? []
          : bindingIssues(
              ir,
              `${path}.default`,
              property,
              anyBinding.default as Binding<PropertyMap[P]>,
            )),
      ];
    }
    case "vec": {
      if (!vecProperties.has(property))
        return [issue(path, `vec binding is not valid for ${property}`)];
      return [
        ...bindingIssues(ir, `${path}.x`, "rotate", anyBinding.x),
        ...bindingIssues(ir, `${path}.y`, "rotate", anyBinding.y),
      ];
    }
    case "add": {
      if (!vecProperties.has(property) && !scalarProperties.has(property))
        return [issue(path, `add binding is not valid for ${property}`)];
      if (anyBinding.terms.length === 0)
        return [issue(path, "add binding must have at least one term")];
      let termProperty: Property;
      if (
        property === "opacity" ||
        property === "radius" ||
        property === "strokeWidth"
      )
        termProperty = "rotate";
      else if (property === "size" || property === "strokeTrim")
        termProperty = "offset";
      else termProperty = property;
      return anyBinding.terms.flatMap((term, i) =>
        bindingIssues(
          ir,
          `${path}.terms.${i}`,
          termProperty,
          term as Binding<PropertyMap[typeof termProperty]>,
        ),
      );
    }
  }
}

function headerIssues(ir: SceneIR): ReadonlyArray<Issue> {
  return [
    ...(finite(...ir.size) && ir.size.every((side) => side > 0)
      ? []
      : [issue("size", "size must be two positive finite numbers")]),
    ...(finite(ir.duration) && ir.duration >= 0
      ? []
      : [issue("duration", "duration must be a finite number >= 0")]),
  ];
}

function idIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const tables = { layers: ir.layers, clocks: ir.clocks, params: ir.params };
  const out: Issue[] = [];
  const owner = new Map<string, string>();
  for (const [name, table] of Object.entries(tables)) {
    for (const id of Object.keys(table)) {
      if (id === rootClock)
        out.push(issue(`${name}.${id}`, `${rootClock} is a reserved id`));
      const first = owner.get(id);
      if (first === undefined) owner.set(id, name);
      else
        out.push(issue(`${name}.${id}`, `id is already declared in ${first}`));
    }
  }
  return out;
}

function treeIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const root = own(ir.layers, ir.root);
  if (root === undefined) return [issue("root", `unknown root ${ir.root}`)];
  if (root.kind !== "group")
    return [issue(`layers.${ir.root}`, "root must be a group")];
  const out: Issue[] = [];
  const parents = new Map<string, string>();
  const visit = (id: string, path: ReadonlyArray<string>): void => {
    const layer = own(ir.layers, id);
    if (layer?.kind !== "group") return;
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

function imageSrcIssues(path: string, src: string): ReadonlyArray<Issue> {
  const url = src
    .replace(/[\t\n\r]/g, "")
    .replace(/^[\x00-\x20]+/, "")
    .toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(url)?.[1];
  return scheme === undefined ||
    scheme === "http" ||
    scheme === "https" ||
    url.startsWith("data:image/")
    ? []
    : [
        issue(
          path,
          `image src scheme ${scheme}: is not http, https or data:image`,
        ),
      ];
}

function layerIssues(ir: SceneIR): ReadonlyArray<Issue> {
  return Object.entries(ir.layers).flatMap(
    ([id, layer]): ReadonlyArray<Issue> => {
      const path = `layers.${id}`;
      switch (layer.kind) {
        case "text":
          return [
            ...(finite(layer.fontSize) && layer.fontSize > 0
              ? []
              : [issue(path, "fontSize must be a positive finite number")]),
            ...(finite(layer.weight) && layer.weight > 0
              ? []
              : [issue(path, "weight must be a positive finite number")]),
            ...(finite(layer.baseline)
              ? []
              : [issue(path, "baseline must be a finite number")]),
            ...Object.entries(layer.metrics).flatMap(([text, { min, max }]) =>
              finite(...min, ...max) && min[0] <= max[0] && min[1] <= max[1]
                ? []
                : [
                    issue(
                      `${path}.metrics.${text}`,
                      "metric box must be finite with min not above max",
                    ),
                  ],
            ),
            ...new Set(stringsOf(ir.params, own(ir.bindings, id)?.content))
              .values()
              .filter((text) => !has(layer.metrics, text))
              .map((text) =>
                issue(
                  `${path}.metrics`,
                  `no metrics for content ${JSON.stringify(text)}`,
                ),
              ),
            ...(own(ir.bindings, id)?.size === undefined
              ? []
              : [
                  issue(
                    `bindings.${id}.size`,
                    "a text layer's size comes from its metrics",
                  ),
                ]),
          ];
        case "group":
          return layer.clip?.kind === "path"
            ? segmentIssues(`${path}.clip`, layer.clip.segments)
            : [];
        case "rect":
        case "ellipse":
          return strokeStyleIssues(path, layer.stroke);
        case "path":
          return strokeStyleIssues(path, layer.stroke);
        case "image":
          return imageSrcIssues(`${path}.src`, layer.src);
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
      out.push(issue(path, `unknown clock or range ${clock.parent}`));
    if (clock.kind === "span") {
      if (!finite(clock.start))
        out.push(issue(path, "start must be a finite number"));
      if (!finite(clock.duration) || clock.duration < 0)
        out.push(issue(path, "duration must be a finite number >= 0"));
    } else {
      if (!finite(clock.period) || clock.period <= 0)
        out.push(issue(path, "period must be a finite number > 0"));
      if (clock.phase !== undefined && !finite(clock.phase))
        out.push(issue(path, "phase must be a finite number"));
    }
    const seen = new Set<string>([id]);
    for (
      let at = own(ir.clocks, clock.parent);
      at !== undefined;
      at = own(ir.clocks, at.parent)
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
        if (!finite(param.min, param.max, param.initial))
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
      return [
        ...(param.values.length === 0
          ? [issue(path, "values must not be empty")]
          : []),
        ...(new Set(param.values).size === param.values.length
          ? []
          : [issue(path, "values must be unique")]),
        ...(param.values.includes(param.initial)
          ? []
          : [issue(path, `initial ${param.initial} is not one of the values`)]),
      ];
    },
  );
}

function segmentValuesOf(
  binding: Binding<ReadonlyArray<PathSeg>>,
): ReadonlyArray<ReadonlyArray<PathSeg>> {
  switch (binding.kind) {
    case "const":
      return [binding.value];
    case "keyframes":
      return binding.keyframes.map((kf) => kf.value);
    case "match":
      return [
        ...Object.values(binding.cases).flatMap(segmentValuesOf),
        ...(binding.default === undefined
          ? []
          : segmentValuesOf(binding.default)),
      ];
  }
}

function sameTopology(
  a: ReadonlyArray<PathSeg>,
  b: ReadonlyArray<PathSeg>,
): boolean {
  return a.length === b.length && a.every((seg, i) => seg.kind === b[i]!.kind);
}

function bindingTableIssues(ir: SceneIR): ReadonlyArray<Issue> {
  const own = <P extends Property>(
    id: string,
    table: Bindings,
    property: P,
  ) => {
    const binding: Binding<PropertyMap[P]> | undefined = table[property];
    if (binding === undefined) return [];
    const base = bindingIssues(
      ir,
      `bindings.${id}.${property}`,
      property,
      binding,
    );
    if (property !== "segments") return base;
    const all = segmentValuesOf(binding as Binding<ReadonlyArray<PathSeg>>);
    if (all.length <= 1) return base;
    const first = all[0]!;
    const mismatched = all.some((each) => !sameTopology(first, each));
    return mismatched
      ? [
          ...base,
          issue(
            `bindings.${id}.segments`,
            "path morphing requires matching segment topology (same length and segment kinds)",
          ),
        ]
      : base;
  };
  return Object.entries(ir.bindings).flatMap(([id, table]) =>
    has(ir.layers, id)
      ? properties.flatMap((property) => own(id, table, property))
      : [issue(`bindings.${id}`, "binding for unknown layer")],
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

export function traceIssues(
  ir: SceneIR,
  trace: Omit<Trace, "time"> & { readonly time?: number },
): ReadonlyArray<Issue> {
  const settle = (
    path: string,
    id: string,
    value: string | number,
  ): ReadonlyArray<Issue> => {
    const param = own(ir.params, id);
    if (param === undefined)
      return [
        issue(
          path,
          `unknown param ${id}; the params are ${Object.keys(ir.params).join(", ")}`,
        ),
      ];
    if (param.kind === "choice")
      return typeof value === "string" && param.values.includes(value)
        ? []
        : [
            issue(
              path,
              `${value} is not a value of ${id} (${param.values.join(" | ")})`,
            ),
          ];
    return typeof value === "number" && value >= param.min && value <= param.max
      ? []
      : [
          issue(
            path,
            `${value} is not a number within [${param.min}, ${param.max}] for ${id}`,
          ),
        ];
  };
  return [
    ...(trace.time === undefined || finite(trace.time)
      ? []
      : [issue("time", "time must be a finite number")]),
    ...Object.entries(trace.params).flatMap(([id, value]) =>
      settle(`params.${id}`, id, value),
    ),
  ];
}
