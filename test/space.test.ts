import { expect, test } from "bun:test";
import { group, hex, keys, motion, rect, span } from "../src/build.ts";
import { audit, lint } from "../src/lint.ts";
import { apart, onStage, overlaps, visible, within } from "../src/prove.ts";
import { boundsAt, hitTest, opacityAt } from "../src/space.ts";
import { validate } from "../src/validate.ts";

const built = motion("stage", { size: [200, 100], duration: 2 }, function* () {
  const slide = yield* span("slide", 0, 2);
  yield* group(
    "pair",
    function* () {
      yield* rect("left", { size: [20, 20], offset: [-30, 0], fill: hex("#000") });
      yield* rect("right", { size: [20, 20], offset: keys(slide, [0, [30, 0]], [2, [-30, 0]]), fill: hex("#f00") });
    },
    { offset: [100, 50], scale: [2, 2], opacity: 0.5 },
  );
  yield* rect("ghost", { size: [10, 10], offset: [10, 10], opacity: 0 });
});

const result = validate(built.motion);
if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics));
const scene = result.motion;
const { left, right, ghost } = built.refs;
const at = (time: number) => ({ time, events: [] });

test("bounds compose transforms down the group tree", () => {
  expect(boundsAt(scene, left, at(0))).toEqual({ min: [20, 30], max: [60, 70] });
  expect(boundsAt(scene, right, at(0))).toEqual({ min: [140, 30], max: [180, 70] });
  expect(opacityAt(scene, left, at(0))).toBe(0.5);
});

test("hit testing finds the topmost visible leaf", () => {
  expect<string | undefined>(hitTest(scene, [40, 50], at(0))).toBe(left);
  expect(hitTest(scene, [15, 15], at(0))).toBeUndefined();
  expect<string | undefined>(hitTest(scene, [40, 50], at(2))).toBe(right);
});

test("overlaps and visibility come back as intervals", () => {
  const [touching] = overlaps(scene, left, right);
  expect(touching?.from).toBeCloseTo(4 / 3, 2);
  expect(touching?.to).toBe(2);
  expect(visible(scene, ghost)).toEqual([]);
  expect(visible(scene, left)).toEqual([{ from: 0, to: 2 }]);
});

test("a failed proof carries a replayable counterexample", () => {
  const [found] = lint(scene, [[apart, { a: left, b: right }]]);
  expect(found?.message).toBe(`${left} overlaps ${right}`);
  if (found?.evidence.kind !== "counterexample") throw new Error("expected a counterexample");
  expect(boundsAt(scene, left, found.evidence.trace)!.max[0]).toBeGreaterThan(boundsAt(scene, right, found.evidence.trace)!.min[0]);
  expect(audit(scene, [[onStage, { node: left }]]).map((outcome) => outcome.diagnostics)).toEqual([[]]);
  expect(lint(scene, [[within, { node: left, property: "opacity", min: 0, max: 0.4 }]])).toMatchObject([{ evidence: { kind: "counterexample", trace: { time: 0 } } }]);
});
