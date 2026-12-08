import { describe, expect, test } from "bun:test";
import { cubicOf, random, type Random } from "./support/arbitrary.ts";
import { ease, lin } from "./support/internal.ts";

type Cubic = Extract<ReturnType<typeof cubicOf>, { kind: "cubic" }>;

interface Expr {
  readonly form: (cell: lin.Cell) => lin.Lin;
  readonly f: (t: number) => number;
}

const leaf = (r: Random, from: number, to: number): Expr => {
  const roll = r.next();
  if (roll < 0.15) {
    const c = r.between(-5, 5);
    return { form: () => lin.lit(c), f: () => c };
  }
  if (roll < 0.35) {
    const [c, k] = [r.between(-5, 5), r.between(-10, 10)];
    return {
      form: (cell) => lin.exact(cell, c + k * cell.mid, k),
      f: (t) => c + k * t,
    };
  }
  const curve = cubicOf(r) as Cubic;
  const t0 = from - r.between(0, 1) * (r.chance(0.5) ? 0 : 1);
  const t1 = to + r.between(0, 1) * (r.chance(0.5) ? 0 : 1);
  const [a, b] = [r.between(-50, 50), r.between(-50, 50)];
  return {
    form: (cell) =>
      lin.add(
        lin.lit(a),
        lin.scale(lin.eased(cell, t0, t1, curve, cell.from, cell.to), b - a),
      ),
    f: (t) => a + (b - a) * ease(curve, (t - t0) / (t1 - t0)),
  };
};

const unaryRange = (l: number, h: number): readonly [number, number] => {
  const near = l <= 0 && h >= 0 ? 0 : Math.min(Math.abs(l), Math.abs(h));
  const far = Math.max(Math.abs(l), Math.abs(h));
  return [1 / (1 + far * far), 1 / (1 + near * near)];
};

function tree(r: Random, pool: ReadonlyArray<Expr>, depth: number): Expr {
  if (depth <= 0 || r.chance(0.2)) return r.pick(pool);
  const a = tree(r, pool, depth - 1);
  const b = tree(r, pool, depth - 1);
  const s = r.between(-3, 3);
  const key = `fresh:${r.next()}`;
  const ops: ReadonlyArray<() => Expr> = [
    () => ({
      form: (c) => lin.add(a.form(c), b.form(c)),
      f: (t) => a.f(t) + b.f(t),
    }),
    () => ({
      form: (c) => lin.sub(a.form(c), b.form(c)),
      f: (t) => a.f(t) - b.f(t),
    }),
    () => ({ form: (c) => lin.scale(a.form(c), s), f: (t) => a.f(t) * s }),
    () => ({
      form: (c) => lin.mul(c, a.form(c), b.form(c)),
      f: (t) => a.f(t) * b.f(t),
    }),
    () => ({ form: (c) => lin.sq(c, a.form(c)), f: (t) => a.f(t) ** 2 }),
    () => ({
      form: (c) => lin.min(c, a.form(c), b.form(c)),
      f: (t) => Math.min(a.f(t), b.f(t)),
    }),
    () => ({
      form: (c) => lin.max(c, a.form(c), b.form(c)),
      f: (t) => Math.max(a.f(t), b.f(t)),
    }),
    () => ({ form: (c) => lin.abs(c, a.form(c)), f: (t) => Math.abs(a.f(t)) }),
    () => ({
      form: (c) => lin.hull(c, a.form(c), b.form(c)),
      f: (t) => (Math.sin(37 * t) > 0 ? a.f(t) : b.f(t)),
    }),
    () => ({
      form: (c) => lin.apply(c, a.form(c), Math.atan, unaryRange),
      f: (t) => Math.atan(a.f(t)),
    }),
    () => ({
      form: (c) => lin.cosSin(c, a.form(c))[0],
      f: (t) => Math.cos((a.f(t) * Math.PI) / 180),
    }),
    () => ({
      form: (c) => lin.cosSin(c, a.form(c))[1],
      f: (t) => Math.sin((a.f(t) * Math.PI) / 180),
    }),
    () => ({ form: (c) => lin.fresh(c, a.form(c), key), f: a.f }),
  ];
  return r.pick(ops)();
}

