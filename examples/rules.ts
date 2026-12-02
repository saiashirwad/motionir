import { curve } from "../src/evaluate.ts";
import type { Rule } from "../src/lint.ts";
import type { Color, Id } from "../src/model.ts";

const luminance = ([r, g, b]: Color) => {
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

const contrast = (a: Color, b: Color) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
};

export function legible(texts: ReadonlyArray<Id>, background: Id, minimum: number): Rule {
  return {
    name: "legible",
    *check(motion) {
      const behind = curve(motion, background, "fill");
      for (const node of texts) {
        const front = curve(motion, node, "fill");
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
              message: `contrast ${ratio.toFixed(2)} against ${background} is below ${minimum}`,
            };
          }
        }
      }
    },
  };
}
