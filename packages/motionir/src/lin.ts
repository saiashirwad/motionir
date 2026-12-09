import type { Ease } from "./ir.ts";

export type Cubic = Extract<Ease, { kind: "cubic" }>;

export interface Lin {
  readonly c: number;
  readonly k: number;
  readonly e: ReadonlyArray<number>;
  readonly r: number;
  readonly lo: number;
  readonly hi: number;
  readonly lb?: ReadonlyArray<Lin>;
  readonly ub?: ReadonlyArray<Lin>;
}

export interface Cell {
  readonly from: number;
  readonly to: number;
  readonly mid: number;
  readonly half: number;
  readonly shift: number;
  symbol(key: string): number;
  share(key: string): number;
}

interface Symbols {
  readonly index: Map<string, number>;
  readonly keys: string[];
}

export const symbols = (): Symbols => ({ index: new Map(), keys: [] });

function intern(table: Symbols, key: string): number {
  const found = table.index.get(key);
  if (found !== undefined) return found;
  const made = table.keys.length;
  table.index.set(key, made);
  table.keys.push(key);
  return made;
}

export function cell(
  from: number,
  to: number,
  table: Symbols = symbols(),
): Cell {
  const symbol = (key: string) => intern(table, key);
  return {
    from,
    to,
    mid: (from + to) / 2,
    half: (to - from) / 2,
    shift: 0,
    symbol,
    share: symbol,
  };
}

const none: ReadonlyArray<number> = [];

export const unbounded: Lin = {
  c: NaN,
  k: 0,
  e: none,
  r: Infinity,
  lo: -Infinity,
  hi: Infinity,
};

export const lit = (c: number): Lin => ({
  c,
  k: 0,
  e: none,
  r: 0,
  lo: c,
  hi: c,
});

const make = (
  c: number,
  k: number,
  e: ReadonlyArray<number>,
  r: number,
  lo: number,
  hi: number,
): Lin => ({ c, k, e, r, lo, hi });

const spread = (x: Lin): number => {
  let sum = 0;
  for (let i = 1; i < x.e.length; i += 2) sum += Math.abs(x.e[i]!);
  return sum;
};

const linear = (cell: Cell, x: Lin): number =>
  Math.abs(x.k) * cell.half + spread(x);

export const radius = (cell: Cell, x: Lin): number => linear(cell, x) + x.r;

export function exact(cell: Cell, c: number, k: number): Lin {
  const w = Math.abs(k) * cell.half;
  return make(c, k, none, 0, c - w, c + w);
}

export function range(cell: Cell, x: Lin): readonly [number, number] {
  const w = radius(cell, x);
  const lo = Math.max(x.lo, x.c - w);
  const hi = Math.min(x.hi, x.c + w);
  return lo <= hi ? [lo, hi] : [Math.min(lo, hi), Math.max(lo, hi)];
}

function merge(
  a: ReadonlyArray<number>,
  b: ReadonlyArray<number>,
  sa: number,
  sb: number,
): ReadonlyArray<number> {
  const aLen = a.length;
  const bLen = b.length;
  if (bLen === 0 || sb === 0) return sa === 1 ? a : scaled(a, sa);
  if (aLen === 0 || sa === 0) return sb === 1 ? b : scaled(b, sb);
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < aLen && j < bLen) {
    const ka = a[i]!;
    const kb = b[j]!;
    if (ka === kb) {
      const v = sa * a[i + 1]! + sb * b[j + 1]!;
      if (v !== 0) out.push(ka, v);
      i += 2;
      j += 2;
    } else if (ka < kb) {
      out.push(ka, sa * a[i + 1]!);
      i += 2;
    } else {
      out.push(kb, sb * b[j + 1]!);
      j += 2;
    }
  }
  while (i < aLen) {
    out.push(a[i]!, sa * a[i + 1]!);
    i += 2;
  }
  while (j < bLen) {
    out.push(b[j]!, sb * b[j + 1]!);
    j += 2;
  }
  return out;
}

function scaled(a: ReadonlyArray<number>, s: number): ReadonlyArray<number> {
  const len = a.length;
  if (len === 0 || s === 0) return none;
  if (s === 1) return a;
  const out = new Array<number>(len);
  for (let i = 0; i < len; i += 2) {
    out[i] = a[i]!;
    out[i + 1] = a[i + 1]! * s;
  }
  return out;
}

