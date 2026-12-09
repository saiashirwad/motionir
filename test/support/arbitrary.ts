import type {
  Binding,
  Clock,
  Color,
  Ease,
  Event,
  Keyframe,
  Layer,
  Paint,
  Param,
  Property,
  PropertyMap,
  SceneIR,
} from "../../packages/motionir/src/ir.ts";
import { validateIR } from "../../packages/motionir/src/validate.ts";
import * as E from "../../packages/motionir/src/ast.ts";
import type { Base } from "../../packages/motionir/src/evaluate.ts";

const contents = (
  binding: Binding<string> | undefined,
): ReadonlyArray<string> =>
  binding === undefined
    ? [""]
    : binding.kind === "const"
      ? [binding.value]
      : binding.kind === "keyframes"
        ? binding.keyframes.map((key) => key.value)
        : [...Object.values(binding.cases), binding.default].flatMap(contents);

const textOf = (fontSize: number): Extract<Layer, { kind: "text" }> => ({
  kind: "text",
  font: "sans",
  fontSize,
  weight: 400,
  anchor: (["start", "middle", "end"] as const)[fontSize % 3]!,
  baseline: 0,
  metrics: {},
});

export interface Random {
  next(): number;
  between(lo: number, hi: number): number;
  int(lo: number, hi: number): number;
  pick<T>(values: ReadonlyArray<T>): T;
  chance(p: number): boolean;
}

export function random(seed: number): Random {
  let state = seed >>> 0 || 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (lo: number, hi: number) => lo + (hi - lo) * next();
  const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  return {
    next,
    between,
    int,
    pick: (values) => values[int(0, values.length - 1)]!,
    chance: (p) => next() < p,
  };
}

export interface Arbitrary {
  readonly ir: SceneIR;
  readonly bases: ReadonlyArray<Base>;
}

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

export function cubicOf(r: Random): Ease {
  return {
    kind: "cubic",
    x1: r.between(0, 1),
    y1: r.between(-0.6, 1.6),
    x2: r.between(0, 1),
    y2: r.between(-0.6, 1.6),
  };
}

const easeOf = (r: Random): Ease => {
  const roll = r.next();
  return roll < 0.35
    ? { kind: "linear" }
    : roll < 0.5
      ? { kind: "step" }
      : cubicOf(r);
};

const round = (n: number) => Math.round(n * 1000) / 1000;

const colorOf = (r: Random): Color => [
  round(r.next()),
  round(r.next()),
  round(r.next()),
  round(r.next()),
];

function paintOf(r: Random): Paint {
  if (r.chance(0.75)) return { kind: "solid", color: colorOf(r) };
  const stops = [
    [0, colorOf(r)],
    [1, colorOf(r)],
  ] as const;
  return r.chance(0.5)
    ? { kind: "linear", from: [0, 0], to: [1, 1], stops }
    : { kind: "radial", center: [0.5, 0.5], radius: 0.7, stops };
}

function valueOf<P extends Property>(r: Random, property: P): PropertyMap[P] {
  const out = ((): unknown => {
    switch (property) {
      case "offset":
        return [round(r.between(-150, 150)), round(r.between(-150, 150))];
      case "rotate":
        return round(r.between(-360, 720));
      case "scale":
        return [round(r.between(-1.5, 2.5)), round(r.between(0.2, 2.5))];
      case "opacity":
        return r.chance(0.2) ? r.pick([0, 1]) : round(r.between(0, 1));
      case "size":
        return [round(r.between(1, 80)), round(r.between(1, 80))];
      case "fill":
        return paintOf(r);
      case "strokeColor":
        return colorOf(r);
      case "radius":
      case "strokeWidth":
        return round(r.between(0, 12));
      case "visible":
        return r.chance(0.7);
      case "content":
        return "abcdefghij".slice(0, r.int(0, 9));
    }
  })();
  return out as PropertyMap[P];
}

interface Tables {
  readonly drivers: ReadonlyArray<string>;
  readonly choices: ReadonlyArray<string>;
  readonly params: Readonly<Record<string, Param>>;
}