describe("affine forms", () => {
  test("dense samples of random expressions lie inside their enclosure", () => {
    const misses: string[] = [];
    const widths: number[] = [];
    for (let seed = 1; seed <= 400; seed++) {
      const r = random(seed);
      const from = r.between(-3, 3);
      const to = from + (r.chance(0.5) ? r.between(0, 0.01) : r.between(0, 3));
      const pool = Array.from({ length: 4 }, () => leaf(r, from, to));
      const expr = tree(r, pool, r.int(1, 4));
      const cell = lin.cell(from, to);
      const [lo, hi] = lin.range(cell, expr.form(cell));
      if (!(Number.isFinite(lo) && Number.isFinite(hi)))
        misses.push(`seed ${seed}: unbounded [${lo}, ${hi}]`);
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i <= 1000; i++) {
        const t = from + ((to - from) * i) / 1000;
        const v = expr.f(t);
        low = Math.min(low, v);
        high = Math.max(high, v);
        const slack = 1e-9 * Math.max(1, Math.abs(v));
        if (!(v >= lo - slack && v <= hi + slack)) {
          misses.push(`seed ${seed} t=${t}: ${v} outside [${lo}, ${hi}]`);
          break;
        }
      }
      widths.push((hi - lo) / Math.max(1e-9, high - low));
    }
    expect(misses).toEqual([]);
    expect(widths.toSorted((a, b) => a - b)[widths.length >> 1]!).toBeLessThan(
      4,
    );
  });

  test("hold and ramp are exact", () => {
    const cell = lin.cell(1, 3);
    expect(lin.range(cell, lin.lit(4))).toEqual([4, 4]);
    const ramp = lin.exact(cell, 10, 2);
    expect(lin.range(cell, ramp)).toEqual([8, 12]);
    expect(ramp.r).toBe(0);
    expect(ramp.e).toEqual([]);
    expect(lin.mul(cell, ramp, lin.lit(3)).r).toBe(0);
  });

  test("forms sharing a symbol cancel in differences", () => {
    const cell = lin.cell(0.2, 1.4);
    const curve = {
      kind: "cubic",
      x1: 0.34,
      y1: 1.56,
      x2: 0.64,
      y2: 1,
    } as const;
    const group = lin.add(
      lin.lit(3),
      lin.scale(lin.eased(cell, 0, 2, curve, cell.from, cell.to), 200),
    );
    const left = lin.add(group, lin.lit(5));
    const right = lin.add(group, lin.lit(20));
    const [gl, gh] = lin.range(cell, group);
    expect(gh - gl).toBeGreaterThan(50);
    const [lo, hi] = lin.range(cell, lin.sub(right, left));
    expect(lo).toBeCloseTo(15, 9);
    expect(hi).toBeCloseTo(15, 9);
    const product = lin.fresh(
      cell,
      lin.mul(cell, group, lin.exact(cell, 1 + cell.mid, 1)),
      "world",
    );
    const [plo, phi] = lin.range(
      cell,
      lin.sub(lin.add(product, lin.lit(7)), product),
    );
    expect(plo).toBeCloseTo(7, 9);
    expect(phi).toBeCloseTo(7, 9);
  });

  test("rotation enclosures respect exact arc extrema", () => {
    const turn = lin.cell(0, 1);
    const [cos, sin] = lin.cosSin(turn, lin.exact(turn, 180, 360));
    expect(lin.range(turn, cos)).toEqual([-1, 1]);
    expect(lin.range(turn, sin)).toEqual([-1, 1]);
    const small = lin.cell(0, 0.01);
    const [c] = lin.cosSin(small, lin.exact(small, 0.5, 100));
    const [lo, hi] = lin.range(small, c);
    expect(lo).toBeGreaterThan(0.999);
    expect(hi).toBe(1);
  });
});
