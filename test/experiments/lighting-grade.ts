import { expect, test } from "bun:test";
import { review } from "./lighting-run.ts";
import type { Lighting } from "./lighting.ts";

const edits: Record<string, Lighting> = {
  draft: [2.15, 4.55, 0.14, 0.24],
  frames: [1.61, 4.98, 0.05, 0.25],
  feedback: [1.625, 5.02, 0.05, 0.16],
};

test("replay independent lighting edits between the review frames", async () => {
  for (const [width, offset] of [
    [640, 0.007],
    [480, 0.017],
  ] as const) {
    const times = Array.from({ length: 350 }, (_, i) => i / 50 + offset);
    const scores = [];
    for (const [name, edit] of Object.entries(edits)) {
      const [enter, exit, wing, tail] = edit;
      expect(enter >= 1.25 && enter <= 2.2 && exit >= 4.45 && exit <= 5.4).toBe(
        true,
      );
      expect(
        wing >= 0.05 &&
          wing <= 0.2 &&
          tail >= wing + 0.04 - 1e-10 &&
          tail <= 0.34,
      ).toBe(true);
      const { rows } = await review(edit, width, times);
      const worst = rows.reduce((a, b) => (a.fraction > b.fraction ? a : b));
      const mean = rows.reduce((sum, v) => sum + v.fraction, 0) / rows.length;
      scores.push({ width, name, time: worst.t, peak: worst.fraction, mean });
    }
    console.table(scores);
    const [draft, ...revisions] = scores;
    for (const revision of revisions) {
      expect(revision.peak).toBeLessThan(draft!.peak);
      expect(revision.mean).toBeLessThan(draft!.mean);
    }
  }
}, 60000);
