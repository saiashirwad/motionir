import {
  abs,
  add,
  and,
  apart,
  bool,
  bottom,
  centerX,
  centerY,
  contrast,
  delay,
  ge,
  has,
  implies,
  isBool,
  le,
  left,
  lit,
  mul,
  not,
  or,
  overlaps,
  pick,
  prop,
  right,
  scaleY,
  show,
  shown,
  sq,
  sub,
  top,
  type Bool,
  type Channel,
  type Num,
  type Predicate,
  type RuleKind,
} from "./ast.ts";
import {
  own,
  paintColors,
  paintMaxAlpha,
  rgbLuminance,
  rgbOver,
  type Rgb,
} from "./evaluate.ts";
import type { Continuous, SceneIR, Vec } from "./ir.ts";
import { numAt } from "./solve.ts";
import { covers, pathBounds } from "./space.ts";
import { layersOf, leavesOf, lineage } from "./tree.ts";
import type { Box, FrameBase } from "./types.ts";

export interface Explanation {
  readonly message: string;
  readonly layers?: ReadonlyArray<string>;
  readonly data?: unknown;
}

export interface Obligation {
  readonly name: string;
  readonly holds: Bool;
  readonly layers: ReadonlyArray<string>;
  explain(frame: FrameBase, atOffset: (dt: number) => FrameBase): Explanation;
}

const tolerance = 1e-6;

const round = (n: number): number => Math.round(n * 1000) / 1000;

const boxData = (box: Box | undefined) =>
  box === undefined
    ? undefined
    : { min: box.min.map(round), max: box.max.map(round) };

function mentioned(holds: Bool): ReadonlyArray<string> {
  const found = new Set<string>();
  const numeric = (n: Num): void => {
    switch (n.kind) {
      case "prop":
      case "edge":
      case "world":
      case "chars":
        found.add(n.layer);
        return;
      case "add":
      case "sub":
      case "mul":
      case "min":
      case "max":
        numeric(n.a);
        return numeric(n.b);
      case "neg":
      case "abs":
      case "sq":
        return numeric(n.a);
      case "pick":
        logical(n.if);
        numeric(n.then);
        return numeric(n.else);
      case "delay":
        return numeric(n.of);
      default:
        return;
    }
  };
  const logical = (b: Bool): void => {
    switch (b.kind) {
      case "ge":
        numeric(b.a);
        return numeric(b.b);
      case "shown":
      case "has":
      case "content":
        found.add(b.layer);
        return;
      case "contrast":
        found.add(b.text);
        if (b.background !== undefined) found.add(b.background);
        return;
      case "and":
      case "or":
        return b.of.forEach(logical);
      case "not":
        return logical(b.of);
      default:
        return;
    }
  };
  logical(holds);
  return [...found];
}

export function kindOf(pred: Predicate): RuleKind | "predicate" {
  switch (pred.kind) {
    case "apart":
    case "inside":
    case "fits":
    case "onStage":
    case "within":
    case "legible":
    case "readableSize":
    case "speedLimit":
      return pred.kind;
    default:
      return "predicate";
  }
}

export function layersIn(pred: Predicate): ReadonlyArray<string> {
  if (isBool(pred)) return mentioned(pred);
  switch (pred.kind) {
    case "apart":
      return pred.layers;
    case "inside":
      return [pred.layer, pred.container];
    case "fits":
      return [pred.layer, pred.box];
    case "onStage":
    case "within":
    case "speedLimit":
      return [pred.layer];
    case "legible":
      return pred.layers ?? [];
    case "readableSize":
      return [];
    case "ruleAnd":
    case "ruleOr":
      return [...new Set(pred.of.flatMap(layersIn))];
    case "ruleNot":
      return layersIn(pred.of);
    case "ruleImplies":
      return [...new Set([...layersIn(pred.when), ...layersIn(pred.then)])];
  }
}

const textsOf = (ir: SceneIR): ReadonlyArray<string> =>
  leavesOf(ir).filter((id) => own(ir.layers, id)?.kind === "text");

