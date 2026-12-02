import { expect, test } from "bun:test";
import { curve } from "../src/evaluate.ts";
import { lint, type Rule } from "../src/lint.ts";
import { validate } from "../src/validate.ts";
import { card } from "./scene.ts";

const opacityInRange: Rule = {
  name: "opacity-in-range",
  *check(motion) {
    for (const node of Object.keys(motion.nodes)) {
      const found = curve(motion, node, "opacity");
      const values =
        found.kind === "track" ? found.pieces.flatMap((piece) => [piece.start, piece.end])
        : found.kind === "choice" ? Object.values(found.values)
        : [found.value];
      if (values.some((value) => value < 0 || value > 1)) {
        yield { at: { kind: "property", node, property: "opacity" }, related: [], message: "opacity leaves 0 to 1" };
      }
    }
  },
};

test("plugin rules check exact curves over a validated motion", () => {
  const result = validate({
    ...card,
    tracks: { ...card.tracks, card: { opacity: { clock: "intro", keys: [{ at: 0, value: 0, ease: { kind: "linear" } as const }, { at: 1, value: 1.5, ease: { kind: "linear" } as const }] } } },
  });
  if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics));
  expect(lint(result.motion, [opacityInRange])).toEqual([
    { rule: "opacity-in-range", at: { kind: "property", node: "card", property: "opacity" }, related: [], message: "opacity leaves 0 to 1" },
  ]);
});

test("a clean motion has no findings", () => {
  const result = validate(card);
  if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics));
  expect(lint(result.motion, [opacityInRange])).toEqual([]);
});
