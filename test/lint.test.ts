import { expect, test } from "bun:test";
import { valueAt } from "../src/evaluate.ts";
import { lint, type Rule } from "../src/lint.ts";
import { validate } from "../src/validate.ts";
import { card } from "./scene.ts";

const opacityInRange: Rule = {
  name: "opacity-in-range",
  *check(motion) {
    if (motion.kind === "still") return;
    for (const [index, lane] of motion.lanes.entries()) {
      if (lane.kind === "opacity" && lane.keys.some((key) => key.value < 0 || key.value > 1)) {
        yield { at: { kind: "lane", index }, message: "opacity must be within 0 and 1" };
      }
    }
  },
};

const visibleAtEnd: Rule = {
  name: "visible-at-end",
  *check(motion) {
    const end = motion.kind === "still" ? 0 : Math.max(...Object.values(motion.clocks).map((c) => (c.kind === "root" ? c.duration : 0)));
    for (const id of Object.keys(motion.nodes)) {
      if (valueAt(motion, id, "opacity", { time: end, inputs: {} }) === 0) {
        yield { at: { kind: "node", id }, message: "is invisible when the motion ends" };
      }
    }
  },
};

test("plugin rules run over a validated motion", () => {
  const result = validate({
    ...card,
    lanes: [{ kind: "opacity", node: "card", clock: "intro", keys: [{ t: 0, value: 0 }, { t: 1, value: 1.5 }] }],
  });
  if (result.kind === "invalid") throw new Error("expected a valid motion");
  expect(lint(result.motion, [opacityInRange, visibleAtEnd])).toEqual([
    { rule: "opacity-in-range", at: { kind: "lane", index: 0 }, message: "opacity must be within 0 and 1" },
  ]);
});

test("plugin rules can evaluate the motion", () => {
  const result = validate({
    ...card,
    lanes: [{ kind: "opacity", node: "dot", clock: "main", keys: [{ t: 0, value: 1 }, { t: 4, value: 0 }] }],
  });
  if (result.kind === "invalid") throw new Error("expected a valid motion");
  expect(lint(result.motion, [visibleAtEnd])).toEqual([
    { rule: "visible-at-end", at: { kind: "node", id: "dot" }, message: "is invisible when the motion ends" },
  ]);
});
