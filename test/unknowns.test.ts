import { describe, expect, test } from "bun:test";
import { cubic, easing, keyframes, linear, scene, time } from "motionir";
import {
  apart,
  gap,
  inside,
  legible,
  onStage,
  prop,
  speedLimit,
} from "motionir/expr";
import { check, prove, type Outcome } from "motionir/prove";
import { at } from "motionir/query";

const outcomeOf = (
  target: ReturnType<typeof scene>,
  item: ReturnType<typeof check>,
  options?: Parameters<typeof prove>[2],
): Outcome => prove(target, [item], options).outcomes[0]!;

describe("realistic UI corpus proves without unknowns", () => {
  test("all eight H2 realistic UI scenes prove pass", () => {
    const cases: Array<{
      readonly name: string;
      readonly s: ReturnType<typeof scene>;
      readonly chk: ReturnType<typeof check>;
    }> = [];

    {
      const s = scene({ size: [400, 200], duration: 2 }, (b) => {
        const tab = b.choice("tab", ["a", "b"], {
          transition: 0.35,
          ease: easing.back,
        });
        const pill = b.rect("pill", {
          size: [60, 32],
          offset: tab.match({ a: [170, 100], b: [230, 100] }),
          fill: "#2563eb",
        });
        return { tab, pill };
      });
      cases.push({
        name: "easing.back on choice with stage margin",
        s,
        chk: check("pill stays on stage", onStage(s.refs.pill)),
      });
    }

    {
      const s = scene({ size: [400, 200], duration: 2 }, (b) => {
        const open = b.choice("open", ["no", "yes"], {
          transition: 0.35,
          ease: cubic(0.2, 0.8, 0.2, 1),
        });
        const bg = b.rect("bg", {
          size: [200, 48],
          offset: open.match({ no: [200, 60], yes: [200, 140] }),
          fill: "#1e293b",
        });
        const label = b.text("label", {
          content: "Notification",
          offset: open.match({ no: [200, 60], yes: [200, 140] }),
          fontSize: 14,
          fill: "#ffffff",
        });
        return { open, bg, label };
      });
      cases.push({
        name: "sibling bg and label driven by same choice",
        s,
        chk: check("label stays inside bg", inside(s.refs.label, s.refs.bg)),
      });
    }

    {
      const s = scene({ size: [300, 120], duration: 2 }, (b) => {
        const status = b.choice("status", ["info", "warn", "error"], {
          transition: 0.3,
          ease: cubic(0.2, 0.8, 0.2, 1),
        });
        const badge = b.rect("badge", {
          size: [140, 36],
          offset: [150, 60],
          fill: status.match({
            info: "#1e3a8a",
            warn: "#78350f",
            error: "#7f1d1d",
          }),
        });
        const label = b.text("label", {
          content: status.match({ info: "Info", warn: "Warn", error: "Error" }),
          offset: [150, 60],
          fontSize: 14,
          fill: "#ffffff",
        });
        return { status, badge, label };
      });
      cases.push({
        name: "3-state dark badge crossfade",
        s,
        chk: check(
          "label legible on badge",
          legible({ layers: [s.refs.label], background: s.refs.badge }),
        ),
      });
    }

    {
      const s = scene({ size: [360, 260], duration: 2 }, (b) => {
        const expanded = b.choice("expanded", ["no", "yes"], {
          transition: 0.35,
          ease: cubic(0.2, 0.8, 0.2, 1),
        });
        const header = b.rect("header", {
          size: [300, 44],
          offset: expanded.match({ no: [180, 60], yes: [180, 100] }),
          fill: "#1e293b",
        });
        const body = b.rect("body", {
          size: [300, 80],
          offset: expanded.match({ no: [180, 140], yes: [180, 180] }),
          fill: "#334155",
        });
        return { expanded, header, body };
      });
      cases.push({
        name: "two siblings shifting together on choice",
        s,
        chk: check(
          "header & body keep 8px gap",
          gap(s.refs.header, s.refs.body).ge(8),
        ),
      });
    }

    {
      const s = scene({ size: [360, 140], duration: 2 }, (b) => {
        const state = b.choice("state", ["idle", "loading", "done"], {
          transition: 0.3,
          ease: cubic(0.2, 0.8, 0.2, 1),
        });
        const surface = b.rect("surface", {
          size: state.match({
            idle: [160, 48],
            loading: [48, 48],
            done: [160, 48],
          }),
          offset: [180, 70],
          radius: 24,
          fill: "#1e3a8a",
        });
        const clip = b.clip(
          "clip",
          {
            size: state.match({
              idle: [160, 48],
              loading: [48, 48],
              done: [160, 48],
            }),
            offset: [180, 70],
            radius: 24,
          },
          (c) => {
            const label = c.text("label", {
              content: state.match({
                idle: "Submit",
                loading: "",
                done: "Saved",
              }),
              visible: state.is("idle", "done"),
              fontSize: 16,
              fill: "#ffffff",
            });
            return { label };
          },
        );
        return { state, surface, clip };
      });
      cases.push({
        name: "clipped label inside morphing pill",
        s,
        chk: check(
          "label stays inside surface",
          inside(s.refs.clip.label, s.refs.surface),
        ),
      });
    }

    {
      const s = scene({ size: [360, 120], duration: 2 }, (b) => {
        const vol = b.range("vol", { min: 0, max: 100, initial: 50 });
        const thumb = b.ellipse("thumb", {
          size: [20, 20],
          offset: keyframes(vol, [0, [60, 60]], [100, [300, 60]]),
          fill: "#38bdf8",
        });
        return { vol, thumb };
      });
      cases.push({
        name: "linear range-driven thumb with speedLimit",
        s,
        chk: check("thumb speed limit", speedLimit(s.refs.thumb, { max: 500 })),
      });
    }

    {
      const s = scene({ size: [360, 200], duration: 2 }, (b) => {
        const hover = b.choice("hover", ["off", "on"], {
          transition: 0.25,
          ease: cubic(0.2, 0.8, 0.2, 1),
        });
        const card = b.rect("card", {
          size: [160, 80],
          offset: hover.match({ off: [180, 100], on: [180, 92] }),
          scale: hover.match({ off: [1, 1], on: [1.05, 1.05] }),
          fill: "#1e293b",
        });
        return { hover, card };
      });
      cases.push({
        name: "hover lift offset and scale on same choice",
        s,
        chk: check("card on stage", onStage(s.refs.card)),
      });
    }

    {
      const s = scene({ size: [360, 120], duration: 2 }, (b) => {
        const pct = b.range("pct", { min: 0, max: 100, initial: 50 });
        const track = b.rect("track", {
          size: [240, 12],
          offset: [180, 60],
          fill: "#334155",
        });
        const fill = b.rect("fill", {
          size: keyframes(pct, [0, [0, 12]], [100, [240, 12]]),
          offset: keyframes(pct, [0, [60, 60]], [100, [180, 60]]),
          fill: "#38bdf8",
        });
        return { pct, track, fill };
      });
      cases.push({
        name: "range-driven progress bar flush inside track",
        s,
        chk: check("fill inside track", inside(s.refs.fill, s.refs.track)),
      });
    }

    const results = cases.map(({ name, s, chk }) => ({
      name,
      status: outcomeOf(s, chk).status,
    }));
    expect(results).toEqual(
      cases.map(({ name }) => ({ name, status: "pass" })),
    );
  });

  test("three-state correlated siblings and contracting overshoot cubics prove pass", () => {
    const stacked = scene({ size: [360, 320], duration: 2 }, (b) => {
      const tab = b.choice("tab", ["a", "b", "c"], {
        transition: 0.35,
        ease: easing.back,
      });
      const header = b.rect("header", {
        size: [280, 40],
        offset: tab.match({ a: [180, 60], b: [180, 100], c: [180, 140] }),
      });
      const body = b.rect("body", {
        size: [280, 60],
        offset: tab.match({ a: [180, 120], b: [180, 160], c: [180, 200] }),
      });
      return { tab, header, body };
    });
    expect(
      outcomeOf(
        stacked,
        check("keep gap", gap(stacked.refs.header, stacked.refs.body).ge(8)),
      ).status,
    ).toBe("pass");
    expect(
      outcomeOf(
        stacked,
        check("apart", apart(stacked.refs.header, stacked.refs.body)),
      ).status,
    ).toBe("pass");

    const tightBack = scene({ size: [400, 200], duration: 1 }, (b) => {
      const side = b.choice("side", ["left", "right"], {
        transition: 0.5,
        ease: easing.back,
      });
      const dot = b.rect("dot", {
        size: [20, 20],
        offset: side.match({ left: [20, 100], right: [380, 100] }),
      });
      return { side, dot };
    });
    const failed = outcomeOf(
      tightBack,
      check("dot on stage", onStage(tightBack.refs.dot)),
    );
    expect(failed.status).toBe("fail");
    if (failed.status === "fail") {
      expect(
        at(tightBack, failed.counterexample.trace).holds(
          onStage(tightBack.refs.dot),
        ),
      ).toBe(false);
    }
  });

  test("every unknown outcome names at least one actionable cause", () => {
    const gradProp = scene({ size: [400, 200], duration: 1 }, (b) => ({
      bg: b.rect("bg", {
        size: [400, 200],
        offset: [200, 100],
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, "#000000"],
            [1, "#ff0000"],
          ],
        ),
      }),
    }));
    const gradOut = outcomeOf(
      gradProp,
      check("fill.r <= 0.1", prop(gradProp.refs.bg, "fill.r").le(0.1)),
    );
    expect(gradOut.status).toBe("unknown");
    if (gradOut.status === "unknown") {
      expect(gradOut.reason.causes.length).toBeGreaterThan(0);
      expect(gradOut.reason.causes).toContainEqual({
        kind: "property",
        layer: "bg",
        property: "fill",
      });
    }

    const divergent = scene({ size: [400, 200], duration: 1 }, (b) => {
      const mode = b.choice("mode", ["a", "b"], {
        transition: 0.5,
        ease: cubic(0.3, -0.5, 0.6, 1),
      });
      const box = b.rect("box", {
        size: [20, 20],
        offset: mode.match({ a: [100, 100], b: [300, 100] }),
      });
      return { mode, box };
    });
    const divOut = outcomeOf(
      divergent,
      check("on stage", onStage(divergent.refs.box)),
    );
    expect(divOut.status).toBe("unknown");
    if (divOut.status === "unknown") {
      expect(divOut.reason.limit).toBe("overlap");
      expect(divOut.reason.causes.length).toBeGreaterThan(0);
    }

    const stopped = scene({ size: [200, 100], duration: 1 }, (b) => ({
      box: b.rect("box", {
        size: [20, 20],
        offset: keyframes(time, [0, [40, 50]], [1, [160, 50]]),
      }),
    }));
    const stopOut = outcomeOf(
      stopped,
      check("on stage", onStage(stopped.refs.box)),
      { stop: () => true },
    );
    expect(stopOut.status).toBe("unknown");
    if (stopOut.status === "unknown") {
      expect(stopOut.reason.limit).toBe("stopped");
      expect(stopOut.reason.causes.length).toBeGreaterThan(0);
    }

    const manyLayers = scene({ size: [400, 200], duration: 1 }, (b) => {
      const m = b.choice("m", ["a", "b"], { transition: 0.5 });
      for (let i = 0; i < 6; i++) {
        b.rect(`bg${i}`, {
          size: [400, 200],
          offset: [200, 100],
          opacity: m.match({ a: 0, b: 1 }),
          fill: "#111111",
        });
      }
      const label = b.text("label", {
        content: "Text",
        offset: [200, 100],
        fontSize: 16,
        fill: "#ffffff",
      });
      return { m, label };
    });
    const manyOut = outcomeOf(
      manyLayers,
      check("legible", legible({ layers: [manyLayers.refs.label] })),
      { stop: () => true },
    );
    expect(manyOut.status).toBe("unknown");
    if (manyOut.status === "unknown") {
      expect(manyOut.reason.causes.length).toBeGreaterThan(0);
    }
  });
});
