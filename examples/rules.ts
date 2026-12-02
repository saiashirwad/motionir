import type { Color, Id } from "../src/model.ts";
import type { Registry, Rule } from "../src/lint.ts";

const luminance = ([r, g, b]: Color) => {
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

const contrast = (a: Color, b: Color) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
};

export const legible: Rule<
  { readonly background: Id; readonly minimum: number },
  { readonly ratio: number; readonly minimum: number; readonly background: Id },
  { readonly minimum: 4.5 }
> = {
  name: "legible",
  defaults: { minimum: 4.5 },
  *check({ motion, nodes, curve }, { background, minimum }) {
    const behind = curve(background, "fill");
    for (const node of nodes) {
      if (motion.nodes[node]?.kind !== "text") continue;
      const front = curve(node, "fill");
      const states = behind.kind === "choice" ? Object.keys(behind.values) : front.kind === "choice" ? Object.keys(front.values) : [""];
      for (const state of states) {
        const colorOf = (found: typeof front) =>
          found.kind === "choice" ? found.values[state] : found.kind === "rest" ? found.value : undefined;
        const [fg, bg] = [colorOf(front), colorOf(behind)];
        if (fg === undefined || bg === undefined) continue;
        const ratio = contrast(fg, bg);
        if (ratio < minimum) {
          yield {
            at: { kind: "property", node, property: "fill" },
            related: behind.kind === "choice" ? [{ kind: "choice", input: behind.input, value: state }] : [],
            data: { ratio, minimum, background },
            evidence: { kind: "static" },
          };
        }
      }
    }
  },
  describe: ({ ratio, minimum, background }) => `contrast ${ratio.toFixed(2)} against ${background}, needs ${minimum}`,
};

export const readableSize: Rule<
  { readonly minimum: number },
  { readonly size: number; readonly minimum: number },
  { readonly minimum: 12 }
> = {
  name: "readable-size",
  defaults: { minimum: 12 },
  *check({ motion, nodes }, { minimum }) {
    for (const node of nodes) {
      const found = motion.nodes[node];
      if (found?.kind === "text" && found.fontSize < minimum) {
        yield { at: { kind: "node", node }, related: [], data: { size: found.fontSize, minimum }, evidence: { kind: "static" } };
      }
    }
  },
  describe: ({ size, minimum }) => `${size}px text, needs ${minimum}px`,
};

export const speedLimit: Rule<
  { readonly maximum: number },
  { readonly speed: number; readonly maximum: number },
  { readonly maximum: 1200 }
> = {
  name: "speed-limit",
  defaults: { maximum: 1200 },
  *check({ nodes, curve }, { maximum }) {
    for (const node of nodes) {
      const found = curve(node, "offset");
      if (found.kind !== "track" || found.driver.kind !== "time") continue;
      const speed = Math.max(
        0,
        ...found.pieces.map((piece) =>
          piece.to === piece.from ? 0 : Math.hypot(piece.end[0] - piece.start[0], piece.end[1] - piece.start[1]) / (piece.to - piece.from),
        ),
      );
      if (speed > maximum) {
        yield { at: { kind: "property", node, property: "offset" }, related: [], data: { speed, maximum }, evidence: { kind: "static" } };
      }
    }
  },
  describe: ({ speed, maximum }) => `moves ${Math.round(speed)} px/s, limit ${maximum}`,
};

export const motionBasics = [[readableSize], [speedLimit]] as const;

export const registry: Registry = { legible, "readable-size": readableSize, "speed-limit": speedLimit };
