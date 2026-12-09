import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sceneModule } from "@motionir/effect/schema";
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import {
  conic,
  easing,
  keyframes,
  linear,
  radial,
  scene,
  time,
  type Scene,
} from "motionir";
import { chrome, compareTargets, type TargetMetric } from "./support/chrome.ts";

const fps = 60;
const channelThreshold = 16;

interface TraceCase {
  readonly label: string;
  readonly params: Readonly<Record<string, string | number>>;
  readonly times: ReadonlyArray<number>;
  readonly maxMae: number;
  readonly maxDiffFraction: number;
}

const examplesDir = join(import.meta.dir, "..", "examples");
const examples = await Promise.all(
  readdirSync(examplesDir)
    .filter((file) => file.endsWith(".ts"))
    .sort()
    .map(async (file) => {
      const { scenes } = sceneModule(await import(join(examplesDir, file)));
      const [found] = Object.values(scenes);
      if (found === undefined) throw new Error(`${file} exports no scene`);
      return { name: file.slice(0, -3), scene: found };
    }),
);

function casesOf(target: Scene): ReadonlyArray<TraceCase> {
  const { ir } = target;
  const altParams: Record<string, string | number> = {};
  for (const [id, param] of Object.entries(ir.params))
    altParams[id] = param.kind === "choice" ? param.values.at(-1)! : param.max;
  const out: TraceCase[] = [
    {
      label: "default",
      params: {},
      times: [0, ir.duration * 0.5, ir.duration * 0.9],
      maxMae: 1.0,
      maxDiffFraction: 0.006,
    },
    {
      label: "alt",
      params: altParams,
      times: [ir.duration * 0.5],
      maxMae: 1.0,
      maxDiffFraction: 0.006,
    },
  ];
  return out;
}