export function add(a: Lin, b: Lin): Lin {
  if (b.c === 0 && isConstant(b)) return a;
  if (a.c === 0 && isConstant(a)) return b;
  return make(
    a.c + b.c,
    a.k + b.k,
    merge(a.e, b.e, 1, 1),
    a.r + b.r,
    a.lo + b.lo,
    a.hi + b.hi,
  );
}

export function scale(a: Lin, s: number): Lin {
  if (s === 1) return a;
  if (
    s === 0 &&
    Number.isFinite(a.c) &&
    Number.isFinite(a.lo) &&
    Number.isFinite(a.hi)
  )
    return lit(0);
  const [lo, hi] = s >= 0 ? [a.lo * s, a.hi * s] : [a.hi * s, a.lo * s];
  return make(
    a.c * s,
    a.k * s,
    scaled(a.e, s),
    a.r * Math.abs(s),
    Number.isNaN(lo) ? -Infinity : lo,
    Number.isNaN(hi) ? Infinity : hi,
  );
}

export const neg = (a: Lin): Lin => scale(a, -1);

export function sub(a: Lin, b: Lin): Lin {
  if (b.c === 0 && isConstant(b)) return a;
  if (a.c === 0 && isConstant(a)) return neg(b);
  return make(
    a.c - b.c,
    a.k - b.k,
    merge(a.e, b.e, 1, -1),
    a.r + b.r,
    a.lo - b.hi,
    a.hi - b.lo,
  );
}

const product = (
  a: readonly [number, number],
  b: readonly [number, number],
): readonly [number, number] => {
  const p0 = a[0] * b[0];
  const p1 = a[0] * b[1];
  const p2 = a[1] * b[0];
  const p3 = a[1] * b[1];
  const v0 = Number.isNaN(p0) ? 0 : p0;
  const v1 = Number.isNaN(p1) ? 0 : p1;
  const v2 = Number.isNaN(p2) ? 0 : p2;
  const v3 = Number.isNaN(p3) ? 0 : p3;
  return [Math.min(v0, v1, v2, v3), Math.max(v0, v1, v2, v3)];
};

export const isConstant = (x: Lin): boolean =>
  x.k === 0 && x.e.length === 0 && x.r === 0;

export function mul(cell: Cell, a: Lin, b: Lin): Lin {
  if (isConstant(b)) return scale(a, b.c);
  if (isConstant(a)) return scale(b, a.c);
  const [lo, hi] = product(range(cell, a), range(cell, b));
  const ra = linear(cell, a);
  const rb = linear(cell, b);
  const kk = a.k * b.k * cell.half * cell.half;
  const cross = Math.max(0, ra * rb - Math.abs(kk));
  const r =
    Math.abs(kk) / 2 +
    cross +
    (Math.abs(a.c) + ra) * b.r +
    (Math.abs(b.c) + rb) * a.r +
    a.r * b.r;
  return make(
    a.c * b.c + kk / 2,
    a.c * b.k + b.c * a.k,
    merge(a.e, b.e, b.c, a.c),
    r,
    lo,
    hi,
  );
}

export function sq(cell: Cell, a: Lin): Lin {
  if (isConstant(a)) return lit(a.c * a.c);
  const [l, h] = range(cell, a);
  const [lo, hi] =
    l >= 0
      ? [l * l, h * h]
      : h <= 0
        ? [h * h, l * l]
        : [0, Math.max(l * l, h * h)];
  const ra = linear(cell, a);
  const spreadSq = ra * ra;
  const r = spreadSq / 2 + 2 * (Math.abs(a.c) + ra) * a.r + a.r * a.r;
  return make(
    a.c * a.c + spreadSq / 2,
    2 * a.c * a.k,
    scaled(a.e, 2 * a.c),
    r,
    lo,
    hi,
  );
}

export function abs(cell: Cell, a: Lin): Lin {
  const [l, h] = range(cell, a);
  if (l >= 0) return a;
  if (h <= 0) return neg(a);
  const alpha = (h + l) / (h - l);
  const beta = (-2 * h * l) / (h - l);
  return make(
    alpha * a.c + beta / 2,
    alpha * a.k,
    scaled(a.e, alpha),
    beta / 2 + Math.abs(alpha) * a.r,
    0,
    Math.max(-l, h),
  );
}

