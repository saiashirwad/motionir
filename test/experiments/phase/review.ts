import { test, expect } from "bun:test";
import { emit as svg } from "@motionir/svg";
import { emit as lottie } from "@motionir/lottie";
import { phase } from "../../../examples/phase.ts";
import { compareTargets } from "../../support/chrome.ts";
import { sampleRate, soundtrack } from "./sound.ts";

test("render the full stereo loop with headroom", () => {
  const channels = soundtrack(phase);
  for (const channel of channels) {
    expect(channel.length).toBe(sampleRate * 24);
    const peak = channel.reduce(
      (max, value) => Math.max(max, Math.abs(value)),
      0,
    );
    expect(peak).toBeGreaterThan(0.2);
    expect(peak).toBeLessThan(0.95);
    expect(Math.abs(channel[0]! - channel.at(-1)!)).toBeLessThan(0.015);
  }
});

test("compare ribbons and impact rings in the silent vector exports", async () => {
  const fps = 60;
  const a = svg(phase, { fps }),
    b = lottie(phase, { fps });
  for (const result of [a, b]) expect(result.report.ok).toBe(true);
  const rows = [];
  for (const time of [0, 2.04, 4, 6.05, 11.97, 17.75, 23.94]) {
    const diff = await compareTargets({
      ir: phase.ir,
      trace: { time, params: {} },
      svg: a.output,
      lottie: b.output,
      fps,
      threshold: 16,
      maxMae: 1,
      maxDiffFraction: 0.006,
    });
    rows.push({
      time,
      svg: diff.svg.diffFraction,
      lottie: diff.lottie.diffFraction,
      mae: Math.max(diff.svg.mae, diff.lottie.mae),
    });
  }
  console.table(rows);
  for (const row of rows) {
    expect(row.mae).toBeLessThanOrEqual(1);
    expect(Math.max(row.svg, row.lottie)).toBeLessThanOrEqual(0.006);
  }
}, 60000);
