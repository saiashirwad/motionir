import type { Rule, RuleKind } from "../../packages/motionir/src/ast.ts";
import {
  paintColors,
  paintMaxAlpha,
} from "../../packages/motionir/src/evaluate.ts";
import { shiftFrame } from "../../packages/motionir/src/frame.ts";
import type { Color, SceneIR, Vec } from "../../packages/motionir/src/ir.ts";
import { contains, covers } from "../../packages/motionir/src/space.ts";
import {
  isContainer,
  leavesOf,
  lineage,
} from "../../packages/motionir/src/tree.ts";
import type { Box, FrameBase } from "../../packages/motionir/src/types.ts";

const tolerance = 1e-6;

type Rgb = readonly [number, number, number];

const painted = new Set(["rect", "ellipse", "path"]);

const textLayers = (ir: SceneIR): ReadonlyArray<string> =>
  leavesOf(ir).filter((id) => ir.layers[id]?.kind === "text");

const channel = (c: number): number =>
  c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

const luminance = ([r, g, b]: Rgb): number =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

const ratio = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const over = (color: Color, alpha: number, below: Rgb): Rgb => [
  color[0] * alpha + below[0] * (1 - alpha),
  color[1] * alpha + below[1] * (1 - alpha),
  color[2] * alpha + below[2] * (1 - alpha),
];

export function legibleAt(
  f: FrameBase,
  id: string,
  explicit: string | undefined,
  min: number,
): boolean {
  if (!f.visible(id)) return true;
  const fill = f.value(id, "fill");
  const box = f.bounds(id);
  if (f.opacity(id) <= 0 || box === undefined) return true;
  const center: Vec = [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
  ];
  const leaves = leavesOf(f.scene);
  const candidates =
    explicit !== undefined ? [explicit] : leaves.slice(0, leaves.indexOf(id));
  const layers = candidates.filter((layer) => {
    if (
      explicit === undefined &&
      !painted.has(f.scene.layers[layer]?.kind ?? "")
    )
      return false;
    if (
      !f.visible(layer) ||
      paintMaxAlpha(f.value(layer, "fill")) * f.opacity(layer) <= 0
    )
      return false;
    const around = f.bounds(layer);
    return (
      explicit !== undefined || (around !== undefined && covers(around, center))
    );
  });
  const chains = [id, ...layers].map((each) => lineage(f.scene, each));
  const [first = [], ...rest] = chains;
  const common =
    layers.length === 0
      ? undefined
      : first.find((candidate) =>
          rest.every((chain) => chain.includes(candidate)),
        );
  const relative = (each: string): number => {
    if (common === undefined) return f.opacity(each);
    const chain = lineage(f.scene, each);
    return chain
      .slice(0, chain.indexOf(common))
      .reduce((product, layer) => product * f.value(layer, "opacity"), 1);
  };
  const fgRel = relative(id);
  const fgColors = paintColors(fill);
  if (fgColors.every((c) => c[3] * fgRel <= 0)) return true;
  let backdrops: Rgb[] = [[1, 1, 1]];
  for (const layer of layers) {
    const rel = relative(layer);
    const colors = paintColors(f.value(layer, "fill"));
    const next: Rgb[] = [];
    for (const below of backdrops) {
      for (const color of colors) next.push(over(color, color[3] * rel, below));
    }
    backdrops = next;
  }
  let worst = Infinity;
  for (const backdrop of backdrops) {
    for (const color of fgColors) {
      const alpha = color[3] * fgRel;
      if (alpha <= 0) continue;
      worst = Math.min(worst, ratio(over(color, alpha, backdrop), backdrop));
    }
  }
  return worst >= min;
}

const centerOf = (box: Box | undefined): Vec | undefined =>
  box === undefined
    ? undefined
    : [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2];

const step = 1 / 240;

export function oracle(
  spec: Extract<Rule, { readonly kind: RuleKind }>,
): (frame: FrameBase) => boolean {
  switch (spec.kind) {
    case "apart": {
      const pairs = spec.layers.flatMap((a, i) =>
        spec.layers.slice(i + 1).map((b) => [a, b] as const),
      );
      return (f) => !pairs.some(([a, b]) => f.overlaps(a, b));
    }
    case "inside":
      return (f) => {
        if (!f.visible(spec.layer)) return true;
        const [box, around] = [f.bounds(spec.layer), f.bounds(spec.container)];
        return (
          box === undefined ||
          around === undefined ||
          contains(around, box, tolerance)
        );
      };
    case "fits":
      return (f) => {
        if (!f.visible(spec.layer)) return true;
        const lm = f.layer(spec.layer).world;
        const bm = f.layer(spec.box).world;
        const ls = f.value(spec.layer, "size");
        const bs = f.value(spec.box, "size");
        const lw = ls[0] * Math.hypot(lm[0], lm[1]);
        const lh = ls[1] * Math.hypot(lm[2], lm[3]);
        const bx = Math.hypot(bm[0], bm[1]);
        const by = Math.hypot(bm[2], bm[3]);
        return (
          lw + 2 * spec.padding[0] * bx <= bs[0] * bx + tolerance &&
          lh + 2 * spec.padding[1] * by <= bs[1] * by + tolerance
        );
      };
    case "onStage":
      return (f) => {
        if (!f.visible(spec.layer)) return true;
        const box = f.bounds(spec.layer);
        return (
          box === undefined ||
          contains({ min: [0, 0], max: f.scene.size }, box, tolerance)
        );
      };
    case "within":
      return (f) => {
        if (!f.visible(spec.layer)) return true;
        const value = f.value(spec.layer, spec.property) as
          | number
          | ReadonlyArray<number>;
        const parts = typeof value === "number" ? [value] : value;
        return parts.every(
          (part, i) =>
            part >= (spec.min[i] ?? -Infinity) - tolerance &&
            part <= (spec.max[i] ?? Infinity) + tolerance,
        );
      };
    case "legible":
      return (f) =>
        (spec.layers ?? textLayers(f.scene)).every((id) =>
          legibleAt(f, id, spec.background, spec.minContrast),
        );
    case "readableSize":
      return (f) =>
        textLayers(f.scene).every((id) => {
          const layer = f.scene.layers[id];
          if (!f.visible(id) || layer?.kind !== "text") return true;
          const world = f.layer(id).world;
          return (
            layer.fontSize * Math.hypot(world[2], world[3]) >=
            spec.min - tolerance
          );
        });
    case "speedLimit":
      return (f) => {
        if (!f.visible(spec.layer)) return true;
        const back = Math.min(step, f.time);
        const [a, b] = [
          centerOf(shiftFrame(f, -back).bounds(spec.layer)),
          centerOf(shiftFrame(f, step).bounds(spec.layer)),
        ];
        if (a === undefined || b === undefined) return true;
        return Math.hypot(b[0] - a[0], b[1] - a[1]) / (back + step) <= spec.max;
      };
  }
}

export { isContainer };