function extreme(cell: Cell, a: Lin, b: Lin, sign: 1 | -1): Lin {
  const [al, ah] = range(cell, a);
  const [bl, bh] = range(cell, b);
  if (sign < 0 ? ah <= bl : al >= bh) return a;
  if (sign < 0 ? bh <= al : bl >= ah) return b;
  const d = sub(a, b);
  const [dl, dh] = range(cell, d);
  if (sign < 0 ? dh <= 0 : dl >= 0) return a;
  if (sign < 0 ? dl >= 0 : dh <= 0) return b;
  const half = scale(add(a, b), 0.5);
  const gap = scale(abs(cell, d), sign * 0.5);
  const out = add(half, gap);
  const [lo, hi] =
    sign < 0
      ? [Math.min(al, bl), Math.min(ah, bh)]
      : [Math.max(al, bl), Math.max(ah, bh)];
  const base = make(out.c, out.k, out.e, out.r, lo, hi);
  if (sign > 0)
    return {
      ...base,
      lb: [...(a.lb ?? [a]), ...(b.lb ?? [b])].slice(0, 4),
    };
  return {
    ...base,
    ub: [...(a.ub ?? [a]), ...(b.ub ?? [b])].slice(0, 4),
  };
}

export function tightenDiff(cell: Cell, a: Lin, b: Lin, out: Lin): Lin {
  if (
    a.lb === undefined &&
    a.ub === undefined &&
    b.lb === undefined &&
    b.ub === undefined
  )
    return out;
  let { lo, hi } = out;
  const raise = (x: Lin, y: Lin) => {
    const [l] = range(cell, sub(x, y));
    if (l > lo) lo = l;
  };
  const lower = (x: Lin, y: Lin) => {
    const [, h] = range(cell, sub(x, y));
    if (h < hi) hi = h;
  };
  if (a.lb !== undefined) {
    for (const p of a.lb) {
      raise(p, b);
      if (b.ub !== undefined) for (const q of b.ub) raise(p, q);
    }
  }
  if (b.ub !== undefined) for (const q of b.ub) raise(a, q);
  if (a.ub !== undefined) {
    for (const p of a.ub) {
      lower(p, b);
      if (b.lb !== undefined) for (const q of b.lb) lower(p, q);
    }
  }
  if (b.lb !== undefined) for (const q of b.lb) lower(a, q);
  return lo === out.lo && hi === out.hi
    ? out
    : make(out.c, out.k, out.e, out.r, lo, hi);
}

export const min = (cell: Cell, a: Lin, b: Lin): Lin => extreme(cell, a, b, -1);
export const max = (cell: Cell, a: Lin, b: Lin): Lin => extreme(cell, a, b, 1);

export function hull(cell: Cell, a: Lin, b: Lin): Lin {
  if (a === b) return a;
  if (a.c === b.c && isConstant(a) && isConstant(b)) return a;
  const [al, ah] = range(cell, a);
  const [bl, bh] = range(cell, b);
  const ae = a.e;
  const be = b.e;
  const aLen = ae.length;
  const bLen = be.length;
  const half: number[] = [];
  let diffSpread = 0;
  let i = 0;
  let j = 0;
  while (i < aLen && j < bLen) {
    const ka = ae[i]!;
    const kb = be[j]!;
    if (ka === kb) {
      const va = ae[i + 1]!;
      const vb = be[j + 1]!;
      diffSpread += Math.abs(va - vb);
      const mid = 0.5 * (va + vb);
      if (mid !== 0) half.push(ka, mid);
      i += 2;
      j += 2;
    } else if (ka < kb) {
      const va = ae[i + 1]!;
      diffSpread += Math.abs(va);
      half.push(ka, 0.5 * va);
      i += 2;
    } else {
      const vb = be[j + 1]!;
      diffSpread += Math.abs(vb);
      half.push(kb, 0.5 * vb);
      j += 2;
    }
  }
  while (i < aLen) {
    const va = ae[i + 1]!;
    diffSpread += Math.abs(va);
    half.push(ae[i]!, 0.5 * va);
    i += 2;
  }
  while (j < bLen) {
    const vb = be[j + 1]!;
    diffSpread += Math.abs(vb);
    half.push(be[j]!, 0.5 * vb);
    j += 2;
  }
  const reach =
    Math.abs(a.c - b.c) + Math.abs(a.k - b.k) * cell.half + diffSpread;
  return make(
    (a.c + b.c) / 2,
    (a.k + b.k) / 2,
    half,
    Math.max(a.r, b.r) + reach / 2,
    Math.min(al, bl),
    Math.max(ah, bh),
  );
}

