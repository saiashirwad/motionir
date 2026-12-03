import { Effect, Schema } from "effect";
import { config, rule, type Use } from "../src/lint.ts";
import { NodeId, type Color } from "../src/model.ts";
import { apart, inside, onStage, within } from "../src/prove.ts";

const luminance = ([r, g, b]: Color) => {
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

const contrast = (a: Color, b: Color) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
};

export const legible = rule("legible", {
  options: Schema.Struct({ background: NodeId, minimum: Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(4.5))) }),
  data: Schema.Struct({ ratio: Schema.Finite, minimum: Schema.Finite, background: NodeId }),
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
});

export const readableSize = rule("readable-size", {
  options: Schema.Struct({ minimum: Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(12))) }),
  data: Schema.Struct({ size: Schema.Finite, minimum: Schema.Finite }),
  *check({ motion, nodes }, { minimum }) {
    for (const node of nodes) {
      const found = motion.nodes[node];
      if (found?.kind === "text" && found.fontSize < minimum) {
        yield { at: { kind: "node", node }, related: [], data: { size: found.fontSize, minimum }, evidence: { kind: "static" } };
      }
    }
  },
  describe: ({ size, minimum }) => `${size}px text, needs ${minimum}px`,
});

export const speedLimit = rule("speed-limit", {
  options: Schema.Struct({ maximum: Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(1200))) }),
  data: Schema.Struct({ speed: Schema.Finite, maximum: Schema.Finite }),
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
});

export const motionBasics: ReadonlyArray<Use> = [readableSize().warn(), speedLimit().warn()];

export const rules = [legible, readableSize, speedLimit, apart, inside, onStage, within] as const;

export const motionConfig = config(rules);
