import { describe, expect, test } from "bun:test";
import { easing, keyframes, measureText, scene, SceneError } from "motionir";
import { apart, fits, onStage } from "motionir/expr";
import { inter, notoSansJP } from "motionir/fonts";
import { check, runChecks } from "motionir/check";
import { at } from "motionir/query";
import { requestFlow } from "../examples/request-flow.ts";

describe("box and badge", () => {
  test("box sizes automatically from glyph metrics across choice variants", () => {
    const s = scene(
      { size: [400, 200], fonts: [...inter, ...notoSansJP] },
      (scope) => {
        const locale = scope.choice("locale", ["en", "ja"]);
        const card = scope.box("card", {
          label: locale.match({ en: "Gateway", ja: "ゲートウェイ" }),
          padding: [20, 12],
          offset: [200, 100],
          fill: "#1e293b",
          labelFill: "#f8fafc",
        });
        return { locale, card };
      },
      ({ card }) => [
        check(
          "label fits with padding",
          fits(card.label, card.box, { padding: [20, 12] }),
        ),
      ],
    );

    const en = measureText("Gateway", { fontSize: 14, weight: 600 });
    const ja = measureText("ゲートウェイ", {
      fontSize: 14,
      weight: 600,
      fonts: [...inter, ...notoSansJP],
    });
    const boxSize = at(s, 0).value(s.refs.card.box, "size");
    expect(boxSize[0]).toBe(Math.ceil(Math.max(en.width, ja.width) + 40));
    expect(boxSize[1]).toBe(Math.ceil(Math.max(en.height, ja.height) + 24));
    expect(runChecks(s).ok).toBe(true);
    expect(s.layer("card/box").kind).toBe("rect");
    expect(s.layer("card/label").kind).toBe("text");
  });

  test("badge defaults to pill radius and honors minSize and explicit size", () => {
    const s = scene({ size: [300, 200] }, (scope) => {
      const pill = scope.badge("pill", {
        label: "OK",
        offset: [80, 100],
        fill: "#0284c7",
        labelFill: "#ffffff",
      });
      const wide = scope.box("wide", {
        label: "Hi",
        minSize: [140, 60],
        offset: [210, 100],
        fill: "#1e293b",
        labelFill: "#f8fafc",
      });
      return { pill, wide };
    });

    const f = at(s, 0);
    const pillSize = f.value(s.refs.pill.box, "size");
    expect(f.value(s.refs.pill.box, "radius")).toBe(pillSize[1] / 2);
    expect(f.value(s.refs.wide.box, "size")).toEqual([140, 60]);
  });

  test("rejects negative padding, negative minSize, and missing glyphs", () => {
    expect(() =>
      scene({ size: [100, 100] }, (s) => {
        s.box("bad", { label: "Hi", padding: -4 });
      }),
    ).toThrow(SceneError);
    expect(() =>
      scene({ size: [100, 100] }, (s) => {
        s.box("bad", { label: "Hi", minSize: [-1, 10] });
      }),
    ).toThrow(SceneError);
    expect(() =>
      scene({ size: [100, 100] }, (s) => {
        s.box("bad", { label: "分" });
      }),
    ).toThrow(SceneError);
  });
});