export function apply(
  cell: Cell,
  x: Lin,
  f: (v: number) => number,
  derivative: (lo: number, hi: number) => readonly [number, number],
): Lin {
  const [l, h] = range(cell, x);
  if (l === h) return lit(f(l));
  const x0 = Math.min(h, Math.max(l, x.c));
  const [dl, dh] = derivative(l, h);
  const m = (dl + dh) / 2;
  const w = (dh - dl) / 2;
  const f0 = f(x0);
  const r = Math.abs(m) * x.r + w * (Math.abs(x.c - x0) + radius(cell, x));
  const [lo, hi] =
    dl >= 0
      ? [f(l), f(h)]
      : dh <= 0
        ? [f(h), f(l)]
        : [
            f0 - Math.max(-dl, dh) * Math.max(x0 - l, h - x0),
            f0 + Math.max(-dl, dh) * Math.max(x0 - l, h - x0),
          ];
  return make(f0 + m * (x.c - x0), m * x.k, scaled(x.e, m), r, lo, hi);
}

const tau = 2 * Math.PI;

function sinRange(l: number, h: number): readonly [number, number] {
  if (h - l >= tau) return [-1, 1];
  const a = Math.sin(l);
  const b = Math.sin(h);
  let lo = Math.min(a, b);
  let hi = Math.max(a, b);
  if (Math.floor((h - Math.PI / 2) / tau) >= Math.ceil((l - Math.PI / 2) / tau))
    hi = 1;
  if (Math.floor((h + Math.PI / 2) / tau) >= Math.ceil((l + Math.PI / 2) / tau))
    lo = -1;
  return [lo, hi];
}

export const cosRange = (l: number, h: number): readonly [number, number] =>
  sinRange(l + Math.PI / 2, h + Math.PI / 2);

export function cosSin(
  cell: Cell,
  degrees: Lin,
): readonly [cos: Lin, sin: Lin] {
  const theta = scale(degrees, Math.PI / 180);
  const [l, h] = range(cell, theta);
  if (l === h) return [lit(Math.cos(l)), lit(Math.sin(l))];
  const [cl, ch] = cosRange(l, h);
  const [sl, sh] = sinRange(l, h);
  const cos = apply(cell, theta, Math.cos, () => [-sh, -sl]);
  const sin = apply(cell, theta, Math.sin, () => [cl, ch]);
  return [
    make(cos.c, cos.k, cos.e, cos.r, cl, ch),
    make(sin.c, sin.k, sin.e, sin.r, sl, sh),
  ];
}

function insertTerm(
  e: ReadonlyArray<number>,
  symbol: number,
  coeff: number,
): ReadonlyArray<number> {
  if (e.length === 0) return [symbol, coeff];
  const out: number[] = [];
  let inserted = false;
  for (let i = 0; i < e.length; i += 2) {
    const k = e[i]!;
    const v = e[i + 1]!;
    if (!inserted && k >= symbol) {
      inserted = true;
      if (k === symbol) {
        const sum = v + coeff;
        if (sum !== 0) out.push(k, sum);
        continue;
      }
      out.push(symbol, coeff);
    }
    out.push(k, v);
  }
  if (!inserted) out.push(symbol, coeff);
  return out;
}

export function attach(x: Lin, symbol: number, coeff: number): Lin {
  if (coeff === 0) return x;
  return make(x.c, x.k, insertTerm(x.e, symbol, coeff), x.r, x.lo, x.hi);
}

export function interval(lo: number, hi: number, symbol: number): Lin {
  if (!(lo <= hi)) return unbounded;
  if (lo === hi) return lit(lo);
  if (!Number.isFinite(lo) || !Number.isFinite(hi))
    return { c: NaN, k: 0, e: none, r: Infinity, lo, hi };
  return make((lo + hi) / 2, 0, [symbol, (hi - lo) / 2], 0, lo, hi);
}

