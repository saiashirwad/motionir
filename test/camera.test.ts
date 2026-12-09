import { describe, expect, test } from "bun:test";
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import { easing, keyframes, scene, SceneError, time } from "motionir";
import { at } from "motionir/query";

describe("camera", () => {
  test("centers focus on stage and scales world coordinates by zoom", () => {
    const s = scene({ size: [400, 200] }, (scope) =>
      scope.camera("cam", { focus: [100, 50], zoom: 2 }, (c) => ({
        target: c.rect("target", { size: [20, 10], offset: [100, 50] }),
        neighbor: c.rect("neighbor", { size: [20, 10], offset: [150, 50] }),
      })),
    );

    const f = at(s, 0);
    const bt = f.bounds(s.refs.target)!;
    expect((bt.min[0] + bt.max[0]) / 2).toBeCloseTo(200, 6);
    expect((bt.min[1] + bt.max[1]) / 2).toBeCloseTo(100, 6);
    expect(bt.max[0] - bt.min[0]).toBeCloseTo(40, 6);
    expect(bt.max[1] - bt.min[1]).toBeCloseTo(20, 6);

    const bn = f.bounds(s.refs.neighbor)!;
    expect((bn.min[0] + bn.max[0]) / 2).toBeCloseTo(300, 6);
    expect(s.layer("cam/target").kind).toBe("rect");
  });

  test("simultaneous animated focus, zoom, and rotate keep focus pinned to stage center", () => {
    const s = scene({ size: [400, 200], duration: 1 }, (scope) =>
      scope.camera(
        "cam",
        {
          focus: keyframes(time, [0, [100, 50], easing.inOut], [1, [300, 150]]),
          zoom: keyframes(time, [0, 1, easing.out], [1, 2.5]),
          rotate: keyframes(time, [0, 0, easing.linear], [1, 30]),
        },
        (c) => ({
          marker: c.rect("marker", {
            size: [10, 10],
            offset: keyframes(
              time,
              [0, [100, 50], easing.inOut],
              [1, [300, 150]],
            ),
          }),
        }),
      ),
    );

    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const f = at(s, t);
      const b = f.bounds(s.refs.marker)!;
      expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(200, 4);
      expect((b.min[1] + b.max[1]) / 2).toBeCloseTo(100, 4);
    }

    expect(emitSvg(s).report.ok).toBe(true);
    expect(emitLottie(s).report.ok).toBe(true);
  });

  test("composes with box, stack, and connect inside camera space", () => {
    const s = scene({ size: [500, 300] }, (scope) =>
      scope.camera("cam", { focus: [200, 100], zoom: 1.5 }, (c) => {
        const a = c.box("a", {
          label: "Node A",
          offset: [120, 100],
          fill: "#1e293b",
          labelFill: "#f8fafc",
        });
        const b = c.box("b", {
          label: "Node B",
          offset: [280, 100],
          fill: "#1e293b",
          labelFill: "#f8fafc",
        });
        const link = c.connect("link", a, b);
        return { a, b, link };
      }),
    );

    const f = at(s, 0);
    const ba = f.bounds(s.refs.a.box)!;
    const bb = f.bounds(s.refs.b.box)!;
    const bl = f.bounds(s.refs.link.line)!;
    const be = f.bounds(s.refs.link.arrowEnd!)!;
    expect(bl.min[0]).toBeCloseTo(ba.max[0], 4);
    expect(be.max[0]).toBeCloseTo(bb.min[0], 4);
    expect(emitSvg(s).report.ok).toBe(true);
    expect(emitLottie(s).report.ok).toBe(true);
  });

  test("rejects non-positive zoom and viewport", () => {
    expect(() =>
      scene({ size: [200, 100] }, (s) => {
        s.camera("cam", { zoom: 0 }, () => {});
      }),
    ).toThrow(SceneError);
    expect(() =>
      scene({ size: [200, 100], duration: 1 }, (s) => {
        s.camera("cam", { zoom: keyframes(time, [0, 1], [1, -1]) }, () => {});
      }),
    ).toThrow(SceneError);
    expect(() =>
      scene({ size: [200, 100] }, (s) => {
        s.camera("cam", { viewport: [0, 100] }, () => {});
      }),
    ).toThrow(SceneError);
  });
});