describe("stack and grid", () => {
  test("row stack spaces children evenly, aligns cross-axis, and composes child offset animation", () => {
    const s = scene({ size: [400, 200], duration: 1 }, (scope) => {
      const enter = scope.span("enter", { duration: 0.5 });
      const row = scope.stack(
        "row",
        { direction: "row", gap: 20, align: "start", offset: [200, 100] },
        (g) => ({
          a: g.rect("a", {
            size: [40, 20],
            offset: keyframes(enter, [0, [0, 10], easing.out], [0.5, [0, 0]]),
          }),
          b: g.rect("b", { size: [60, 40] }),
          c: g.rect("c", { size: [20, 30] }),
        }),
      );
      return { row };
    });

    const settled = at(s, 0.5);
    const ba = settled.bounds(s.refs.row.a)!;
    const bb = settled.bounds(s.refs.row.b)!;
    const bc = settled.bounds(s.refs.row.c)!;
    expect(ba.min[0]).toBeCloseTo(200 - 80, 6);
    expect(bb.min[0] - ba.max[0]).toBeCloseTo(20, 6);
    expect(bc.min[0] - bb.max[0]).toBeCloseTo(20, 6);
    expect(ba.min[1]).toBeCloseTo(bb.min[1], 6);
    expect(bc.min[1]).toBeCloseTo(bb.min[1], 6);

    const start = at(s, 0);
    expect(start.bounds(s.refs.row.a)!.min[1] - ba.min[1]).toBeCloseTo(10, 6);
  });

  test("col stack arranges children vertically with end alignment", () => {
    const s = scene({ size: [300, 300] }, (scope) =>
      scope.stack(
        "col",
        { direction: "col", gap: 10, align: "end", offset: [150, 150] },
        (g) => ({
          top: g.rect("top", { size: [40, 20] }),
          bot: g.rect("bot", { size: [80, 30] }),
        }),
      ),
    );
    const f = at(s, 0);
    const bt = f.bounds(s.refs.top)!;
    const bb = f.bounds(s.refs.bot)!;
    expect(bb.min[1] - bt.max[1]).toBeCloseTo(10, 6);
    expect(bt.max[0]).toBeCloseTo(bb.max[0], 6);
  });

  test("grid lays out rows and columns sized to max track extents", () => {
    const s = scene({ size: [400, 300] }, (scope) =>
      scope.grid(
        "g",
        { columns: 2, gap: [16, 12], align: "start", offset: [200, 150] },
        (g) => ({
          c00: g.rect("c00", { size: [40, 20] }),
          c01: g.rect("c01", { size: [60, 30] }),
          c10: g.rect("c10", { size: [80, 40] }),
          c11: g.rect("c11", { size: [20, 10] }),
        }),
      ),
    );
    const f = at(s, 0);
    const b00 = f.bounds(s.refs.c00)!;
    const b01 = f.bounds(s.refs.c01)!;
    const b10 = f.bounds(s.refs.c10)!;
    const b11 = f.bounds(s.refs.c11)!;
    expect(b00.min[0]).toBeCloseTo(b10.min[0], 6);
    expect(b01.min[0]).toBeCloseTo(b11.min[0], 6);
    expect(b01.min[0] - b10.max[0]).toBeCloseTo(16, 6);
    expect(b10.min[1] - b01.max[1]).toBeCloseTo(12, 6);
  });

  test("validates stack gap and grid columns/gap", () => {
    expect(() =>
      scene({ size: [100, 100] }, (s) => {
        s.stack("bad", { direction: "row", gap: -1 }, () => {});
      }),
    ).toThrow(SceneError);
    expect(() =>
      scene({ size: [100, 100] }, (s) => {
        s.grid("bad", { columns: 0 }, () => {});
      }),
    ).toThrow(SceneError);
    expect(() =>
      scene({ size: [100, 100] }, (s) => {
        s.grid("bad", { columns: 2, gap: [4, -1] }, () => {});
      }),
    ).toThrow(SceneError);
  });
});

