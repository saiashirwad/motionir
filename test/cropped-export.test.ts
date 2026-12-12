import { expect, test } from "bun:test";
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import { easing, keyframes, path, scene, type Ease } from "motionir";
import { track } from "motionir/query";
import { ease } from "./support/reference.ts";

function clipped(timing: Ease, phase: number, duration: number) {
  return scene({ size: [280, 140], duration }, (s) => {
    const clock = s.loop("flap", { period: 2, phase });
    const wing = (y: number) =>
      path().move([-30, y]).line([0, 5]).line([30, y]).close();
    s.path("bird", {
      offset: keyframes(
        clock,
        [0, [40, 80], timing],
        [1, [240, 60], timing],
        [2, [40, 80]],
      ),
      segments: keyframes(
        clock,
        [0, wing(-30), timing],
        [1, wing(30), timing],
        [2, wing(-30)],
      ),
      fill: "#834000",
    });
  });
}

test("clipped cubic tracks reconstruct the original timing at both ends and inside a single keyframe span", () => {
  for (const timing of [easing.in, easing.out, easing.inOut]) {
    for (const duration of [0.48, 2.5]) {
      const cut = clipped(timing, 0.23, duration);
      const curve = track(cut, "bird", "offset");
      expect(curve.exact).toBe(true);
      for (const { from, to, start, end, ease: spline } of curve.segments) {
        expect(spline.kind).toBe("cubic");
        for (let i = 1; i < 100; i++) {
          const t = i / 100;
          const x = start[0] + (end[0] - start[0]) * ease(spline, t);
          expect(x).toBeCloseTo(curve.at(from + (to - from) * t)[0], 6);
        }
      }
      const svg = emitSvg(cut, { fps: 4 });
      const lottie = emitLottie(cut, { fps: 4 });
      expect(svg.report.counts.baked).toBe(0);
      expect(lottie.report.counts.baked).toBe(0);
      expect(svg.output).toBe(emitSvg(cut, { fps: 60 }).output);
      expect(lottie.output.layers[0]!.ks.p.k).toHaveLength(
        curve.segments.length + 1,
      );
    }
  }
});

test("both formats disclose sampled path morphs when a cropped overshoot cannot be normalized safely", () => {
  const cut = clipped(easing.back, 0.23, 0.65);
  for (const { report } of [emitSvg(cut), emitLottie(cut)]) {
    expect(report.notes).toContainEqual(
      expect.objectContaining({
        layer: "bird",
        property: "segments",
        feature: "easing.partial",
        handling: "baked",
      }),
    );
  }
});