function driverSpan(tables: Tables, driver: string): readonly [number, number] {
  const param = tables.params[driver];
  if (param?.kind === "range") return [param.min, param.max];
  return [0, 4];
}

function bindingOf<P extends Property>(
  r: Random,
  tables: Tables,
  property: P,
  depth: number,
): Binding<PropertyMap[P]> {
  const roll = r.next();
  if (roll < 0.25 || (depth > 2 && roll < 0.6))
    return { kind: "const", value: valueOf(r, property) };
  if (roll < 0.7 || tables.choices.length === 0 || depth > 2) {
    const clock = r.pick(tables.drivers);
    const [lo, hi] = driverSpan(tables, clock);
    const count = r.int(1, 4);
    const ats = Array.from({ length: count }, () =>
      round(r.between(lo - 0.5, hi + 0.5)),
    ).sort((a, b) => a - b);
    if (count > 2) r.chance(0.2);
    for (let i = 1; i < ats.length; i++) {
      if (ats[i]! <= ats[i - 1]!) ats[i] = round(ats[i - 1]! + 0.001);
    }
    const keyframes: ReadonlyArray<Keyframe<PropertyMap[P]>> = ats.map(
      (at) => ({ at, value: valueOf(r, property), ease: easeOf(r) }),
    );
    return { kind: "keyframes", clock, keyframes };
  }
  const param = r.pick(tables.choices);
  const choice = tables.params[param];
  const values = choice?.kind === "choice" ? choice.values : [];
  const cases: Record<string, Binding<PropertyMap[P]>> = {};
  for (const value of values)
    if (r.chance(0.75))
      cases[value] = bindingOf(r, tables, property, depth + 1);
  return r.chance(0.5)
    ? {
        kind: "match",
        param,
        cases,
        default: bindingOf(r, tables, property, depth + 1),
      }
    : { kind: "match", param, cases };
}

