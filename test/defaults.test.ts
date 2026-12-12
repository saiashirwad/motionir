import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { decodeIR, SceneSchema } from "@motionir/effect/schema";
import { keyframes, scene, time } from "motionir";
import { apart, readableSize } from "motionir/expr";
import { check, defaultChecks, runChecks } from "motionir/check";

describe("defaultChecks", () => {
  test("clean scene passes automatically with zero authored checks", () => {
    const s = scene({ size: [400, 200] }, (scope) => {
      scope.rect("bg", {
        size: [400, 200],
        offset: [200, 100],
        fill: "#0f172a",
      });
      scope.text("title", {
        content: "Pipeline",
        offset: [200, 44],
        fontSize: 18,
        weight: 700,
        fill: "#f8fafc",
      });
      scope.box("node", {
        label: "Worker",
        offset: [200, 120],
        fill: "#1e293b",
        labelFill: "#f8fafc",
      });
    });

    expect(s.checks.length).toBe(5);
    expect(s.checks.every((c) => c.source === undefined)).toBe(true);
    const report = runChecks(s);
    expect(report.ok).toBe(true);
    expect(report.fail).toBe(0);
    expect(runChecks(s.ir).ok).toBe(true);
  });

  test("explicit empty checks and custom checks are preserved without forcing defaults", () => {
    const optedOut = scene(
      { size: [200, 100] },
      (scope) => {
        scope.rect("off", { size: [60, 60], offset: [-10, 50], fill: "#fff" });
      },
      [],
    );
    expect(optedOut.checks).toEqual([]);
    expect(runChecks(optedOut).outcomes).toEqual([]);

    const withDefaults = scene({ size: [200, 100] }, (scope) => {
      scope.rect("off", { size: [60, 60], offset: [-10, 50], fill: "#fff" });
    });
    expect(runChecks(withDefaults).ok).toBe(false);
    expect(runChecks(withDefaults, []).outcomes).toEqual([]);

    const composed = scene(
      { size: [300, 150] },
      (scope) => {
        scope.rect("bg", {
          size: [300, 150],
          offset: [150, 75],
          fill: "#0f172a",
        });
        const a = scope.rect("a", {
          size: [40, 40],
          offset: [100, 75],
          fill: "#38bdf8",
        });
        const b = scope.rect("b", {
          size: [40, 40],
          offset: [200, 75],
          fill: "#f43f5e",
        });
        return { a, b };
      },
      ({ a, b }, s) => [
        ...defaultChecks(s),
        check("shapes apart", apart(a, b)),
      ],
    );
    expect(composed.checks.map((c) => c.label)).toContain(
      "Layers stay on stage",
    );
    expect(composed.checks.map((c) => c.label)).toContain("shapes apart");
    expect(runChecks(composed).ok).toBe(true);
  });

  test("text non-overlap catches colliding text and respects allowOverlap", () => {
    const overlapping = scene({ size: [300, 120] }, (scope) => {
      scope.rect("bg", {
        size: [300, 120],
        offset: [150, 60],
        fill: "#0f172a",
      });
      scope.text("a", { content: "Alpha", offset: [150, 60], fill: "#f8fafc" });
      scope.text("b", { content: "Beta", offset: [155, 60], fill: "#f8fafc" });
    });
    const failed = runChecks(overlapping).outcomes.filter(
      (o) => o.status === "fail",
    );
    expect(failed.map((o) => o.label)).toEqual(["Text layers do not overlap"]);

    const allowed = scene({ size: [300, 120] }, (scope) => {
      scope.rect("bg", {
        size: [300, 120],
        offset: [150, 60],
        fill: "#0f172a",
      });
      scope.text("a", {
        content: "Alpha",
        offset: [150, 60],
        fill: "#f8fafc",
        allowOverlap: true,
      });
      scope.text("b", { content: "Beta", offset: [155, 60], fill: "#f8fafc" });
    });
    expect(runChecks(allowed).ok).toBe(true);
  });

  test("legibility and readableSize catch bad text and respect decorative", () => {
    const lowContrastAndTiny = scene({ size: [300, 120] }, (scope) => {
      scope.rect("bg", {
        size: [300, 120],
        offset: [150, 60],
        fill: "#1e293b",
      });
      scope.text("muted", {
        content: "Hard to read",
        offset: [150, 60],
        fontSize: 9,
        fill: "#334155",
      });
    });
    const report = runChecks(lowContrastAndTiny);
    expect(report.ok).toBe(false);
    const byLabel = Object.fromEntries(
      report.outcomes.map((o) => [
        o.label,
        { status: o.status, severity: o.severity },
      ]),
    );
    expect(byLabel["Text is legible"]).toEqual({
      status: "fail",
      severity: "error",
    });
    expect(byLabel["Text is at least 12px"]).toEqual({
      status: "fail",
      severity: "warning",
    });

    const tinyOnly = scene({ size: [300, 120] }, (scope) => {
      scope.rect("bg", {
        size: [300, 120],
        offset: [150, 60],
        fill: "#0f172a",
      });
      scope.text("small", {
        content: "Small caption",
        offset: [150, 60],
        fontSize: 10,
        fill: "#f8fafc",
      });
    });
    const tinyReport = runChecks(tinyOnly);
    expect(tinyReport.ok).toBe(true);
    expect(tinyReport.fail).toBe(1);

    const decorative = scene({ size: [300, 120] }, (scope) => {
      scope.rect("bg", {
        size: [300, 120],
        offset: [150, 60],
        fill: "#1e293b",
      });
      scope.text("watermark", {
        content: "BG",
        offset: [150, 60],
        fontSize: 9,
        fill: "#334155",
        decorative: true,
      });
    });
    expect(runChecks(decorative).ok).toBe(true);
    expect(runChecks(decorative).fail).toBe(0);
  });

  test("container fit catches overflowing box labels and skips rotated pairs", () => {
    const overflow = scene({ size: [360, 140] }, (scope) => {
      scope.rect("bg", {
        size: [360, 140],
        offset: [180, 70],
        fill: "#0f172a",
      });
      scope.box("card", {
        size: [80, 40],
        offset: [180, 70],
        fill: "#1e293b",
        labelFill: "#f8fafc",
        label: "Way Too Long Label",
      });
    });
    const failed = runChecks(overflow).outcomes.filter(
      (o) => o.status === "fail",
    );
    expect(failed.map((o) => o.label)).toEqual([
      "Text fits inside its container",
    ]);

    const rotated = scene({ size: [360, 140] }, (scope) => {
      scope.rect("bg", {
        size: [360, 140],
        offset: [180, 70],
        fill: "#0f172a",
      });
      scope.group("tilted", { offset: [180, 70] }, (g) => {
        g.rect("box", { size: [120, 40], fill: "#1e293b" });
        g.text("label", { content: "Hi", fill: "#f8fafc", rotate: 15 });
      });
    });
    expect(runChecks(rotated).ok).toBe(true);
  });

  test("stage bounds catches off-stage layers and respects bleed and clipped camera", () => {
    const offStage = scene({ size: [300, 150], duration: 1 }, (scope) => {
      scope.rect("dot", {
        size: [20, 20],
        offset: keyframes(time, [0, [50, 75]], [1, [310, 75]]),
        fill: "#38bdf8",
      });
    });
    expect(
      runChecks(offStage).outcomes.map((o) => [o.label, o.status]),
    ).toEqual([["Layers stay on stage", "fail"]]);

    const bleeding = scene({ size: [300, 150] }, (scope) => {
      scope.group("wrap", (g) => {
        g.rect("glow", {
          size: [400, 200],
          offset: [150, 75],
          fill: "#0f172a",
          bleed: true,
        });
        g.rect("inside", {
          size: [40, 40],
          offset: [150, 75],
          fill: "#38bdf8",
        });
      });
    });
    expect(runChecks(bleeding).ok).toBe(true);

    const clipped = scene({ size: [300, 150] }, (scope) => {
      scope.group(
        "viewport",
        { offset: [150, 75], clip: { shape: "rect", size: [300, 150] } },
        (world) => {
          world.rect("wide", {
            size: [500, 200],
            fill: "#1e293b",
          });
        },
      );
    });
    expect(runChecks(clipped).ok).toBe(true);
  });

  test("opt-out flags and readableSize layers round-trip through Effect schemas", () => {
    const s = scene(
      { size: [300, 150] },
      (scope) => {
        scope.rect("bg", {
          size: [360, 180],
          offset: [150, 75],
          fill: "#0f172a",
          bleed: true,
        });
        scope.text("note", {
          content: "Note",
          offset: [150, 75],
          fill: "#f8fafc",
          allowOverlap: true,
          decorative: true,
        });
      },
      (_, base) => [
        check("size", readableSize({ min: 14, layers: [base.layer("note")] })),
      ],
    );

    const json = JSON.parse(JSON.stringify(s.ir));
    const decodedIR = Effect.runSync(decodeIR(json));
    expect(decodedIR.layers.bg).toEqual({ kind: "rect", bleed: true });
    expect(decodedIR.layers.note).toMatchObject({
      kind: "text",
      allowOverlap: true,
      decorative: true,
    });

    const roundTripped = Schema.decodeUnknownSync(SceneSchema)(
      JSON.parse(
        JSON.stringify({
          ir: s.ir,
          refs: {},
          sources: s.sources,
          checks: s.checks,
        }),
      ),
    );
    expect(roundTripped.checks[0]!.holds).toMatchObject({
      kind: "readableSize",
      min: 14,
      layers: ["note"],
    });
  });
});
