import { describe, expect, test } from "bun:test";
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import { easing, scene, SceneError } from "motionir";
import { onStage } from "motionir/expr";
import { check, prove } from "motionir/prove";
import { at } from "motionir/query";

describe("connect", () => {
  test("straight connector auto-picks opposing ports and attaches arrowhead", () => {
    const s = scene(
      { size: [400, 200] },
      (scope) => {
        const a = scope.rect("a", { size: [80, 40], offset: [80, 100] });
        const b = scope.rect("b", { size: [80, 40], offset: [280, 100] });
        const link = scope.connect("link", a, b, {
          stroke: { width: 2, color: "#38bdf8" },
        });
        return { a, b, link };
      },
      ({ link }) => [check("connector stays on stage", onStage(link))],
    );

    const f = at(s, 0);
    const lineBounds = f.bounds(s.refs.link.line)!;
    const arrowBounds = f.bounds(s.refs.link.arrowEnd!)!;
    expect(lineBounds.min[0]).toBeCloseTo(120, 6);
    expect(arrowBounds.max[0]).toBeCloseTo(240, 6);
    expect(arrowBounds.min[1]).toBeLessThan(100);
    expect(arrowBounds.max[1]).toBeGreaterThan(100);
    expect(s.refs.link.arrowStart).toBeUndefined();
    expect(s.refs.link.label).toBeUndefined();
    expect(prove(s).ok).toBe(true);
  });

  test("orthogonal and curved routes respect explicit sides, both arrows, and labels", () => {
    const s = scene({ size: [400, 300] }, (scope) => {
      const top = scope.box("top", {
        label: "Client",
        offset: [100, 70],
        fill: "#1e293b",
        labelFill: "#f8fafc",
      });
      const bot = scope.box("bot", {
        label: "Server",
        offset: [300, 210],
        fill: "#1e293b",
        labelFill: "#f8fafc",
      });
      const ortho = scope.connect("ortho", top, bot, {
        fromSide: "right",
        toSide: "top",
        route: "orthogonal",
        arrow: "both",
        label: "HTTP",
      });
      const curve = scope.connect("curve", bot, top, {
        fromSide: "left",
        toSide: "bottom",
        route: "curved",
        arrow: "end",
        label: { content: "ACK", offset: [0, 14], fill: "#38bdf8" },
      });
      return { top, bot, ortho, curve };
    });

    const orthoLayer = s.ir.layers[s.refs.ortho.line.id]!;
    expect(orthoLayer.kind).toBe("path");
    if (orthoLayer.kind === "path") {
      expect(orthoLayer.segments.length).toBe(3);
    }
    expect(s.refs.ortho.arrowStart).toBeDefined();
    expect(s.refs.ortho.arrowEnd).toBeDefined();
    expect(s.refs.ortho.label).toBeDefined();
    expect(at(s, 0).value(s.refs.ortho.label!, "content")).toBe("HTTP");

    const curveLayer = s.ir.layers[s.refs.curve.line.id]!;
    expect(curveLayer.kind).toBe("path");
    if (curveLayer.kind === "path") {
      expect(curveLayer.segments[1]?.kind).toBe("cubic");
    }
    expect(at(s, 0).value(s.refs.curve.label!, "content")).toBe("ACK");
  });

  test("draw option animates strokeTrim and arrowhead visibility/opacity across targets", () => {
    const s = scene({ size: [360, 160], duration: 1 }, (scope) => {
      const wireClock = scope.span("wireClock", { start: 0.2, duration: 0.6 });
      const link = scope.connect("wire", [40, 80], [320, 80], {
        route: "straight",
        arrow: "both",
        stroke: { width: 3, color: "#38bdf8", cap: "round" },
        draw: { clock: wireClock, ease: easing.inOut },
      });
      return { link };
    });

    expect(at(s, 0).value(s.refs.link.line, "strokeTrim")).toEqual([0, 0]);
    expect(at(s, 0).visible(s.refs.link.arrowStart!)).toBe(false);
    expect(at(s, 0).opacity(s.refs.link.arrowEnd!)).toBe(0);

    const midTrim = at(s, 0.5).value(s.refs.link.line, "strokeTrim");
    expect(midTrim[0]).toBe(0);
    expect(midTrim[1]).toBeCloseTo(0.5, 2);
    expect(at(s, 0.5).visible(s.refs.link.arrowStart!)).toBe(true);

    expect(at(s, 0.9).value(s.refs.link.line, "strokeTrim")).toEqual([0, 1]);
    expect(at(s, 0.9).opacity(s.refs.link.arrowEnd!)).toBe(1);

    expect(emitSvg(s).report.ok).toBe(true);
    expect(emitLottie(s).report.ok).toBe(true);
  });

  test("works inside transformed parent groups and validates inputs", () => {
    const s = scene({ size: [400, 200] }, (scope) =>
      scope.group("panel", { offset: [100, 50] }, (g) => {
        const a = g.rect("a", { size: [40, 20], offset: [0, 0] });
        const b = g.rect("b", { size: [40, 20], offset: [120, 0] });
        const link = g.connect("link", a, b, { arrow: "none" });
        return { a, b, link };
      }),
    );

    const f = at(s, 0);
    const lb = f.bounds(s.refs.link.line)!;
    expect(lb.min[0]).toBeCloseTo(120, 6);
    expect(lb.max[0]).toBeCloseTo(200, 6);

    expect(() =>
      scene({ size: [100, 100] }, (scope) => {
        scope.connect("bad", [0, 0], [50, 50], { arrowSize: 0 });
      }),
    ).toThrow(SceneError);
    expect(() =>
      scene({ size: [100, 100] }, (scope) => {
        scope.connect(
          "bad",
          { ref: "layer", id: "missing", kind: "rect" },
          [50, 50],
        );
      }),
    ).toThrow(SceneError);
  });
});