describe("target pixel fidelity against canvas", () => {
  test.skipIf(chrome === undefined)(
    "SVG and Lottie match Canvas across every example, time and input state",
    async () => {
      const failures: string[] = [];
      let diffDir: string | undefined;
      const record = (
        name: string,
        label: string,
        target: "svg" | "lottie",
        metric: TargetMetric,
        spec: TraceCase,
        time: number,
      ) => {
        if (
          metric.mae <= spec.maxMae &&
          metric.diffFraction <= spec.maxDiffFraction
        )
          return;
        diffDir ??= mkdtempSync(join(tmpdir(), "motionir-fidelity-diff-"));
        const file = join(
          diffDir,
          `${name}-${label}-${target}-t${Number(time.toFixed(2))}.png`,
        );
        if (metric.diffPng !== undefined)
          writeFileSync(file, Buffer.from(metric.diffPng, "base64"));
        failures.push(
          `${name} [${label} t=${Number(time.toFixed(2))}s] ${target}: mae=${metric.mae.toFixed(2)} (max ${spec.maxMae}), diff=${(metric.diffFraction * 100).toFixed(2)}% (max ${(spec.maxDiffFraction * 100).toFixed(1)}%), maxChannel=${metric.max} -> ${file}`,
        );
      };

      for (const { name, scene: target } of examples) {
        for (const spec of casesOf(target)) {
          const svg = emitSvg(target, {
            params: spec.params,
            idPrefix: `${name}-${spec.label}`,
            fps,
          });
          const lottie = emitLottie(target, {
            params: spec.params,
            fps,
          });
          expect(svg.report.ok).toBe(true);
          expect(lottie.report.ok).toBe(true);
          for (const time of spec.times) {
            const compared = await compareTargets({
              ir: target.ir,
              trace: { time, params: spec.params },
              svg: svg.output,
              lottie: lottie.output,
              fps,
              threshold: channelThreshold,
              maxMae: spec.maxMae,
              maxDiffFraction: spec.maxDiffFraction,
            });
            record(name, spec.label, "svg", compared.svg, spec, time);
            record(name, spec.label, "lottie", compared.lottie, spec, time);
          }
        }
      }
      expect(failures).toEqual([]);
    },
    60000,
  );

  test.skipIf(chrome === undefined)(
    "a deliberate target mismatch reports metrics and produces a diff PNG",
    async () => {
      const tiny = scene({ size: [80, 40], duration: 1 }, (s) => {
        s.rect("bg", { size: [80, 40], offset: [40, 20], fill: "#111111" });
        s.rect("dot", { size: [24, 24], offset: [40, 20], fill: "#22c55e" });
      });
      const altered = scene({ size: [80, 40], duration: 1 }, (s) => {
        s.rect("bg", { size: [80, 40], offset: [40, 20], fill: "#111111" });
        s.rect("dot", { size: [24, 24], offset: [40, 20], fill: "#ef4444" });
      });
      const svg = emitSvg(altered, { fps }).output;
      const lottie = emitLottie(tiny, { fps }).output;
      const compared = await compareTargets({
        ir: tiny.ir,
        trace: { time: 0, params: {} },
        svg,
        lottie,
        fps,
        threshold: channelThreshold,
        maxMae: 1.5,
        maxDiffFraction: 0.01,
      });
      expect(compared.svg.diffFraction).toBeGreaterThan(0.1);
      expect(compared.svg.diffPng).toBeDefined();
      expect(compared.lottie.diffFraction).toBeLessThanOrEqual(0.01);
    },
  );

  test.skipIf(chrome === undefined)(
    "SVG, Lottie and Canvas agree on animated text, isolated group/clip opacity, animated-size radial gradients, and pill radii",
    async () => {
      const cases: ReadonlyArray<{
        readonly name: string;
        readonly scene: Scene;
        readonly time: number;
      }> = [
        {
          name: "animated-text-pretty",
          scene: scene({ size: [240, 100], duration: 1 }, (s) => {
            s.rect("bg", {
              size: [240, 100],
              offset: [120, 50],
              fill: "#111111",
            });
            s.text("t", {
              content: keyframes(
                time,
                [0, "FIRST", easing.step],
                [0.5, "SECOND"],
              ),
              offset: [120, 50],
              fontSize: 24,
              weight: 700,
              fill: "#ffffff",
            });
          }),
          time: 0.75,
        },
        {
          name: "group-opacity-isolation",
          scene: scene({ size: [200, 120], duration: 1 }, (s) => {
            s.rect("stage", {
              size: [200, 120],
              offset: [100, 60],
              fill: "#ffffff",
            });
            s.group("card", { offset: [100, 60], opacity: 0.5 }, (g) => {
              g.rect("bg", { size: [160, 80], fill: "#000000" });
              g.rect("fg", { size: [120, 40], fill: "#ffffff" });
            });
          }),
          time: 0.5,
        },
        {
          name: "clip-opacity-isolation",
          scene: scene({ size: [200, 120], duration: 1 }, (s) => {
            s.rect("stage", {
              size: [200, 120],
              offset: [100, 60],
              fill: "#ffffff",
            });
            s.group(
              "card",
              { offset: [100, 60], opacity: 0.5, clip: { size: [160, 80] } },
              (g) => {
                g.rect("bg", { size: [160, 80], fill: "#000000" });
                g.rect("fg", { size: [120, 40], fill: "#ffffff" });
              },
            );
          }),
          time: 0.5,
        },
        {
          name: "animated-size-radial-gradient",
          scene: scene({ size: [300, 120], duration: 1 }, (s) => {
            s.rect("bg", {
              size: [300, 120],
              offset: [150, 60],
              fill: "#000000",
            });
            s.rect("r", {
              size: keyframes(time, [0, [100, 80]], [1, [280, 80]]),
              offset: [150, 60],
              fill: radial([0.5, 0.5], 0.5, [
                [0, "#ffffff"],
                [1, "#0000ff"],
              ]),
            });
          }),
          time: 0.8,
        },
        {
          name: "pill-rect-clamped-radius",
          scene: scene({ size: [200, 100], duration: 1 }, (s) => {
            s.rect("bg", {
              size: [200, 100],
              offset: [100, 50],
              fill: "#111111",
            });
            s.rect("pill", {
              size: [120, 40],
              radius: 100,
              offset: [100, 50],
              fill: "#22c55e",
            });
          }),
          time: 0.5,
        },
      ];

      for (const item of cases) {
        const svg = emitSvg(item.scene, { fps, idPrefix: item.name });
        const lottie = emitLottie(item.scene, { fps });
        expect(svg.report.ok, `${item.name} svg ok`).toBe(true);
        expect(lottie.report.ok, `${item.name} lottie ok`).toBe(true);
        const compared = await compareTargets({
          ir: item.scene.ir,
          trace: { time: item.time, params: {} },
          svg: svg.output,
          lottie: lottie.output,
          fps,
          threshold: channelThreshold,
          maxMae: 0.5,
          maxDiffFraction: 0.005,
        });
        expect(compared.svg.mae, `${item.name} svg mae`).toBeLessThanOrEqual(
          0.5,
        );
        expect(
          compared.svg.diffFraction,
          `${item.name} svg diff`,
        ).toBeLessThanOrEqual(0.005);
        expect(
          compared.lottie.mae,
          `${item.name} lottie mae`,
        ).toBeLessThanOrEqual(0.5);
        expect(
          compared.lottie.diffFraction,
          `${item.name} lottie diff`,
        ).toBeLessThanOrEqual(0.005);
      }

      const conicScene = scene({ size: [200, 200], duration: 1 }, (s) => {
        s.rect("wheel", {
          size: [160, 160],
          offset: [100, 100],
          fill: conic([0.5, 0.5], 0, [
            [0, "#ff0000"],
            [0.5, "#00ff00"],
            [1, "#0000ff"],
          ]),
        });
      });
      expect(emitSvg(conicScene, { fps }).report.ok).toBe(false);
      expect(emitLottie(conicScene, { fps }).report.ok).toBe(false);

      const gradTextScene = scene({ size: [260, 100], duration: 1 }, (s) => {
        s.rect("bg", { size: [260, 100], offset: [130, 50], fill: "#111111" });
        s.text("t", {
          content: "GRADIENT",
          offset: [130, 50],
          fontSize: 42,
          weight: 700,
          fill: linear(
            [0, 0],
            [1, 0],
            [
              [0, "#ff0000"],
              [1, "#00ffff"],
            ],
          ),
        });
      });
      const gradSvg = emitSvg(gradTextScene, { fps });
      const gradLottie = emitLottie(gradTextScene, { fps });
      expect(gradSvg.report.ok).toBe(true);
      expect(gradLottie.report.ok).toBe(false);
      const gradCmp = await compareTargets({
        ir: gradTextScene.ir,
        trace: { time: 0.5, params: {} },
        svg: gradSvg.output,
        lottie: gradLottie.output,
        fps,
        threshold: channelThreshold,
        maxMae: 0.5,
        maxDiffFraction: 0.005,
      });
      expect(gradCmp.svg.mae).toBeLessThanOrEqual(0.5);
      expect(gradCmp.svg.diffFraction).toBeLessThanOrEqual(0.005);
    },
    30000,
  );
});
