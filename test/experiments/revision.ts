import { expect, test } from "bun:test";
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import { runChecks } from "motionir/check";
import { at } from "motionir/query";
import { directed } from "../../examples/penumbra-short.ts";
import { compareTargets } from "../support/chrome.ts";

test("the directed cut holds the composition through totality", () => {
  expect(directed.ir.duration).toBe(7);
  expect(runChecks(directed).ok).toBe(true);
  let farthest = 0;
  for (let ms = 3040; ms <= 4100; ms++) {
    const frame = at(directed, ms / 1000);
    const { min, max } = frame.bounds("flight/eye")!;
    const [x, y] = frame.value("sun/transit/moon", "offset");
    expect([x, y]).toEqual([0, 0]);
    const [cx, cy] = frame.value("sun", "offset");
    farthest = Math.max(
      farthest,
      Math.hypot((min[0] + max[0]) / 2 - cx, (min[1] + max[1]) / 2 - cy),
    );
  }
  console.log("Maximum eye distance from the moon center in pixels", farthest);
  expect(farthest).toBeLessThanOrEqual(165);
});

test("compare the seven-second edit with both vector exports", async () => {
  const fps = 60;
  const svg = emitSvg(directed, { fps });
  const lottie = emitLottie(directed, { fps });
  expect(svg.report.ok).toBe(true);
  expect(lottie.report.ok).toBe(true);
  const maxMae = 1;
  const maxDiffFraction = 0.006;
  const rows = [];
  for (const time of [
    0, 0.79, 1.56, 1.88, 2.15, 3.04, 3.56, 4.1, 4.8, 5.3, 5.73, 6.99,
  ]) {
    const metrics = await compareTargets({
      ir: directed.ir,
      svg: svg.output,
      lottie: lottie.output,
      fps,
      threshold: 16,
      maxMae,
      maxDiffFraction,
      trace: { time, params: {} },
    });
    rows.push({
      time,
      svg: metrics.svg.diffFraction,
      lottie: metrics.lottie.diffFraction,
    });
    for (const metric of [metrics.svg, metrics.lottie]) {
      expect(metric.mae).toBeLessThanOrEqual(maxMae);
      expect(metric.diffFraction).toBeLessThanOrEqual(maxDiffFraction);
    }
  }
  console.table(rows);
}, 60000);