export function arbitrary(seed: number): Arbitrary {
  const r = random(seed);
  const params: Record<string, Param> = {};
  const choiceCount = r.int(1, 3);
  for (let i = 0; i < choiceCount; i++) {
    const values = ["a", "b", "c"].slice(0, r.int(2, 3)).map((v) => `${v}${i}`);
    params[`c${i}`] = {
      kind: "choice",
      values,
      initial: r.pick(values),
      transition: r.chance(0.25) ? 0 : round(r.between(0.2, 1.5)),
      ease: easeOf(r),
    };
  }
  const rangeCount = r.int(0, 2);
  for (let i = 0; i < rangeCount; i++) {
    const min = round(r.between(-1, 2));
    const max = round(min + r.between(0.5, 6));
    params[`r${i}`] = {
      kind: "range",
      min,
      max,
      initial: round(r.between(min, max)),
    };
  }
  const choices = Object.keys(params).filter(
    (id) => params[id]!.kind === "choice",
  );
  const ranges = Object.keys(params).filter(
    (id) => params[id]!.kind === "range",
  );
  const clocks: Record<string, Clock> = {};
  const clockCount = r.int(0, 4);
  for (let i = 0; i < clockCount; i++) {
    const parent = r.pick(["time", "time", ...Object.keys(clocks), ...ranges]);
    const roll = r.next();
    if (roll < 0.5) {
      clocks[`k${i}`] = {
        kind: "span",
        parent,
        start: round(r.between(-1, 3)),
        duration: r.chance(0.1) ? 0 : round(r.between(0.3, 3)),
      };
    } else if (roll < 0.78 || choices.length === 0) {
      clocks[`k${i}`] = {
        kind: "loop",
        parent,
        period: round(r.between(0.3, 2)),
      };
    } else {
      const param = r.pick(choices);
      const choice = params[param]!;
      const values = choice.kind === "choice" ? choice.values : [];
      const base = choice.kind === "choice" ? choice.transition : 0;
      clocks[`k${i}`] = {
        kind: "since",
        param,
        edge: r.chance(0.5) ? "enter" : "exit",
        value: r.pick(values),
        duration: round(r.between(0.2, Math.max(1.5, base + 0.8))),
      };
    }
  }
  const tables: Tables = {
    drivers: ["time", "time", ...Object.keys(clocks), ...ranges],
    choices,
    params,
  };
  const layers: Record<string, Layer> = {};
  let count = 0;
  const grow = (depth: number): string => {
    const id = `n${count++}`;
    if (depth < 3 && r.chance(depth === 0 ? 1 : 0.35)) {
      const children = Array.from({ length: r.int(1, 3) }, () =>
        grow(depth + 1),
      );
      layers[id] =
        depth > 0 && r.chance(0.3)
          ? {
              kind: "clip",
              shape: r.chance(0.6) ? { kind: "rect" } : { kind: "ellipse" },
              children,
            }
          : { kind: "group", children };
      return id;
    }
    const roll = r.next();
    layers[id] =
      roll < 0.4
        ? { kind: "rect" }
        : roll < 0.6
          ? { kind: "ellipse" }
          : roll < 0.85
            ? textOf(r.int(8, 24))
            : {
                kind: "path",
                segments: [
                  { kind: "move", to: [0, 0] },
                  {
                    kind: "cubic",
                    c1: [round(r.between(-20, 20)), round(r.between(-20, 20))],
                    c2: [5, -10],
                    to: [10, 5],
                  },
                  ...(r.chance(0.5) ? [{ kind: "close" as const }] : []),
                ],
              };
    return id;
  };
  const root = grow(0);
  const bindings: Record<string, Record<string, Binding<unknown>>> = {};
  for (const [id, layer] of Object.entries(layers)) {
    const own: Record<string, Binding<unknown>> = {};
    for (const property of properties) {
      if (
        layer.kind === "group" &&
        !["offset", "rotate", "scale", "opacity", "visible"].includes(property)
      )
        continue;
      if (
        layer.kind === "clip" &&
        ![
          "offset",
          "rotate",
          "scale",
          "opacity",
          "visible",
          "size",
          "radius",
        ].includes(property)
      )
        continue;
      if (property === "content" && layer.kind !== "text") continue;
      if (property === "size" && layer.kind === "text") continue;
      if (layer.kind === "clip" && property === "size") {
        own[property] = {
          kind: "const",
          value: [round(r.between(60, 160)), round(r.between(60, 160))],
        };
        continue;
      }
      if (
        r.chance(layer.kind === "text" && property === "content" ? 0.9 : 0.55)
      ) {
        own[property] = bindingOf(r, tables, property, 0) as Binding<unknown>;
      }
    }
    bindings[id] = own;
    if (layer.kind === "text") {
      const { fontSize, anchor } = layer;
      const lead = { start: 0, middle: 0.5, end: 1 }[anchor];
      layers[id] = {
        ...layer,
        metrics: Object.fromEntries(
          contents(own.content as Binding<string> | undefined).map((text) => {
            const width = text.length * fontSize * 0.56;
            return [
              text,
              {
                min: [-lead * width, -fontSize],
                max: [(1 - lead) * width, fontSize * 0.25],
              },
            ];
          }),
        ),
      };
    }
  }
  const ir: SceneIR = {
    size: [400, 300],
    duration: round(r.between(1, 5)),
    root,
    layers,
    bindings: bindings as SceneIR["bindings"],
    clocks,
    params,
  };
  const issues = validateIR(ir);
  if (issues.length > 0)
    throw new Error(
      `arbitrary scene ${seed} is invalid: ${JSON.stringify(issues)}`,
    );
  const bases = Array.from({ length: 4 }, (_, i): Base => {
    const settled: Record<string, string | number> = {};
    for (const [id, param] of Object.entries(params)) {
      if (i === 0 || r.chance(0.5)) continue;
      settled[id] =
        param.kind === "choice"
          ? r.pick(param.values)
          : round(r.between(param.min, param.max));
    }
    const events: Event[] = [];
    const eventCount = i === 0 ? 0 : r.int(1, 5);
    for (let j = 0; j < eventCount; j++) {
      const id = r.pick(Object.keys(params));
      const param = params[id]!;
      const at = r.chance(0.15) ? 0 : round(r.between(0, 3));
      if (param.kind === "choice") {
        events.push({
          kind: "choose",
          at,
          param: id,
          value: r.pick(param.values),
        });
        if (r.chance(0.5)) {
          const span = Math.max(param.transition, 0.8);
          events.push({
            kind: "choose",
            at: round(at + r.between(0, span)),
            param: id,
            value: r.pick(param.values),
          });
        }
        if (r.chance(0.1))
          events.push({
            kind: "choose",
            at,
            param: id,
            value: r.pick(param.values),
          });
      } else
        events.push({
          kind: "set",
          at,
          param: id,
          value: round(r.between(param.min, param.max)),
        });
    }
    return {
      params: settled,
      events: r.chance(0.5) ? events : events.toReversed(),
    };
  });
  return { ir, bases };
}

