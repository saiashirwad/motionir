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
import { traceIssues, validateIR } from "motionir/ir";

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

test("traceIssues reports every way a trace can misuse the scene's params", () => {
  const { ir } = scene({ size: [10, 10] }, (s) => {
    s.choice("mode", ["on", "off"]);
    s.range("level", { min: 0, max: 10 });
  });
  expect(
    traceIssues(ir, {
      time: 1,
      params: { mode: "on", level: 4 },
      events: [
        { kind: "choose", at: 0.5, param: "mode", value: "off" },
        { kind: "set", at: 0.5, param: "level", value: 10 },
      ],
    }),
  ).toEqual([]);
  expect(
    traceIssues(ir, {
      time: Number.NaN,
      params: { mode: 1, level: "high", volume: 2 },
      events: [
        { kind: "choose", at: Infinity, param: "level", value: "on" },
        { kind: "set", at: 0, param: "mode", value: 1 },
        { kind: "choose", at: 0, param: "mode", value: "dim" },
        { kind: "set", at: 0, param: "level", value: 11 },
      ],
    }),
  ).toEqual([
    { path: "time", message: "time must be a finite number" },
    { path: "params.mode", message: "1 is not a value of mode (on | off)" },
    {
      path: "params.level",
      message: "high is not a number within [0, 10] for level",
    },
    {
      path: "params.volume",
      message: "unknown param volume; the params are mode, level",
    },
    { path: "events.0", message: "at must be a finite number" },
    {
      path: "events.0",
      message: "a choose event cannot target range param level",
    },
    {
      path: "events.1",
      message: "a set event cannot target choice param mode",
    },
    { path: "events.2", message: "dim is not a value of mode (on | off)" },
    {
      path: "events.3",
      message: "11 is not a number within [0, 10] for level",
    },
  ]);
});

test("text metrics are well-formed boxes for every reachable content", () => {
  const { ir } = scene({ size: [10, 10] }, (s) => {
    const mode = s.choice("mode", ["a", "b"]);
    s.text("t", { content: mode.match({ a: "A", b: "B" }) });
  });
  const text = ir.layers.t!;
  if (text.kind !== "text") throw new Error("t is not a text layer");
  const metrics = { A: { min: [2, 0], max: [1, 1] } } as const;
  expect(
    validateIR({ ...ir, layers: { ...ir.layers, t: { ...text, metrics } } }),
  ).toEqual([
    {
      path: "layers.t.metrics.A",
      message: "metric box must be finite with min not above max",
    },
    { path: "layers.t.metrics", message: 'no metrics for content "B"' },
  ]);
});

test("validateIR rejects out-of-range opacity, negative radius/strokeWidth, out-of-range colors, non-positive weight, and duplicate keyframe times", () => {
  expect(
    issuesOf(() =>
      scene({ size: [100, 100] }, (s) => void s.rect("r", { opacity: -0.1 })),
    )[0]?.message,
  ).toBe("opacity must be within [0, 1]");
  expect(
    issuesOf(() =>
      scene({ size: [100, 100] }, (s) => void s.rect("r", { opacity: 1.5 })),
    )[0]?.message,
  ).toBe("opacity must be within [0, 1]");
  expect(
    issuesOf(() =>
      scene({ size: [100, 100] }, (s) => void s.rect("r", { radius: -5 })),
    )[0]?.message,
  ).toBe("radius must not be negative");
  expect(
    issuesOf(() =>
      scene(
        { size: [100, 100] },
        (s) => void s.rect("r", { stroke: { width: -2, color: "#fff" } }),
      ),
    )[0]?.message,
  ).toBe("strokeWidth must not be negative");
  expect(
    issuesOf(() =>
      scene(
        { size: [100, 100] },
        (s) => void s.rect("r", { fill: [1.5, 0, 0, 1] }),
      ),
    )[0]?.message,
  ).toBe("solid paint color channels must be within [0, 1]");
  expect(
    issuesOf(() =>
      scene(
        { size: [100, 100] },
        (s) =>
          void s.rect("r", {
            fill: linear(
              [0, 0],
              [1, 0],
              [
                [0, [-0.1, 0, 0, 1]],
                [1, [1, 1, 1, 1]],
              ],
            ),
          }),
      ),
    )[0]?.message,
  ).toBe("gradient paint stops must be [offset, color] pairs in [0, 1]");
  expect(
    issuesOf(() =>
      scene(
        { size: [100, 100] },
        (s) => void s.rect("r", { stroke: { width: 1, color: [0, 0, 2, 1] } }),
      ),
    )[0]?.message,
  ).toBe("strokeColor channels must be within [0, 1]");
  expect(
    issuesOf(() =>
      scene(
        { size: [100, 100] },
        (s) => void s.text("t", { content: "A", weight: 0 }),
      ),
    )[0]?.message,
  ).toBe("weight must be a positive finite number");
  expect(
    issuesOf(() =>
      scene(
        { size: [100, 100], duration: 2 },
        (s) =>
          void s.rect("r", {
            opacity: keyframes(time, [1, 0], [1, 1]),
          }),
      ),
    )[0]?.message,
  ).toBe("keyframes must have strictly increasing at times");
});
