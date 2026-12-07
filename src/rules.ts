import { own } from "./evaluate.ts";
import {
  add,
  and,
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
import type { Color, Continuous, SceneIR, Vec } from "./ir.ts";
import { covers } from "./space.ts";
import { layersOf, leavesOf, lineage } from "./tree.ts";
import type { Box, FrameBase } from "./types.ts";

export interface Explanation {
  readonly message: string;
  readonly nodes?: ReadonlyArray<string>;
  readonly data?: unknown;
}

export interface Obligation {
  readonly holds: Bool;
  readonly nodes: ReadonlyArray<string>;
  explain(frame: FrameBase, atOffset: (dt: number) => FrameBase): Explanation;
}

const tolerance = 1e-6;

const round = (n: number): number => Math.round(n * 1000) / 1000;

const boxData = (box: Box | undefined) => (box === undefined ? undefined : { min: box.min.map(round), max: box.max.map(round) });

function mentioned(holds: Bool): ReadonlyArray<string> {
  const found = new Set<string>();
  const numeric = (n: Num): void => {
    switch (n.kind) {
      case "prop":
      case "edge":
      case "world":
      case "chars":
        found.add(n.node);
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
        found.add(b.node);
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

export function nodesOf(pred: Predicate): ReadonlyArray<string> {
  if (isBool(pred)) return mentioned(pred);
  switch (pred.kind) {
    case "apart":
      return pred.nodes;
    case "inside":
      return [pred.node, pred.container];
    case "onStage":
    case "within":
    case "speedLimit":
      return [pred.node];
    case "legible":
      return pred.nodes ?? [];
    case "readableSize":
      return [];
    case "ruleAnd":
    case "ruleOr":
      return [...new Set(pred.of.flatMap(nodesOf))];
    case "ruleNot":
      return nodesOf(pred.of);
    case "ruleImplies":
      return [...new Set([...nodesOf(pred.when), ...nodesOf(pred.then)])];
  }
}

const textsOf = (ir: SceneIR): ReadonlyArray<string> => leavesOf(ir).filter((id) => own(ir.nodes, id)?.kind === "text");

const channelOf = (property: Continuous, index: number, width: number): Channel => {
  if (width === 1) return property as Channel;
  const parts = property === "fill" || property === "strokeColor" ? ["r", "g", "b", "a"] : property === "size" ? ["w", "h"] : ["x", "y"];
  return `${property}.${parts[index]}` as Channel;
};

const contained = (node: string, around: { readonly left: Num; readonly top: Num; readonly right: Num; readonly bottom: Num }): Bool =>
  and(
    ge(left(node), sub(around.left, tolerance), tolerance / 2),
    ge(top(node), sub(around.top, tolerance), tolerance / 2),
    le(right(node), add(around.right, tolerance), tolerance / 2),
    le(bottom(node), add(around.bottom, tolerance), tolerance / 2),
  );

const combine = (items: ReadonlyArray<Bool>): Bool => (items.length === 0 ? bool(true) : items.length === 1 ? items[0]! : and(...items));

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
    const nodes = mentioned(pred);
    return [{ holds: pred, nodes, explain: () => ({ message: "condition is false", nodes }) }];
  }
  switch (pred.kind) {
    case "apart":
      return pred.nodes.flatMap((a, i) =>
        pred.nodes.slice(i + 1).map((b) => ({
          holds: not(overlaps(a, b)),
          nodes: [a, b],
          explain: (f: FrameBase) => ({ message: `${a} overlaps ${b}`, nodes: [a, b], data: { [a]: boxData(f.bounds(a)), [b]: boxData(f.bounds(b)) } }),
        })),
      );
    case "inside": {
      const { node, container } = pred;
      const around = { left: left(container), top: top(container), right: right(container), bottom: bottom(container) };
      return [
        {
          holds: implies(and(shown(node), has(node), has(container)), contained(node, around)),
          nodes: [node, container],
          explain: (f) => ({ message: `${node} sticks out of ${container}`, nodes: [node, container], data: { [node]: boxData(f.bounds(node)), [container]: boxData(f.bounds(container)) } }),
        },
      ];
    }
    case "onStage": {
      const { node } = pred;
      const [w, h] = ir.size;
      return [
        {
          holds: implies(and(shown(node), has(node)), contained(node, { left: lit(0), top: lit(0), right: lit(w), bottom: lit(h) })),
          nodes: [node],
          explain: (f) => ({ message: `${node} is cut off by the stage edge`, nodes: [node], data: { bounds: boxData(f.bounds(node)), stage: boxData({ min: [0, 0], max: ir.size }) } }),
        },
      ];
    }
    case "within": {
      const { node, property } = pred;
      const width = Math.max(pred.min.length, pred.max.length);
      const scalar = width === 1;
      const bounds = Array.from({ length: width }, (_, i): Bool => {
        const x = prop(node, channelOf(property, i, width));
        const low = pred.min[i];
        const high = pred.max[i];
        return and(...(low === undefined ? [] : [ge(x, low - tolerance)]), ...(high === undefined ? [] : [le(x, high + tolerance)]));
      });
      const bound = scalar ? `[${pred.min[0]}, ${pred.max[0]}]` : `[${JSON.stringify(pred.min)}, ${JSON.stringify(pred.max)}]`;
      return [
        {
          holds: implies(shown(node), and(...bounds)),
          nodes: [node],
          explain: (f) => {
            const value = f.value(node, property) as number | ReadonlyArray<number>;
            const text = typeof value === "number" ? `${round(value)}` : `[${value.map(round).join(", ")}]`;
            const [low, high] = scalar ? [pred.min[0], pred.max[0]] : [pred.min, pred.max];
            return { message: `${node}.${property} is ${text}, outside ${bound}`, nodes: [node], data: { property, value, min: low, max: high } };
          },
        },
      ];
    }
    case "legible":
      return (pred.nodes ?? textsOf(ir)).map((text) => ({
        holds: implies(shown(text), contrast(text, pred.background === undefined ? { min: pred.minContrast } : { background: pred.background, min: pred.minContrast })),
        nodes: [text, ...(pred.background === undefined ? [] : [pred.background])],
        explain: (f) => legibility(f, text, pred.background, pred.minContrast),
      }));
    case "readableSize":
      return textsOf(ir).map((text) => {
        const node = own(ir.nodes, text);
        const fontSize = node?.kind === "text" ? node.fontSize : 0;
        return {
          holds: implies(shown(text), ge(mul(fontSize, scaleY(text)), pred.min - tolerance)),
          nodes: [text],
          explain: (f) => {
            const world = f.node(text).world;
            const size = fontSize * Math.hypot(world[2], world[3]);
            return { message: `${text} renders at ${round(size)}px, needs at least ${pred.min}px`, nodes: [text], data: { text, size, min: pred.min } };
          },
        };
      });
    case "speedLimit": {
      const { node, over: span } = pred;
      const [x, y] = [centerX(node), centerY(node)];
      const [dx, dy] = [sub(x, delay(span, x)), sub(y, delay(span, y))];
      const before = ge(delay(span, pick(has(node), 1, 0)), 0.5);
      const reach = pred.max * span;
      return [
        {
          holds: implies(and(shown(node), has(node), before), le(add(sq(dx), sq(dy)), sq(reach))),
          nodes: [node],
          explain: (f, atOffset) => {
            const centre = (box: Box | undefined): Vec => (box === undefined ? [NaN, NaN] : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2]);
            const [a, b] = [centre(atOffset(-span).bounds(node)), centre(f.bounds(node))];
            const speed = Math.hypot(b[0] - a[0], b[1] - a[1]) / span;
            return { message: `${node} moves ${Math.round(speed)} px/s, limit is ${pred.max}`, nodes: [node], data: { speed, max: pred.max, over: span } };
          },
        },
      ];
    }
    case "ruleAnd":
      return pred.of.flatMap((each) => lower(ir, each));
    case "ruleImplies": {
      const when = toBool(ir, pred.when);
      const condNodes = mentioned(when);
      return lower(ir, pred.then).map((obligation) => ({
        holds: implies(when, obligation.holds),
        nodes: [...new Set([...condNodes, ...obligation.nodes])],
        explain: obligation.explain,
      }));
    }
    case "ruleOr":
    case "ruleNot": {
      const holds = toBool(ir, pred);
      const nodes = mentioned(holds);
      return [{ holds, nodes, explain: () => ({ message: "condition is false", nodes }) }];
    }
  }
}

type Rgb = readonly [number, number, number];

const transfer = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const luminance = ([r, g, b]: Rgb): number => 0.2126 * transfer(r) + 0.7152 * transfer(g) + 0.0722 * transfer(b);

const ratio = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const over = (color: Color, alpha: number, below: Rgb): Rgb => [
  color[0] * alpha + below[0] * (1 - alpha),
  color[1] * alpha + below[1] * (1 - alpha),
  color[2] * alpha + below[2] * (1 - alpha),
];

function legibility(f: FrameBase, text: string, background: string | undefined, min: number): Explanation {
  const ir = f.scene;
  const box = f.bounds(text);
  const center: Vec = box === undefined ? [NaN, NaN] : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2];
  const layers = layersOf(ir, text, background).filter((id) => {
    if (!f.visible(id) || f.value(id, "fill")[3] * f.opacity(id) <= 0) return false;
    const around = f.bounds(id);
    return background !== undefined || (around !== undefined && covers(around, center));
  });
  const chains = layers.map((id) => lineage(ir, id));
  const common = layers.length === 0 ? undefined : lineage(ir, text).find((candidate) => chains.every((chain) => chain.includes(candidate)));
  const relative = (id: string): number => {
    if (common === undefined) return f.opacity(id);
    const chain = lineage(ir, id);
    return chain.slice(0, chain.indexOf(common)).reduce((product, each) => product * f.value(each, "opacity"), 1);
  };
  const fill = f.value(text, "fill");
  const backdrop = layers.reduce<Rgb>((below, layer) => {
    const color = f.value(layer, "fill");
    return over(color, color[3] * relative(layer), below);
  }, [1, 1, 1]);
  const foreground = over(fill, fill[3] * relative(text), backdrop);
  const contrastRatio = ratio(foreground, backdrop);
  return {
    message: `${text} has contrast ${contrastRatio.toFixed(2)} against its background, needs ${min}`,
    nodes: [text, ...layers],
    data: { text, background: layers, contrast: contrastRatio, foreground, backdrop },
  };
}