export function nodeExpr(
  r: Random,
  ir: SceneIR,
  slack: number,
  delays = true,
): E.Bool {
  const ids = Object.keys(ir.layers);
  const texts = ids.filter((id) => ir.layers[id]!.kind === "text");
  const clocks = Object.keys(ir.clocks);
  const choices = Object.keys(ir.params).filter(
    (id) => ir.params[id]!.kind === "choice",
  );
  const layer = () => r.pick(ids);
  const channels: ReadonlyArray<E.Channel> = [
    "rotate",
    "opacity",
    "offset.x",
    "offset.y",
    "scale.x",
    "size.w",
    "fill.a",
    "radius",
  ];
  const numeric = (depth: number): E.Num => {
    const roll = r.next();
    if (depth > 2 || roll < 0.15)
      return r.chance(0.5)
        ? E.lit(Math.round(r.between(-200, 400)))
        : E.prop(layer(), r.pick(channels));
    if (roll < 0.4)
      return r.pick([
        E.left,
        E.right,
        E.top,
        E.bottom,
        E.centerX,
        E.centerY,
        E.width,
        E.height,
      ])(layer());
    if (roll < 0.5) return E.gap(layer(), layer());
    if (roll < 0.55) return E.opacity(layer());
    if (roll < 0.6) return E.scaleX(layer());
    if (roll < 0.63) return E.now;
    if (roll < 0.66 && texts.length > 0) return E.chars(r.pick(texts));
    if (roll < 0.7 && clocks.length > 0) return E.clock(r.pick(clocks));
    if (roll < 0.78 && delays)
      return E.delay(r.pick([1 / 60, 0.1, 0.5]), numeric(depth + 1));
    if (roll < 0.82)
      return E.pick(logical(depth + 1), numeric(depth + 1), numeric(depth + 1));
    if (roll < 0.86) return r.pick([E.abs, E.sq, E.neg])(numeric(depth + 1));
    return r.pick([E.add, E.sub, E.min, E.max])(
      numeric(depth + 1),
      numeric(depth + 1),
    );
  };
  const logical = (depth: number): E.Bool => {
    const roll = r.next();
    if (depth > 1 || roll < 0.45) {
      const atom = r.next();
      if (atom < 0.6)
        return E.ge(numeric(depth + 1), numeric(depth + 1), slack);
      if (atom < 0.75) return E.shown(layer());
      if (atom < 0.82) return E.has(layer());
      if (atom < 0.9 && choices.length > 0) {
        const id = r.pick(choices);
        if (r.chance(0.25)) return E.settled(id);
        const param = ir.params[id]!;
        return E.is(
          id,
          ...(param.kind === "choice" ? [r.pick(param.values)] : []),
        );
      }
      if (texts.length > 0)
        return E.contrast(r.pick(texts), { min: r.pick([1.2, 2, 4.5]), slack });
      return E.shown(layer());
    }
    if (roll < 0.65) return E.and(logical(depth + 1), logical(depth + 1));
    if (roll < 0.85) return E.or(logical(depth + 1), logical(depth + 1));
    return E.not(logical(depth + 1));
  };
  return logical(0);
}