const channelOf = (
  property: Continuous,
  index: number,
  width: number,
): Channel => {
  if (width === 1) return property as Channel;
  const parts =
    property === "fill" || property === "strokeColor"
      ? ["r", "g", "b", "a"]
      : property === "size"
        ? ["w", "h"]
        : ["x", "y"];
  return `${property}.${parts[index]}` as Channel;
};

const contained = (
  layer: string,
  around: {
    readonly left: Num;
    readonly top: Num;
    readonly right: Num;
    readonly bottom: Num;
  },
): Bool =>
  and(
    ge(left(layer), sub(around.left, tolerance), tolerance / 2),
    ge(top(layer), sub(around.top, tolerance), tolerance / 2),
    le(right(layer), add(around.right, tolerance), tolerance / 2),
    le(bottom(layer), add(around.bottom, tolerance), tolerance / 2),
  );

const consequent = (holds: Bool): Bool =>
  holds.kind === "or" && holds.of.length === 2 && holds.of[0]!.kind === "not"
    ? consequent(holds.of[1]!)
    : holds;

function falsehood(name: string, holds: Bool, f: FrameBase): string {
  const decisive = consequent(holds);
  const compared = decisive.kind === "not" ? decisive.of : decisive;
  if (compared.kind !== "ge") return `${name} is false`;
  const [a, b] = [numAt(f, compared.a), numAt(f, compared.b)].map(round);
  return `${name} is false: ${a} ${compared === decisive ? "<" : ">="} ${b}`;
}

const combine = (items: ReadonlyArray<Bool>): Bool =>
  items.length === 0
    ? bool(true)
    : items.length === 1
      ? items[0]!
      : and(...items);

export function toBool(ir: SceneIR, pred: Predicate): Bool {
  if (isBool(pred)) return pred;
  switch (pred.kind) {
    case "ruleAnd":
      return combine(pred.of.map((each) => toBool(ir, each)));
    case "ruleOr":
      return or(...pred.of.map((each) => toBool(ir, each)));
    case "ruleNot":
      return not(toBool(ir, pred.of));
    case "ruleImplies":
      return implies(toBool(ir, pred.when), toBool(ir, pred.then));
    default:
      return combine(lower(ir, pred).map((obligation) => obligation.holds));
  }
}

