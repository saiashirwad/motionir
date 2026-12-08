import { describe, expect, test } from "bun:test";
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import { prove } from "motionir/prove";
import { decodeIR } from "motionir/schema";
import { showcase } from "../examples/showcase/index.ts";

describe("10-animation showcase", () => {
  for (const entry of showcase) {
    test(`${entry.id}: proves checks, round-trips IR, and emits valid SVG + Lottie`, () => {
      const report = prove(entry.scene, entry.checks);
      expect(report.ok, `${entry.id} prove ok`).toBe(true);
      expect(report.proved, `${entry.id} proved`).toBe(true);

      const roundTripped = decodeIR(JSON.parse(JSON.stringify(entry.scene.ir)));
      expect(roundTripped).toEqual(entry.scene.ir);

      const opts = {
        ...(entry.params === undefined ? {} : { params: entry.params }),
        ...(entry.events === undefined ? {} : { events: entry.events }),
        strict: true,
      };

      const svg = emitSvg(entry.scene, opts);
      expect(svg.report.ok).toBe(true);
      expect(svg.output.startsWith("<svg ")).toBe(true);
      expect(svg.output.endsWith("</svg>")).toBe(true);
      expect(svg.output).not.toContain("NaN");
      expect(svg.output).not.toContain("Infinity");

      const lottie = emitLottie(entry.scene, { ...opts, fps: 60 });
      expect(lottie.report.ok).toBe(true);
      const serialized = JSON.stringify(lottie.output);
      expect(serialized).not.toContain("NaN");
      expect(serialized).not.toContain("Infinity");
      expect(lottie.output.layers.length).toBeGreaterThan(0);
    });
  }
});