export function fresh(cell: Cell, x: Lin, key: string): Lin {
  if (x.r === 0) return x;
  return make(x.c, x.k, insertTerm(x.e, cell.symbol(key), x.r), 0, x.lo, x.hi);
}

const bez = (a: number, b: number, s: number): number => {
  const t = 1 - s;
  return ((3 * a * t + 3 * b * s) * t + s * s) * s;
};

function solve(curve: Cubic, p: number, upper: boolean): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 54; i++) {
    const middle = (low + high) * 0.5;
    if (bez(curve.x1, curve.x2, middle) < p) low = middle;
    else high = middle;
  }
  return upper ? high : low;
}

export function eased(
  cell: Cell,
  t0: number,
  t1: number,
  curve: Cubic,
  from: number,
  to: number,
): Lin {
  const pk = 1 / (t1 - t0);
  const pc = (cell.mid - t0) * pk;
  const pa = Math.max(0, Math.min(1, (from - t0) * pk));
  const pb = Math.max(0, Math.min(1, (to - t0) * pk));
  if (pa === 0 && pb === 0) return lit(0);
  if (pa === 1 && pb === 1) return lit(1);
  const s0 = solve(curve, pa, false);
  const s1 = solve(curve, pb, true);
  let x0 = 0;
  let y0 = 0;
  let x1 = curve.x1;
  let y1 = curve.y1;
  let x2 = curve.x2;
  let y2 = curve.y2;
  let x3 = 1;
  let y3 = 1;
  if (s1 < 1) {
    const ax = x1 * s1;
    const ay = y1 * s1;
    const bx = x1 + (x2 - x1) * s1;
    const by = y1 + (y2 - y1) * s1;
    const cx = x2 + (1 - x2) * s1;
    const cy = y2 + (1 - y2) * s1;
    const dx = ax + (bx - ax) * s1;
    const dy = ay + (by - ay) * s1;
    const ex = bx + (cx - bx) * s1;
    const ey = by + (cy - by) * s1;
    x1 = ax;
    y1 = ay;
    x2 = dx;
    y2 = dy;
    x3 = dx + (ex - dx) * s1;
    y3 = dy + (ey - dy) * s1;
  }
  if (s0 > 0 && s1 > 0) {
    const u = s0 / s1;
    const ax = x0 + (x1 - x0) * u;
    const ay = y0 + (y1 - y0) * u;
    const bx = x1 + (x2 - x1) * u;
    const by = y1 + (y2 - y1) * u;
    const cx = x2 + (x3 - x2) * u;
    const cy = y2 + (y3 - y2) * u;
    const dx = ax + (bx - ax) * u;
    const dy = ay + (by - ay) * u;
    const ex = bx + (cx - bx) * u;
    const ey = by + (cy - by) * u;
    x0 = dx + (ex - dx) * u;
    y0 = dy + (ey - dy) * u;
    x1 = ex;
    y1 = ey;
    x2 = cx;
    y2 = cy;
  }
  const lo = Math.min(y0, y1, y2, y3);
  const hi = Math.max(y0, y1, y2, y3);
  const dx = x3 - x0;
  if (!(dx > 1e-300) || !Number.isFinite(pk)) {
    const key = `time:ease:${t0}:${t1}:${curve.x1}:${curve.y1}:${curve.x2}:${curve.y2}:${from}:${to}`;
    return make(
      (lo + hi) / 2,
      0,
      hi > lo ? [cell.symbol(key), (hi - lo) / 2] : none,
      0,
      lo,
      hi,
    );
  }
  const m = (y3 - y0) / dx;
  const d1 = y1 - (y0 + (x1 - x0) * m);
  const d2 = y2 - (y0 + (x2 - x0) * m);
  const dlo = Math.min(0, d1, d2);
  const dhi = Math.max(0, d1, d2);
  const c = y0 + (pc - x0) * m + (dlo + dhi) / 2;
  const key = `time:ease:${t0}:${t1}:${curve.x1}:${curve.y1}:${curve.x2}:${curve.y2}:${from}:${to}`;
  const e = dhi > dlo ? [cell.symbol(key), (dhi - dlo) / 2] : none;
  return make(c, m * pk, e, 0, lo, hi);
}