export function lower(ir: SceneIR, pred: Predicate): ReadonlyArray<Obligation> {
  if (isBool(pred)) {
    const name = show(pred);
    const layers = mentioned(pred);
    return [
      {
        name,
        holds: pred,
        layers,
        explain: (f) => ({ message: falsehood(name, pred, f), layers }),
      },
    ];
  }
  switch (pred.kind) {
    case "apart":
      return pred.layers.flatMap((a, i) =>
        pred.layers.slice(i + 1).map((b) => ({
          name: show(apart(a, b)),
          holds: not(overlaps(a, b)),
          layers: [a, b],
          explain: (f: FrameBase) => ({
            message: `${a} overlaps ${b}`,
            layers: [a, b],
            data: { [a]: boxData(f.bounds(a)), [b]: boxData(f.bounds(b)) },
          }),
        })),
      );
    case "inside": {
      const { layer, container } = pred;
      const around = {
        left: left(container),
        top: top(container),
        right: right(container),
        bottom: bottom(container),
      };
      return [
        {
          name: show(pred),
          holds: implies(
            and(shown(layer), has(layer), has(container)),
            contained(layer, around),
          ),
          layers: [layer, container],
          explain: (f) => ({
            message: `${layer} sticks out of ${container}`,
            layers: [layer, container],
            data: {
              [layer]: boxData(f.bounds(layer)),
              [container]: boxData(f.bounds(container)),
            },
          }),
        },
      ];
    }
    case "fits": {
      const { layer, box, padding } = pred;
      const layerNode = own(ir.layers, layer);
      if (layerNode === undefined) throw new Error(`unknown layer ${layer}`);
      const boxNode = own(ir.layers, box);
      if (boxNode === undefined) throw new Error(`unknown layer ${box}`);
      const hasSize = (node: typeof layerNode) =>
        node.kind !== "group" &&
        node.kind !== "path" &&
        !(node.kind === "clip" && node.shape.kind === "path");
      if (!hasSize(boxNode))
        throw new Error(`fits(${layer}, ${box}): ${box} has no size`);
      if (!hasSize(layerNode) && layerNode.kind !== "path")
        throw new Error(`fits(${layer}, ${box}): ${layer} has no size`);
      const layerLineage = lineage(ir, layer);
      const boxLineage = lineage(ir, box);
      const boxAncestors = new Set(boxLineage);
      const topId = layerLineage.find((id) => boxAncestors.has(id));
      const below = (chain: ReadonlyArray<string>) =>
        topId === undefined ? chain : chain.slice(0, chain.indexOf(topId));
      const layerChain = below(layerLineage);
      const boxChain = below(boxLineage);
      for (const id of [...layerChain, ...boxChain]) {
        const binding = own(ir.bindings, id)?.rotate;
        if (
          binding !== undefined &&
          !(binding.kind === "const" && binding.value === 0)
        )
          throw new Error(
            `fits(${layer}, ${box}): cannot compare across rotated layer ${id}`,
          );
      }
      if (
        layerNode.kind === "path" &&
        pathBounds(layerNode.segments) === undefined
      ) {
        return [
          {
            name: show(pred),
            holds: bool(true),
            layers: [layer, box],
            explain: () => ({
              message: `${layer} has no geometry`,
              layers: [layer, box],
            }),
          },
        ];
      }
      const scaleOf = (id: string, axis: 0 | 1): Num | undefined => {
        const binding = own(ir.bindings, id)?.scale;
        if (binding === undefined) return undefined;
        if (binding.kind === "const") {
          const value = Math.abs(binding.value[axis]!);
          return value === 1 ? undefined : lit(value);
        }
        return abs(prop(id, axis === 0 ? "scale.x" : "scale.y"));
      };
      const factor = (
        chain: ReadonlyArray<string>,
        axis: 0 | 1,
      ): Num | undefined =>
        chain
          .map((id) => scaleOf(id, axis))
          .filter((n): n is Num => n !== undefined)
          .reduce<Num | undefined>(
            (acc, n) => (acc === undefined ? n : mul(acc, n)),
            undefined,
          );
      const scaled = (value: Num, by: Num | undefined): Num =>
        by === undefined ? value : mul(value, by);
      const sizeNum = (id: string, axis: 0 | 1): Num => {
        const node = own(ir.layers, id)!;
        if (node.kind === "path") {
          const bounds = pathBounds(node.segments)!;
          return lit(bounds.max[axis] - bounds.min[axis]);
        }
        return prop(id, axis === 0 ? "size.w" : "size.h");
      };
      const axis = (i: 0 | 1) => {
        const fLayer = factor(layerChain, i);
        const fBox = factor(boxChain, i);
        const layerSize = scaled(sizeNum(layer, i), fLayer);
        const pad = padding[i];
        const need =
          pad === 0 ? layerSize : add(layerSize, scaled(lit(2 * pad), fBox));
        const room = scaled(sizeNum(box, i), fBox);
        return { fBox, layerSize, holds: le(need, room) };
      };
      const a0 = axis(0);
      const a1 = axis(1);
      return [
        {
          name: show(pred),
          holds: implies(shown(layer), and(a0.holds, a1.holds)),
          layers: [layer, box],
          explain: (f) => {
            const measure = (a: ReturnType<typeof axis>, i: 0 | 1) => {
              const fBox = a.fBox === undefined ? 1 : numAt(f, a.fBox);
              const raw = numAt(f, a.layerSize);
              const pad = padding[i];
              const size = fBox === 0 ? raw : raw / fBox;
              const room = fBox === 0 ? 0 : numAt(f, sizeNum(box, i));
              const need = size + 2 * pad;
              return { i, size, pad, need, room, overflow: need - room };
            };
            const m0 = measure(a0, 0);
            const m1 = measure(a1, 1);
            const worst = m1.overflow > m0.overflow ? m1 : m0;
            const dim = worst.i === 0 ? "wide" : "tall";
            const withPad =
              worst.pad > 0
                ? ` and needs ${round(worst.need)}px with ${round(worst.pad)}px padding`
                : "";
            return {
              message: `${layer} is ${round(worst.size)}px ${dim}${withPad}; ${box} is ${round(worst.room)}px ${dim}`,
              layers: [layer, box],
              data: {
                axis: worst.i === 0 ? "width" : "height",
                size: round(worst.size),
                padding: round(worst.pad),
                room: round(worst.room),
              },
            };
          },
        },
      ];
    }
    case "onStage": {
      const { layer } = pred;
      const [w, h] = ir.size;
      return [
        {
          name: show(pred),
          holds: implies(
            and(shown(layer), has(layer)),
            contained(layer, {
              left: lit(0),
              top: lit(0),
              right: lit(w),
              bottom: lit(h),
            }),
          ),
          layers: [layer],
          explain: (f) => ({
            message: `${layer} is cut off by the stage edge`,
            layers: [layer],
            data: {
              bounds: boxData(f.bounds(layer)),
              stage: boxData({ min: [0, 0], max: ir.size }),
            },
          }),
        },
      ];
    }
    case "within": {
      const { layer, property } = pred;
      const width = Math.max(pred.min.length, pred.max.length);
      const scalar = width === 1;
      const bounds = Array.from({ length: width }, (_, i): Bool => {
        const x = prop(layer, channelOf(property, i, width));
        const low = pred.min[i];
        const high = pred.max[i];
        return and(
          ...(low === undefined ? [] : [ge(x, low - tolerance)]),
          ...(high === undefined ? [] : [le(x, high + tolerance)]),
        );
      });
      const bound = scalar
        ? `[${pred.min[0]}, ${pred.max[0]}]`
        : `[${JSON.stringify(pred.min)}, ${JSON.stringify(pred.max)}]`;
      return [
        {
          name: show(pred),
          holds: implies(shown(layer), and(...bounds)),
          layers: [layer],
          explain: (f) => {
            const value = f.value(layer, property) as
              | number
              | ReadonlyArray<number>;
            const text =
              typeof value === "number"
                ? `${round(value)}`
                : `[${value.map(round).join(", ")}]`;
            const [low, high] = scalar
              ? [pred.min[0], pred.max[0]]
              : [pred.min, pred.max];
            return {
              message: `${layer}.${property} is ${text}, outside ${bound}`,
              layers: [layer],
              data: { property, value, min: low, max: high },
            };
          },
        },
      ];
    }
    case "legible":
      return (pred.layers ?? textsOf(ir)).map((text) => ({
        name: `${show(pred)} on ${text}`,
        holds: implies(
          shown(text),
          contrast(
            text,
            pred.background === undefined
              ? { min: pred.minContrast }
              : { background: pred.background, min: pred.minContrast },
          ),
        ),
        layers: [
          text,
          ...(pred.background === undefined ? [] : [pred.background]),
        ],
        explain: (f) => legibility(f, text, pred.background, pred.minContrast),
      }));
    case "readableSize":
      return textsOf(ir).map((text) => {
        const layer = own(ir.layers, text);
        const fontSize = layer?.kind === "text" ? layer.fontSize : 0;
        return {
          name: `${show(pred)} on ${text}`,
          holds: implies(
            shown(text),
            ge(mul(fontSize, scaleY(text)), pred.min - tolerance),
          ),
          layers: [text],
          explain: (f) => {
            const world = f.layer(text).world;
            const size = fontSize * Math.hypot(world[2], world[3]);
            return {
              message: `${text} renders at ${round(size)}px, needs at least ${pred.min}px`,
              layers: [text],
              data: { text, size, min: pred.min },
            };
          },
        };
      });
    case "speedLimit": {
      const { layer, over: span } = pred;
      const [x, y] = [centerX(layer), centerY(layer)];
      const [dx, dy] = [sub(x, delay(span, x)), sub(y, delay(span, y))];
      const before = ge(delay(span, pick(has(layer), 1, 0)), 0.5);
      const reach = pred.max * span;
      return [
        {
          name: show(pred),
          holds: implies(
            and(shown(layer), has(layer), before),
            le(add(sq(dx), sq(dy)), sq(reach)),
          ),
          layers: [layer],
          explain: (f, atOffset) => {
            const centre = (box: Box | undefined): Vec =>
              box === undefined
                ? [NaN, NaN]
                : [
                    (box.min[0] + box.max[0]) / 2,
                    (box.min[1] + box.max[1]) / 2,
                  ];
            const [a, b] = [
              centre(atOffset(-span).bounds(layer)),
              centre(f.bounds(layer)),
            ];
            const speed = Math.hypot(b[0] - a[0], b[1] - a[1]) / span;
            return {
              message: `${layer} moves ${Math.round(speed)} px/s, limit is ${pred.max}`,
              layers: [layer],
              data: { speed, max: pred.max, over: span },
            };
          },
        },
      ];
    }
    case "ruleAnd":
      return pred.of.flatMap((each) => lower(ir, each));
    case "ruleImplies": {
      const when = toBool(ir, pred.when);
      const condLayers = mentioned(when);
      return lower(ir, pred.then).map((obligation) => ({
        name: `${show(pred.when)} implies ${obligation.name}`,
        holds: implies(when, obligation.holds),
        layers: [...new Set([...condLayers, ...obligation.layers])],
        explain: obligation.explain,
      }));
    }
    case "ruleOr":
    case "ruleNot": {
      const name = show(pred);
      const holds = toBool(ir, pred);
      const layers = mentioned(holds);
      return [
        {
          name,
          holds,
          layers,
          explain: (f) => ({ message: falsehood(name, holds, f), layers }),
        },
      ];
    }
  }
}

