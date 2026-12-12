import { expect, test } from "bun:test";
import { runChecks } from "motionir/check";
import { at } from "motionir/query";
import { sevenSeconds } from "../examples/kinetic.ts";
import { directed } from "../examples/penumbra-short.ts";

const later = sevenSeconds({ cover: 3.34, hold: 1.16 });

test("delaying and extending totality moves the approach, crest and release by different amounts", () => {
  expect(later.ir.duration).toBe(7);
  for (const [before, after, id, property] of [
    [3.03, 3.33, "flight", "rotate"],
    [3.16, 3.46, "sun/rays/ray0", "scale"],
    [3.55, 3.9, "flight", "scale"],
    [3.56, 3.91, "flight/near", "segments"],
    [3.56, 3.91, "flight/upper", "segments"],
    [4.05, 4.45, "flight/far", "segments"],
    [5.05, 5.45, "flight/body", "fill"],
  ] as const) {
    const pose = at(directed, before).value(id, property);
    expect(at(later, before).value(id, property)).not.toEqual(pose);
    expect(at(later, after).value(id, property)).toEqual(pose);
  }
  for (const time of [0, 1.19, 5.38, 6.42, 7]) {
    expect(at(later, time).value("flight/near", "segments")).toEqual(
      at(directed, time).value("flight/near", "segments"),
    );
  }
});

test("the moon holds for the requested interval and the original framing check still passes", () => {
  const moon = (t: number) => at(later, t).value("sun/transit/moon", "offset");
  expect(moon(3.33)).not.toEqual([0, 0]);
  expect(moon(3.34)).toEqual([0, 0]);
  expect(moon(4.5)).toEqual([0, 0]);
  expect(moon(4.51)).not.toEqual([0, 0]);
  expect(runChecks(later).ok).toBe(true);
});

test("the framing check follows the edit into an interval outside the original totality", () => {
  const stretched = sevenSeconds({ cover: 2.85, hold: 1.89 });
  const failure = runChecks(stretched).outcomes.find(
    (item) => item.status === "fail",
  );
  expect(failure?.counterexample.trace.time).toBeGreaterThanOrEqual(2.85);
  expect(failure?.counterexample.trace.time).toBeLessThan(3.04);
});

test("a timing edit cannot reorder consecutive strokes", () => {
  expect(() => sevenSeconds({ cover: 2.8 })).toThrow(RangeError);
  expect(() => sevenSeconds({ hold: 0.26 })).toThrow(RangeError);
  expect(() => sevenSeconds({ hold: 1.8 })).toThrow(RangeError);
});