describe("align and attach", () => {
  test("align centers single layer on stage, aligns group of layers, and aligns to a point or layer", () => {
    const s = scene({ size: [400, 200] }, (scope) => {
      const title = scope.rect("title", { size: [100, 20], offset: [0, 30] });
      scope.align([title], { x: "center" });

      const a = scope.rect("a", { size: [40, 20], offset: [80, 100] });
      const b = scope.rect("b", { size: [60, 40], offset: [200, 140] });
      scope.align([a, b], { y: "top" });

      const c = scope.rect("c", { size: [20, 20] });
      scope.align([c], { x: "right", y: "bottom", to: [380, 180] });

      return { title, a, b, c };
    });

    const f = at(s, 0);
    const bt = f.bounds(s.refs.title)!;
    expect((bt.min[0] + bt.max[0]) / 2).toBeCloseTo(200, 6);
    expect(f.bounds(s.refs.b)!.min[1]).toBeCloseTo(
      f.bounds(s.refs.a)!.min[1],
      6,
    );
    const bc = f.bounds(s.refs.c)!;
    expect(bc.max[0]).toBeCloseTo(380, 6);
    expect(bc.max[1]).toBeCloseTo(180, 6);
  });

  test("attach positions targets on every side with gap and cross-axis alignment", () => {
    const s = scene({ size: [400, 300] }, (scope) => {
      const anchor = scope.rect("anchor", {
        size: [80, 40],
        offset: [200, 150],
      });
      const right = scope.attach(
        scope.rect("right", { size: [30, 20] }),
        anchor,
        { side: "right", align: "start", gap: 10 },
      );
      const left = scope.attach(
        scope.rect("left", { size: [30, 20] }),
        anchor,
        { side: "left", align: "end", gap: 12 },
      );
      const top = scope.attach(scope.rect("top", { size: [40, 20] }), anchor, {
        side: "top",
        align: "center",
        gap: 8,
      });
      const bottom = scope.attach(
        scope.rect("bottom", { size: [40, 20] }),
        anchor,
        { side: "bottom", align: "center", gap: 14 },
      );
      return { anchor, right, left, top, bottom };
    });

    const f = at(s, 0);
    const a = f.bounds(s.refs.anchor)!;
    const r = f.bounds(s.refs.right)!;
    const l = f.bounds(s.refs.left)!;
    const t = f.bounds(s.refs.top)!;
    const b = f.bounds(s.refs.bottom)!;
    expect(r.min[0] - a.max[0]).toBeCloseTo(10, 6);
    expect(r.min[1]).toBeCloseTo(a.min[1], 6);
    expect(a.min[0] - l.max[0]).toBeCloseTo(12, 6);
    expect(l.max[1]).toBeCloseTo(a.max[1], 6);
    expect(a.min[1] - t.max[1]).toBeCloseTo(8, 6);
    expect((t.min[0] + t.max[0]) / 2).toBeCloseTo(200, 6);
    expect(b.min[1] - a.max[1]).toBeCloseTo(14, 6);
    expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(200, 6);
  });

  test("attach works across nested parent transforms", () => {
    const s = scene(
      { size: [400, 200] },
      (scope) => {
        const outer = scope.group("outer", { offset: [100, 60] }, (g) => ({
          anchor: g.rect("anchor", { size: [60, 30], offset: [20, 10] }),
        }));
        const nested = scope.group("nested", { offset: [50, 40] }, (g) => ({
          tag: g.rect("tag", { size: [24, 16] }),
        }));
        scope.attach(nested.tag, outer.anchor, { side: "right", gap: 12 });
        return { anchor: outer.anchor, tag: nested.tag };
      },
      ({ anchor, tag }) => [
        check("stay on stage", onStage(anchor).and(onStage(tag))),
        check("do not overlap", apart(anchor, tag)),
      ],
    );

    const f = at(s, 0);
    const a = f.bounds(s.refs.anchor)!;
    const t = f.bounds(s.refs.tag)!;
    expect(t.min[0] - a.max[0]).toBeCloseTo(12, 6);
    expect((t.min[1] + t.max[1]) / 2).toBeCloseTo((a.min[1] + a.max[1]) / 2, 6);
    expect(runChecks(s).ok).toBe(true);
  });
});

test("rewritten requestFlow example checks all checks cleanly", () => {
  const report = runChecks(requestFlow);
  expect(report.ok).toBe(true);
  expect(report.pass).toBe(5);
  expect(report.fail).toBe(0);
});
