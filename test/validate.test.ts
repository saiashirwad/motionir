import { expect, test } from "bun:test";
import {
  cubic,
  easing,
  keyframes,
  linear,
  radial,
  scene,
  SceneError,
  time,
} from "motionir";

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
  const bad = issuesOf(() =>
    scene(
      { size: [10, 10], duration: 1 },
      (s) =>
        void s.rect("r", {
          opacity: keyframes(time, [0, 0, cubic(1.2, 0, 0.5, 1)], [1, 1]),
        }),
    ),
  );
  expect(bad).toEqual([
    {
      path: "bindings.r.opacity.keyframes.0",
      message: "cubic ease x1 and x2 must be within [0, 1]",
    },
  ]);
  const choice = issuesOf(() =>
    scene(
      { size: [10, 10] },
      (s) =>
        void s.choice("c", ["a", "b"], {
          transition: 1,
          ease: cubic(0.2, 0, -0.1, 1),
        }),
    ),
  );
  expect(choice).toEqual([
    { path: "params.c", message: "cubic ease x1 and x2 must be within [0, 1]" },
  ]);
  expect(
    issuesOf(() =>
      scene(
        { size: [10, 10], duration: 1 },
        (s) =>
          void s.rect("r", {
            opacity: keyframes(time, [0, 0, easing.back], [1, 1]),
          }),
      ),
    ),
  ).toEqual([]);
});

test("gradient paints validate stops and radii", () => {
  const badStops = issuesOf(() =>
    scene(
      { size: [10, 10] },
      (s) => void s.rect("r", { fill: linear([0, 0], [1, 0], [[0, "#fff"]]) }),
    ),
  );
  expect(badStops[0]?.message).toBe("gradient paint needs at least two stops");
  const badOrder = issuesOf(() =>
    scene(
      { size: [10, 10] },
      (s) =>
        void s.rect("r", {
          fill: linear(
            [0, 0],
            [1, 0],
            [
              [0.8, "#fff"],
              [0.2, "#000"],
            ],
          ),
        }),
    ),
  );
  expect(badOrder[0]?.message).toBe("gradient stops must be sorted by at");
  const badRadius = issuesOf(() =>
    scene(
      { size: [10, 10] },
      (s) =>
        void s.rect("r", {
          fill: radial([0.5, 0.5], 0, [
            [0, "#fff"],
            [1, "#000"],
          ]),
        }),
    ),
  );
  expect(badRadius[0]?.message).toBe(
    "radial gradient radius must be a positive finite number",
  );
});