const ratio = (a: Rgb, b: Rgb): number => {
  const [x, y] = [rgbLuminance(a), rgbLuminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

function legibility(
  f: FrameBase,
  text: string,
  background: string | undefined,
  min: number,
): Explanation {
  const ir = f.scene;
  const box = f.bounds(text);
  const center: Vec =
    box === undefined
      ? [NaN, NaN]
      : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2];
  const layers = layersOf(ir, text, background).filter((id) => {
    if (
      !f.visible(id) ||
      paintMaxAlpha(f.value(id, "fill")) * f.opacity(id) <= 0
    )
      return false;
    const around = f.bounds(id);
    return (
      background !== undefined ||
      (around !== undefined && covers(around, center))
    );
  });
  const textLine = lineage(ir, text);
  const chains = new Map(layers.map((id) => [id, lineage(ir, id)]));
  const common =
    layers.length === 0
      ? undefined
      : textLine.find((candidate) =>
          layers.every((id) => chains.get(id)!.includes(candidate)),
        );
  const relative = (id: string, chain: ReadonlyArray<string>): number => {
    if (common === undefined) return f.opacity(id);
    let product = 1;
    for (let i = 0; i < chain.indexOf(common); i++)
      product *= f.value(chain[i]!, "opacity");
    return product;
  };
  let backdrops: ReadonlyArray<Rgb> = [[1, 1, 1]];
  for (const layer of layers) {
    const rel = relative(layer, chains.get(layer)!);
    const colors = paintColors(f.value(layer, "fill"));
    backdrops = backdrops.flatMap((below) =>
      colors.map((color) => rgbOver(color, color[3] * rel, below)),
    );
  }
  const textRel = relative(text, textLine);
  const textColors = paintColors(f.value(text, "fill"));
  let worst = {
    contrast: Infinity,
    foreground: [0, 0, 0] as Rgb,
    backdrop: [1, 1, 1] as Rgb,
  };
  for (const backdrop of backdrops) {
    for (const fill of textColors) {
      const foreground = rgbOver(fill, fill[3] * textRel, backdrop);
      const c = ratio(foreground, backdrop);
      if (c < worst.contrast) worst = { contrast: c, foreground, backdrop };
    }
  }
  return {
    message: `${text} has contrast ${worst.contrast.toFixed(2)} against its background, needs ${min}`,
    layers: [text, ...layers],
    data: {
      text,
      background: layers,
      contrast: worst.contrast,
      foreground: worst.foreground,
      backdrop: worst.backdrop,
    },
  };
}
