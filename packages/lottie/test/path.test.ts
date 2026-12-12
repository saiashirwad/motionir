import { expect, test } from "bun:test";
import { emit } from "@motionir/lottie";
import { easing, keyframes, path, scene, time } from "motionir";

test("Lottie holds a path until its step boundary and then morphs with the authored easing", () => {
  const triangle = (x: number) =>
    path()
      .move([x, 0])
      .line([x, 40])
      .line([x + 40, 40])
      .close();
  const target = scene({ size: [140, 50], duration: 1 }, (s) => {
    s.path("jump", {
      fill: "#ef4444",
      segments: keyframes(
        time,
        [0, triangle(0), easing.step],
        [0.5, triangle(80), easing.inOut],
        [1, triangle(0)],
      ),
    });
  });

  const layer = emit(target, { fps: 60 }).output.layers[0];
  const group = layer?.ty === 4 ? layer.shapes[0] : undefined;
  const shape = group?.ty === "gr" ? group.it[0] : undefined;
  const frames = shape?.ty === "sh" && shape.ks.a === 1 ? shape.ks.k : [];
  expect(frames.map((frame) => [frame.t, frame.s[0].v[0]])).toEqual([
    [0, [0, 0]],
    [30, [80, 0]],
    [60, [0, 0]],
  ]);
  expect(frames[0]?.h).toBe(1);
  expect(frames[1]?.h).toBeUndefined();
  expect(frames[1]?.o).toEqual({ x: [0.42], y: [0] });
  expect(frames[1]?.i).toEqual({ x: [0.58], y: [1] });
});

test("a collapsed quadrilateral keeps four vertices when it unfolds", () => {
  const bar = (height: number) =>
    path()
      .move([10, 0])
      .line([50, 0])
      .line([40, height])
      .line([10 - height / 4, height])
      .close();
  const target = scene({ size: [60, 60], duration: 1 }, (s) => {
    s.path("bar", {
      fill: "#ffffff",
      segments: keyframes(time, [0, bar(0)], [1, bar(40)]),
    });
  });
  const layer = emit(target).output.layers[0];
  const group = layer?.ty === 4 ? layer.shapes[0] : undefined;
  const shape = group?.ty === "gr" ? group.it[0] : undefined;
  const frames = shape?.ty === "sh" && shape.ks.a === 1 ? shape.ks.k : [];
  expect(frames.map(({ s }) => s[0].v.length)).toEqual([4, 4]);
});

test("a looping path reaches its outgoing pose before every reset", () => {
  const triangle = (x: number) =>
    path()
      .move([x, 0])
      .line([x, 40])
      .line([x + 40, 40])
      .close();
  const target = scene({ size: [140, 50], duration: 2 }, (s) => {
    const cycle = s.loop("cycle", { period: 1 });
    s.path("jump", {
      fill: "#ef4444",
      segments: keyframes(cycle, [0, triangle(0)], [1, triangle(80)]),
    });
  });
  const layer = emit(target, { fps: 30 }).output.layers[0];
  const group = layer?.ty === 4 ? layer.shapes[0] : undefined;
  const shape = group?.ty === "gr" ? group.it[0] : undefined;
  const frames = shape?.ty === "sh" && shape.ks.a === 1 ? shape.ks.k : [];
  expect(frames.map(({ t, s, h }) => [t, s[0].v[0]?.[0], h])).toEqual([
    [0, 0, undefined],
    [29.999, 80, 1],
    [30, 0, undefined],
    [59.999, 80, 1],
    [60, 0, undefined],
  ]);
});
