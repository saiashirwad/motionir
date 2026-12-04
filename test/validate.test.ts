import { expect, test } from "bun:test";
import { cubic, easing, keys, scene, SceneError, time } from "motionir";

const issuesOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(SceneError);
    return (error as SceneError).issues;
  }
  return [];
};

test("cubic eases need x1 and x2 within [0, 1]", () => {
  const bad = issuesOf(() => scene({ size: [10, 10], duration: 1 }, (s) => void s.rect("r", { opacity: keys(time, [0, 0, cubic(1.2, 0, 0.5, 1)], [1, 1]) })));
  expect(bad).toEqual([{ path: "bindings.r.opacity.keys.0", message: "cubic ease x1 and x2 must be within [0, 1]" }]);
  const choice = issuesOf(() => scene({ size: [10, 10] }, (s) => void s.choice("c", ["a", "b"], { transition: 1, ease: cubic(0.2, 0, -0.1, 1) })));
  expect(choice).toEqual([{ path: "inputs.c", message: "cubic ease x1 and x2 must be within [0, 1]" }]);
  expect(issuesOf(() => scene({ size: [10, 10], duration: 1 }, (s) => void s.rect("r", { opacity: keys(time, [0, 0, easing.back], [1, 1]) })))).toEqual([]);
});
