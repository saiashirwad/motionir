import type { Rule, RuleKind } from "../../src/ast.ts";
import { shiftFrame } from "../../src/frame.ts";
import type { Color, SceneIR, Vec } from "../../src/ir.ts";
import { contains, covers } from "../../src/space.ts";
import type { Box, FrameBase } from "../../src/types.ts";

const tolerance = 1e-6;

type Rgb = readonly [number, number, number];

const painted = new Set(["rect", "ellipse", "path"]);

function leavesOf(ir: SceneIR): ReadonlyArray<string> {
  const walk = (id: string): ReadonlyArray<string> => {
    const node = ir.nodes[id];
    return node?.kind === "group" ? node.children.flatMap(walk) : [id];
  };
  return walk(ir.root);
}

function lineage(ir: SceneIR, id: string): ReadonlyArray<string> {
  const parents = new Map<string, string>();
  for (const [key, node] of Object.entries(ir.nodes)) if (node.kind === "group") for (const child of node.children) parents.set(child, key);
  const out: string[] = [];
  for (let at: string | undefined = id; at !== undefined; at = parents.get(at)) out.push(at);
  return out;
}

const textNodes = (ir: SceneIR): ReadonlyArray<string> => leavesOf(ir).filter((id) => ir.nodes[id]?.kind === "text");

const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const luminance = ([r, g, b]: Rgb): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

const ratio = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const over = (color: Color, alpha: number, below: Rgb): Rgb => [
  color[0] * alpha + below[0] * (1 - alpha),
  color[1] * alpha + below[1] * (1 - alpha),
  color[2] * alpha + below[2] * (1 - alpha),
];

export function legibleAt(f: FrameBase, id: string, explicit: string | undefined, min: number): boolean {
  if (!f.visible(id)) return true;
  const fill = f.value(id, "fill");
  const box = f.bounds(id);
  if (f.opacity(id) <= 0 || box === undefined) return true;
  const center: Vec = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2];
  const leaves = leavesOf(f.scene);
  const candidates = explicit !== undefined ? [explicit] : leaves.slice(0, leaves.indexOf(id));
  const layers = candidates.filter((layer) => {
    if (explicit === undefined && !painted.has(f.scene.nodes[layer]?.kind ?? "")) return false;
    if (!f.visible(layer) || f.value(layer, "fill")[3] * f.opacity(layer) <= 0) return false;
    const around = f.bounds(layer);
    return explicit !== undefined || (around !== undefined && covers(around, center));
  });
  const chains = [id, ...layers].map((each) => lineage(f.scene, each));
  const [first = [], ...rest] = chains;
  const common = layers.length === 0 ? undefined : first.find((candidate) => rest.every((chain) => chain.includes(candidate)));
  const relative = (each: string): number => {
    if (common === undefined) return f.opacity(each);
    const chain = lineage(f.scene, each);
    return chain.slice(0, chain.indexOf(common)).reduce((product, node) => product * f.value(node, "opacity"), 1);
  };
  const alpha = fill[3] * relative(id);
  if (alpha <= 0) return true;
  const backdrop = layers.reduce<Rgb>((below, layer) => {
    const color = f.value(layer, "fill");
    return over(color, color[3] * relative(layer), below);
  }, [1, 1, 1]);
  return ratio(over(fill, alpha, backdrop), backdrop) >= min;
}

const centerOf = (box: Box | undefined): Vec | undefined => (box === undefined ? undefined : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2]);

const step = 1 / 240;

export function oracle(spec: Extract<Rule, { readonly kind: RuleKind }>): (frame: FrameBase) => boolean {
  switch (spec.kind) {
    case "apart": {
      const pairs = spec.nodes.flatMap((a, i) => spec.nodes.slice(i + 1).map((b) => [a, b] as const));
      return (f) => !pairs.some(([a, b]) => f.overlaps(a, b));
    }
    case "inside":
      return (f) => {
        if (!f.visible(spec.node)) return true;
        const [box, around] = [f.bounds(spec.node), f.bounds(spec.container)];
        return box === undefined || around === undefined || contains(around, box, tolerance);
      };
    case "onStage":
      return (f) => {
        if (!f.visible(spec.node)) return true;
        const box = f.bounds(spec.node);
        return box === undefined || contains({ min: [0, 0], max: f.scene.size }, box, tolerance);
      };
    case "within":
      return (f) => {
        if (!f.visible(spec.node)) return true;
        const value = f.value(spec.node, spec.property) as number | ReadonlyArray<number>;
        const parts = typeof value === "number" ? [value] : value;
        return parts.every((part, i) => part >= (spec.min[i] ?? -Infinity) - tolerance && part <= (spec.max[i] ?? Infinity) + tolerance);
      };
    case "legible":
      return (f) => (spec.nodes ?? textNodes(f.scene)).every((id) => legibleAt(f, id, spec.background, spec.minContrast));
    case "readableSize":
      return (f) =>
        textNodes(f.scene).every((id) => {
          const node = f.scene.nodes[id];
          if (!f.visible(id) || node?.kind !== "text") return true;
          const world = f.node(id).world;
          return node.fontSize * Math.hypot(world[2], world[3]) >= spec.min - tolerance;
        });
    case "speedLimit":
      return (f) => {
        if (!f.visible(spec.node)) return true;
        const back = Math.min(step, f.time);
        const [a, b] = [centerOf(shiftFrame(f, -back).bounds(spec.node)), centerOf(shiftFrame(f, step).bounds(spec.node))];
        if (a === undefined || b === undefined) return true;
        return Math.hypot(b[0] - a[0], b[1] - a[1]) / (back + step) <= spec.max;
      };
  }
}
