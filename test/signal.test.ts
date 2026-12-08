import { expect, test } from "bun:test";
import { arbitrary, random } from "./support/arbitrary.ts";
import { lin, motionOf, signalsOf, traceView } from "./support/internal.ts";

const inside = (cell: lin.Cell, form: lin.Lin, v: number): boolean => {
  const [lo, hi] = lin.range(cell, form);
  const slack = 1e-8 * Math.max(1, Math.abs(v));
  return v >= lo - slack && v <= hi + slack;
};

test("derived signals enclose world matrices, opacity, visibility and bounds", () => {
  const misses: string[] = [];
  let decided = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const { ir, bases } = arbitrary(seed);
    const r = random(seed * 65537);
    for (const base of bases.slice(0, 2)) {
      const timeline = motionOf(ir).timeline(base);
      const until = Math.max(timeline.until, 0.5);
      for (let n = 0; n < 4; n++) {
        const from = r.between(0, until);
        const to = Math.min(
          until,
          from + (r.chance(0.5) ? r.between(0, 0.02) : r.between(0, 1)),
        );
        if (!(to > from)) continue;
        const cell = lin.cell(from, to);
        const signals = signalsOf(traceView(timeline), cell);
        for (const id of Object.keys(ir.layers)) {
          const world = signals.world(id);
          const opacity = signals.opacity(id);
          const shown = signals.shown(id);
          const edges = signals.edges(id);
          if (shown !== undefined) decided++;
          for (let s = 1; s < 60; s++) {
            const t = from + ((to - from) * s) / 60;
            const frame = timeline.frame(t);
            const state = frame.layer(id);
            state.world.forEach((v, i) => {
              if (!inside(cell, world[i]!, v))
                misses.push(`seed ${seed} ${id} world[${i}] t=${t}`);
            });
            if (!inside(cell, opacity, state.opacity))
              misses.push(`seed ${seed} ${id} opacity t=${t}`);
            if (shown !== undefined && shown !== state.visible)
              misses.push(`seed ${seed} ${id} shown t=${t}`);
            if (
              edges !== undefined &&
              state.bounds !== undefined &&
              Number.isFinite(edges.left.c)
            ) {
              const { min, max } = state.bounds;
              if (
                !inside(cell, edges.left, min[0]) ||
                !inside(cell, edges.top, min[1]) ||
                !inside(cell, edges.right, max[0]) ||
                !inside(cell, edges.bottom, max[1])
              ) {
                misses.push(`seed ${seed} ${id} bounds t=${t}`);
              }
            }
            if (
              edges !== undefined &&
              !Number.isFinite(edges.left.c) &&
              state.bounds !== undefined
            )
              misses.push(`seed ${seed} ${id} empty but bounded t=${t}`);
          }
        }
      }
    }
  }
  expect(misses.slice(0, 10)).toEqual([]);
  expect(decided).toBeGreaterThan(100);
});

test("a full-turn spinner is bounded by its circle in one cell", () => {
  const ir = {
    size: [100, 100],
    duration: 1,
    root: "root",
    layers: { root: { kind: "group", children: ["s"] }, s: { kind: "rect" } },
    bindings: {
      s: {
        offset: { kind: "const", value: [50, 50] },
        size: { kind: "const", value: [20, 0.0001] },
        rotate: {
          kind: "keyframes",
          clock: "time",
          keyframes: [
            { at: 0, value: 0, ease: { kind: "linear" } },
            { at: 1, value: 360, ease: { kind: "linear" } },
          ],
        },
      },
    },
    clocks: {},
    params: {},
  } as const;
  const timeline = motionOf(ir as never).timeline({ params: {}, events: [] });
  const cell = lin.cell(0, 1);
  const edges = signalsOf(traceView(timeline), cell).edges("s")!;
  const [lo] = lin.range(cell, edges.left);
  const [, hi] = lin.range(cell, edges.right);
  expect(lo).toBeGreaterThan(40 - 1e-3);
  expect(hi).toBeLessThan(60 + 1e-3);
});
