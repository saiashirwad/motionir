import { own, paintColors, paintMaxAlpha } from "./evaluate.ts";
import { channels, footprint, slack as tolerance, type Bool, type Num, type Side } from "./ast.ts";
import { shiftFrame } from "./frame.ts";
import type { Color, Continuous, SceneIR } from "./ir.ts";
import * as L from "./lin.ts";
import type { Cell, Lin } from "./lin.ts";
import { dimOf } from "./region.ts";
import { signalsOf, type Signals } from "./signal.ts";
import { covers, pathBounds } from "./space.ts";
import { clipsOf, isContainer, layersOf, lineage } from "./tree.ts";
import type { FrameBase, Interval } from "./types.ts";
import type { View } from "./view.ts";

export interface Verdict {
  readonly wt: boolean;
  readonly wf: boolean;
  readonly st: boolean;
  readonly sf: boolean;
}

export interface Solved {
  readonly fails: ReadonlyArray<Interval>;
  readonly unknown: ReadonlyArray<Interval>;
  readonly precision: number;
  readonly complete: boolean;
  readonly cells: number;
  readonly blame: ReadonlyMap<string, number>;
}

export interface SolveOptions {
  readonly budget?: number;
}

const yes: Verdict = { wt: true, st: true, wf: false, sf: false };
const no: Verdict = { wt: false, st: false, wf: true, sf: true };
const open: Verdict = { wt: false, st: false, wf: false, sf: false };

const truth = (value: boolean | undefined): Verdict => (value === undefined ? open : value ? yes : no);

function within<V>(possible: ReadonlyArray<V>, wanted: ReadonlyArray<V>): Verdict {
  const hits = possible.filter((value) => wanted.includes(value)).length;
  return hits === possible.length ? yes : hits === 0 ? no : open;
}

const negate = (v: Verdict): Verdict => ({ wt: v.wf, st: v.sf, wf: v.wt, sf: v.st });

function every(vs: ReadonlyArray<Verdict>): Verdict {
  let wt = true;
  let st = true;
  let wf = false;
  let sf = false;
  for (const v of vs) {
    wt &&= v.wt;
    st &&= v.st;
    wf ||= v.wf;
    sf ||= v.sf;
  }
  return { wt, st, wf, sf };
}

const some = (vs: ReadonlyArray<Verdict>): Verdict => negate(every(vs.map(negate)));

function meet(vs: ReadonlyArray<Verdict>): Verdict {
  let wt = true;
  let st = true;
  let wf = true;
  let sf = true;
  for (const v of vs) {
    wt &&= v.wt;
    st &&= v.st;
    wf &&= v.wf;
    sf &&= v.sf;
  }
  return { wt, st, wf, sf };
}

interface Edges<T> {
  readonly left: T;
  readonly top: T;
  readonly right: T;
  readonly bottom: T;
}

type Sign = 1 | -1;

interface Domain<T> {
  readonly ir: SceneIR;
  readonly frame?: FrameBase;
  lit(value: number): T;
  time(): T;
  prop(layer: string, property: Continuous, index: number): T;
  edges(layer: string): Edges<T> | undefined;
  opacity(layer: string): T;
  local(layer: string): T;
  visible(layer: string): ReadonlyArray<boolean>;
  scale(layer: string, axis: 0 | 1): T;
  chars(layer: string): T;
  content(layer: string): ReadonlyArray<string>;
  param(id: string): ReadonlyArray<string>;
  clock(id: string): T;
  add(a: T, b: T): T;
  sub(a: T, b: T): T;
  mul(a: T, b: T): T;
  min(a: T, b: T): T;
  max(a: T, b: T): T;
  neg(a: T): T;
  abs(a: T): T;
  sq(a: T): T;
  hull(a: T, b: T): T;
  channel(c: T): T;
  ge(d: T | undefined, slack: number, sign: Sign): Verdict;
  gt(d: T | undefined, slack: number, sign: Sign): Verdict;
  shift(by: number): Domain<T>;
}

function evaluate<T>(D: Domain<T>, n: Num): T | undefined {
  switch (n.kind) {
    case "lit":
      return D.lit(n.value);
    case "time":
      return D.time();
    case "prop": {
      const [property, index] = channels[n.channel];
      return D.prop(n.layer, property, index);
    }
    case "edge":
      return D.edges(n.layer)?.[n.side as Side];
    case "world":
      return n.field === "opacity" ? D.opacity(n.layer) : D.scale(n.layer, n.field === "scaleX" ? 0 : 1);
    case "chars":
      return D.chars(n.layer);
    case "clock":
      return D.clock(n.id);
    case "add":
    case "sub":
    case "mul":
    case "min":
    case "max": {
      const a = evaluate(D, n.a);
      const b = evaluate(D, n.b);
      return a === undefined || b === undefined ? undefined : D[n.kind](a, b);
    }
    case "neg":
    case "abs":
    case "sq": {
      const a = evaluate(D, n.a);
      return a === undefined ? undefined : D[n.kind](a);
    }
    case "pick": {
      const c = decide(D, n.if, 1);
      if (c.st) return evaluate(D, n.then);
      if (c.sf) return evaluate(D, n.else);
      const a = evaluate(D, n.then);
      const b = evaluate(D, n.else);
      return a === undefined || b === undefined ? undefined : D.hull(a, b);
    }
    case "delay":
      return evaluate(D.shift(n.by), n.of);
  }
}

function shownOf<T>(D: Domain<T>, id: string, sign: Sign): Verdict {
  return conjoin(lineage(D.ir, id).map((each) => () => aloneOf(D, each, sign)));
}

function conjoin(parts: ReadonlyArray<() => Verdict>): Verdict {
  let wt = true;
  let st = true;
  let wf = false;
  let sf = false;
  for (const part of parts) {
    const v = part();
    if (v.sf && !v.wt) return no;
    wt &&= v.wt;
    st &&= v.st;
    wf ||= v.wf;
    sf ||= v.sf;
  }
  return { wt, st, wf, sf };
}

function disjoin(parts: ReadonlyArray<() => Verdict>): Verdict {
  let wf = true;
  let sf = true;
  let wt = false;
  let st = false;
  for (const part of parts) {
    const v = part();
    if (v.st && !v.wf) return yes;
    wf &&= v.wf;
    sf &&= v.sf;
    wt ||= v.wt;
    st ||= v.st;
  }
  return { wt, st, wf, sf };
}

function aloneOf<T>(D: Domain<T>, id: string, sign: Sign): Verdict {
  return conjoin([() => within(D.visible(id), [true]), () => D.gt(D.local(id), tolerance, sign)]);
}

function hasOf<T>(D: Domain<T>, id: string, sign: Sign): Verdict {
  const layer = own(D.ir.layers, id);
  if (layer === undefined) throw new Error(`unknown layer ${id}`);
  if (layer.kind === "clip" || clipsOf(D.ir, id).length > 0) {
    const box = D.edges(id);
    if (box === undefined) return open;
    return conjoin([() => D.gt(D.sub(box.right, box.left), 0, sign), () => D.gt(D.sub(box.bottom, box.top), 0, sign)]);
  }
  if (layer.kind === "group") return disjoin(layer.children.map((child) => () => conjoin([() => aloneOf(D, child, sign), () => hasOf(D, child, sign)])));
  return truth(layer.kind !== "path" || pathBounds(layer.segments) !== undefined);
}

function decide<T>(D: Domain<T>, b: Bool, sign: Sign): Verdict {
  switch (b.kind) {
    case "const":
      return truth(b.value);
    case "ge": {
      const x = evaluate(D, b.a);
      const y = evaluate(D, b.b);
      return D.ge(x === undefined || y === undefined ? undefined : D.sub(x, y), b.slack, sign);
    }
    case "shown":
      return shownOf(D, b.layer, sign);
    case "has":
      return hasOf(D, b.layer, sign);
    case "is": {
      return within(D.param(b.param), b.values);
    }
    case "content": {
      return within(D.content(b.layer), b.values);
    }
    case "contrast":
      return D.frame !== undefined ? contrastAtPoint(D.frame, b.text, b.background, b.min, b.slack) : contrastOf(D, b.text, b.background, b.min, b.slack, sign);
    case "and":
      return conjoin(b.of.map((each) => () => decide(D, each, sign)));
    case "or":
      return disjoin(b.of.map((each) => () => decide(D, each, sign)));
    case "not":
      return negate(decide(D, b.of, sign === 1 ? -1 : 1));
  }
}

const combos = 4;

function contrastOf<T>(D: Domain<T>, text: string, background: string | undefined, min: number, slack: number, sign: Sign): Verdict {
  const { ir } = D;
  const candidates = layersOf(ir, text, background);
  const box = background === undefined && candidates.length > 0 ? D.edges(text) : undefined;
  const half = D.lit(0.5);
  const center = box === undefined ? undefined : ([D.mul(D.add(box.left, box.right), half), D.mul(D.add(box.top, box.bottom), half)] as const);
  const fixed: string[] = [];
  const maybe: string[] = [];
  const line = lineage(ir, text);
  for (const id of candidates) {
    const fill = D.prop(id, "fill", 3);
    const chain = lineage(ir, id);
    const meeting = chain.findIndex((each) => line.includes(each));
    const own = meeting < 0 ? chain : chain.slice(0, meeting);
    const parts = [conjoin(own.map((each) => () => aloneOf(D, each, 1))), D.gt(own.reduce((product, each) => D.mul(product, D.local(each)), fill), 0, 1)];
    if (background === undefined) {
      const around = D.edges(id);
      if (center === undefined || around === undefined) parts.push(open);
      else {
        const [x, y] = center;
        parts.push(D.ge(D.sub(x, around.left), 0, 1), D.ge(D.sub(around.right, x), 0, 1), D.ge(D.sub(y, around.top), 0, 1), D.ge(D.sub(around.bottom, y), 0, 1));
      }
    }
    const v = every(parts);
    if (v.st) fixed.push(id);
    else if (!v.sf) maybe.push(id);
  }
  const hidden = () => negate(shownOf(D, text, sign === 1 ? -1 : 1));
  if (maybe.length > combos) return disjoin([hidden, () => open]);
  const verdicts: Verdict[] = [];
  for (let mask = 0; mask < 1 << maybe.length; mask++) {
    const chosen = new Set([...fixed, ...maybe.filter((_, i) => mask & (1 << i))]);
    verdicts.push(composite(D, text, candidates.filter((id) => chosen.has(id)), min, slack, sign));
  }
  return disjoin([hidden, () => meet(verdicts)]);
}

function composite<T>(D: Domain<T>, text: string, layers: ReadonlyArray<string>, min: number, slack: number, sign: Sign): Verdict {
  const { ir } = D;
  const chains = layers.map((id) => lineage(ir, id));
  const own = lineage(ir, text);
  const common = layers.length === 0 ? undefined : own.find((candidate) => chains.every((chain) => chain.includes(candidate)));
  const relative = (id: string): T => {
    if (common === undefined) return D.opacity(id);
    const chain = lineage(ir, id);
    return chain.slice(0, chain.indexOf(common)).reduce((product, each) => D.mul(product, D.local(each)), D.lit(1));
  };
  const color = (id: string): readonly [T, T, T, T] => [D.prop(id, "fill", 0), D.prop(id, "fill", 1), D.prop(id, "fill", 2), D.prop(id, "fill", 3)];
  const one = D.lit(1);
  const over = (c: readonly [T, T, T, T], alpha: T, below: readonly [T, T, T]): readonly [T, T, T] => {
    const rest = D.sub(one, alpha);
    return [D.add(D.mul(c[0], alpha), D.mul(below[0], rest)), D.add(D.mul(c[1], alpha), D.mul(below[1], rest)), D.add(D.mul(c[2], alpha), D.mul(below[2], rest))];
  };
  const fill = color(text);
  const alpha = D.mul(fill[3], relative(text));
  let backdrop: readonly [T, T, T] = [one, one, one];
  for (const layer of layers) {
    const c = color(layer);
    backdrop = over(c, D.mul(c[3], relative(layer)), backdrop);
  }
  const foreground = over(fill, alpha, backdrop);
  const luminance = ([r, g, b]: readonly [T, T, T]): T =>
    D.add(D.add(D.mul(D.lit(0.2126), D.channel(r)), D.mul(D.lit(0.7152), D.channel(g))), D.mul(D.lit(0.0722), D.channel(b)));
  const a = D.add(luminance(foreground), D.lit(0.05));
  const b = D.add(luminance(backdrop), D.lit(0.05));
  const m = D.lit(min);
  const ratio = some([D.ge(D.sub(a, D.mul(m, b)), slack, sign), D.ge(D.sub(b, D.mul(m, a)), slack, sign)]);
  return some([negate(D.gt(alpha, 0, sign === 1 ? -1 : 1)), ratio]);
}

const threshold = 0.03928;
const linear = (c: number): number => c / 12.92;
const power = (c: number): number => ((c + 0.055) / 1.055) ** 2.4;
const transfer = (c: number): number => (c <= threshold ? linear(c) : power(c));
const slope = (c: number): number => (2.4 / 1.055) * ((c + 0.055) / 1.055) ** 1.4;
const jump = Math.abs(linear(threshold) - power(threshold)) * 2;

const exactGe = (d: number, slack: number): Verdict =>
  Number.isNaN(d) ? open : { st: d >= 0, wt: d >= -slack, sf: d < 0, wf: d < slack };

const exactGt = (d: number, slack: number): Verdict =>
  Number.isNaN(d) ? open : { st: d > 0, wt: d > -slack, sf: d <= 0, wf: d <= slack };

type Rgb = readonly [number, number, number];

const rgbOver = (color: Color, alpha: number, below: Rgb): Rgb => [
  color[0] * alpha + below[0] * (1 - alpha),
  color[1] * alpha + below[1] * (1 - alpha),
  color[2] * alpha + below[2] * (1 - alpha),
];

const rgbLuminance = ([r, g, b]: Rgb): number => 0.2126 * transfer(r) + 0.7152 * transfer(g) + 0.0722 * transfer(b);

function contrastAtPoint(frame: FrameBase, text: string, background: string | undefined, min: number, slack: number): Verdict {
  const ir = frame.scene;
  if (!frame.visible(text)) return truth(true);
  const box = frame.bounds(text);
  const center = box === undefined ? undefined : ([(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2] as const);
  const line = lineage(ir, text);
  const layers = layersOf(ir, text, background).filter((id) => {
    const chain = lineage(ir, id);
    const meeting = chain.findIndex((each) => line.includes(each));
    const ownChain = meeting < 0 ? chain : chain.slice(0, meeting);
    if (!ownChain.every((each) => frame.value(each, "visible") && frame.value(each, "opacity") > tolerance)) return false;
    const alpha = ownChain.reduce((product, each) => product * frame.value(each, "opacity"), paintMaxAlpha(frame.value(id, "fill")));
    if (!(alpha > 0)) return false;
    if (background !== undefined) return true;
    const around = frame.bounds(id);
    return center !== undefined && around !== undefined && covers(around, center);
  });
  const chains = layers.map((id) => lineage(ir, id));
  const common = layers.length === 0 ? undefined : line.find((candidate) => chains.every((chain) => chain.includes(candidate)));
  const relative = (id: string): number => {
    if (common === undefined) return frame.opacity(id);
    const chain = lineage(ir, id);
    return chain.slice(0, chain.indexOf(common)).reduce((product, each) => product * frame.value(each, "opacity"), 1);
  };
  let backdrops: ReadonlyArray<Rgb> = [[1, 1, 1]];
  for (const id of layers) {
    const rel = relative(id);
    const colors = paintColors(frame.value(id, "fill"));
    backdrops = backdrops.flatMap((below) => colors.map((color) => rgbOver(color, color[3] * rel, below)));
  }
  const textRel = relative(text);
  const textColors = paintColors(frame.value(text, "fill"));
  const verdicts: Verdict[] = [];
  for (const backdrop of backdrops) {
    const b = rgbLuminance(backdrop) + 0.05;
    for (const fill of textColors) {
      const alpha = fill[3] * textRel;
      if (!(alpha > 0)) {
        verdicts.push(truth(true));
        continue;
      }
      const a = rgbLuminance(rgbOver(fill, alpha, backdrop)) + 0.05;
      verdicts.push(some([exactGe(a - min * b, slack), exactGe(b - min * a, slack)]));
    }
  }
  return meet(verdicts);
}

const nowhere: Edges<number> = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };

function boxesAt(frame: FrameBase): (id: string) => Edges<number> {
  const ir = frame.scene;
  const memo = new Map<string, Edges<number>>();
  const of = (id: string): Edges<number> => {
    const found = memo.get(id);
    if (found !== undefined) return found;
    const layer = own(ir.layers, id);
    if (layer === undefined) throw new Error(`unknown layer ${id}`);
    let made = nowhere;
    if (isContainer(layer)) {
      for (const child of layer.children) {
        if (!frame.value(child, "visible") || !(frame.value(child, "opacity") > 0)) continue;
        const box = of(child);
        made = { left: Math.min(made.left, box.left), top: Math.min(made.top, box.top), right: Math.max(made.right, box.right), bottom: Math.max(made.bottom, box.bottom) };
      }
    } else {
      const box = frame.bounds(id);
      if (box !== undefined) made = { left: box.min[0], top: box.min[1], right: box.max[0], bottom: box.max[1] };
    }
    memo.set(id, made);
    return made;
  };
  return of;
}

function pointDomain(frame: FrameBase): Domain<number> {
  const ir = frame.scene;
  const boxes = boxesAt(frame);
  const D: Domain<number> = {
    ir,
    frame,
    lit: (value) => value,
    time: () => frame.time,
    prop: (layer, property, index) => {
      if (property === "fill") {
        const paint = frame.value(layer, "fill");
        return paint.kind === "solid" ? paint.color[index]! : paint.stops[0]![1][index]!;
      }
      const value = frame.value(layer, property) as number | ReadonlyArray<number>;
      return typeof value === "number" ? value : value[index]!;
    },
    edges: boxes,
    opacity: (layer) => frame.opacity(layer),
    local: (layer) => frame.value(layer, "opacity"),
    visible: (layer) => [frame.value(layer, "visible")],
    scale: (layer, axis) => {
      const m = frame.layer(layer).world;
      return axis === 0 ? Math.hypot(m[0], m[1]) : Math.hypot(m[2], m[3]);
    },
    chars: (layer) => frame.value(layer, "content").length,
    content: (layer) => [frame.value(layer, "content")],
    param: (id) => [String(frame.param(id))],
    clock: (id) => frame.clock(id),
    add: (a, b) => a + b,
    sub: (a, b) => a - b,
    mul: (a, b) => a * b,
    min: Math.min,
    max: Math.max,
    neg: (a) => -a,
    abs: Math.abs,
    sq: (a) => a * a,
    hull: (a) => a,
    channel: transfer,
    ge: (d, slack) => (d === undefined ? open : exactGe(d, slack)),
    gt: (d, slack) => (d === undefined ? open : exactGt(d, slack)),
    shift: (by) => pointDomain(shiftFrame(frame, -by)),
  };
  return D;
}

export function verdictAt(frame: FrameBase, holds: Bool): Verdict {
  return decide(pointDomain(frame), holds, 1);
}

export function holdsAt(frame: FrameBase, holds: Bool): boolean {
  return verdictAt(frame, holds).st;
}

export function numAt(frame: FrameBase, value: Num): number {
  return evaluate(pointDomain(frame), value)!;
}

const constant = (x: Lin): boolean => x.k === 0 && x.e.length === 0 && x.r === 0;

const unknown: Lin = { c: NaN, k: 0, e: [], r: Infinity, lo: -Infinity, hi: Infinity };

const finite = (x: Lin): boolean => Number.isFinite(x.c);

function extended(cell: Cell, a: Lin, b: Lin, f: (x: number, y: number) => number): Lin {
  if ((!finite(a) && !constant(a)) || (!finite(b) && !constant(b))) return unknown;
  const [al, ah] = finite(a) ? L.range(cell, a) : [a.c, a.c];
  const [bl, bh] = finite(b) ? L.range(cell, b) : [b.c, b.c];
  const first = f(al, bl);
  const rest = [f(al, bh), f(ah, bl), f(ah, bh)];
  return rest.every((v) => Object.is(v, first) || (Number.isNaN(v) && Number.isNaN(first))) ? L.lit(first) : unknown;
}

function beyond(cell: Cell, a: Lin, b: Lin, sign: 1 | -1): Lin {
  if ((!finite(a) && !constant(a)) || (!finite(b) && !constant(b))) return unknown;
  if (Number.isNaN(a.c) || Number.isNaN(b.c)) return L.lit(NaN);
  if (!finite(a)) return a.c === sign * Infinity ? a : b;
  if (!finite(b)) return b.c === sign * Infinity ? b : a;
  return sign < 0 ? L.min(cell, a, b) : L.max(cell, a, b);
}

interface Pending {
  readonly d: Lin;
  readonly slack: number;
  readonly sign: Sign;
}

function shifted(base: Cell, by: number, snap: ReadonlyMap<number, number> | undefined): Cell {
  const from = snap?.get(base.from) ?? base.from - by;
  const to = snap?.get(base.to) ?? base.to - by;
  return {
    from,
    to,
    mid: (from + to) / 2,
    half: (to - from) / 2,
    shift: by,
    symbol: (key) => base.symbol(`${key}@${by}`),
    share: base.share,
  };
}

interface Context {
  readonly view: View;
  readonly snaps: ReadonlyMap<number, ReadonlyMap<number, number>>;
  readonly pending: Pending[];
  readonly poison: { nan: boolean };
  readonly ambiguous: Set<string>;
}

function rangeOf(cell: Cell, x: Lin): readonly [number, number] {
  return L.range(cell, x);
}

function linVerdict(cell: Cell, d: Lin | undefined, slack: number, sign: Sign, strict: boolean, pending: Pending[], poison: { nan: boolean }): Verdict {
  if (d === undefined) return open;
  const [lo, hi] = rangeOf(cell, d);
  if (Number.isNaN(lo) || Number.isNaN(hi) || Number.isNaN(d.c)) {
    poison.nan = true;
    return open;
  }
  const v = strict ? { st: lo > 0, wt: lo > -slack, sf: hi <= 0, wf: hi <= slack } : { st: lo >= 0, wt: lo >= -slack, sf: hi < 0, wf: hi < slack };
  if (sign === 1 ? !v.wt && !v.sf : !v.wf && !v.st) pending.push({ d, slack, sign });
  return v;
}

function sqrtLin(cell: Cell, x: Lin): Lin {
  const [l, h] = rangeOf(cell, x);
  if (l > 1e-12) return L.apply(cell, x, Math.sqrt, (a, b) => [0.5 / Math.sqrt(b), 0.5 / Math.sqrt(a)]);
  const a = Math.sqrt(Math.max(0, l));
  const b = Math.sqrt(Math.max(0, h));
  return { c: (a + b) / 2, k: 0, e: [], r: (b - a) / 2, lo: a, hi: b };
}

function channelLin(cell: Cell, x: Lin): Lin {
  const [l, h] = rangeOf(cell, x);
  if (l === h) return L.lit(transfer(l));
  const fitted = L.apply(cell, x, transfer, (a, b) => {
    if (b <= threshold) return [1 / 12.92, 1 / 12.92];
    if (a >= threshold) return [slope(a), slope(b)];
    return [Math.min(1 / 12.92, slope(threshold)), Math.max(1 / 12.92, slope(b))];
  });
  return l <= threshold && h > threshold ? L.add(fitted, { c: 0, k: 0, e: [], r: jump, lo: -jump, hi: jump }) : fitted;
}

function cellDomain(ctx: Context, base: Cell, offset: number, shifts: Map<number, Domain<Lin>>): Domain<Lin> {
  const { view, pending } = ctx;
  const { ir } = view;
  const cell = offset === 0 ? base : shifted(base, offset, ctx.snaps.get(offset));
  let signals: Signals | undefined;
  const S = () => (signals ??= signalsOf(view, cell));
  const noted = <V>(found: ReadonlyArray<V>, dims: () => ReadonlyArray<string>): ReadonlyArray<V> => {
    if (found.length > 1) for (const dim of dims()) ctx.ambiguous.add(dim);
    return found;
  };
  const prop = (node: string, property: Continuous, index: number): Lin => {
    const value = view.over(node, property, cell) as Lin | ReadonlyArray<Lin>;
    return Array.isArray(value) ? (value as ReadonlyArray<Lin>)[index]! : (value as Lin);
  };
  const D: Domain<Lin> = {
    ir,
    lit: L.lit,
    time: () => L.exact(cell, cell.mid, 1),
    prop,
    edges: (node) => S().edges(node),
    opacity: (node) => S().opacity(node),
    local: (node) => prop(node, "opacity", 0),
    visible: (node) => noted(view.over(node, "visible", cell), () => view.culprits(node, "visible")),
    scale: (node, axis) => {
      const m = S().world(node);
      return sqrtLin(cell, L.add(L.sq(cell, m[axis * 2]!), L.sq(cell, m[axis * 2 + 1]!)));
    },
    chars: (node) => {
      const lengths = noted(view.over(node, "content", cell), () => view.culprits(node, "content")).map((content) => content.length);
      const [low, high] = [Math.min(...lengths), Math.max(...lengths)];
      return low === high ? L.lit(low) : { c: (low + high) / 2, k: 0, e: [], r: (high - low) / 2, lo: low, hi: high };
    },
    content: (layer) => noted(view.over(layer, "content", cell), () => view.culprits(layer, "content")),
    param: (id) => noted(view.choices(id, cell), () => [`param:${id}`]),
    clock: (id) => view.clock(id, cell),
    add: (a, b) => (finite(a) && finite(b) ? L.add(a, b) : extended(cell, a, b, (x, y) => x + y)),
    sub: (a, b) => (finite(a) && finite(b) ? L.sub(a, b) : extended(cell, a, b, (x, y) => x - y)),
    mul: (a, b) => (finite(a) && finite(b) ? L.mul(cell, a, b) : extended(cell, a, b, (x, y) => x * y)),
    min: (a, b) => (finite(a) && finite(b) ? L.min(cell, a, b) : beyond(cell, a, b, -1)),
    max: (a, b) => (finite(a) && finite(b) ? L.max(cell, a, b) : beyond(cell, a, b, 1)),
    neg: L.neg,
    abs: (a) => (finite(a) ? L.abs(cell, a) : L.lit(Math.abs(a.c))),
    sq: (a) => (finite(a) ? L.sq(cell, a) : L.lit(a.c * a.c)),
    hull: (a, b) => (finite(a) && finite(b) ? L.hull(cell, a, b) : a.c === b.c && constant(a) && constant(b) ? a : unknown),
    channel: (c) => channelLin(cell, c),
    ge: (d, slack, sign) => linVerdict(cell, d, slack, sign, false, pending, ctx.poison),
    gt: (d, slack, sign) => linVerdict(cell, d, slack, sign, true, pending, ctx.poison),
    shift: (by) => {
      if (by === 0) return D;
      const total = offset + by;
      const found = shifts.get(total);
      if (found !== undefined) return found;
      const made = cellDomain(ctx, base, total, shifts);
      shifts.set(total, made);
      return made;
    },
  };
  return D;
}

const budgetDefault = 1e5;

interface Leaf {
  readonly from: number;
  readonly to: number;
  readonly status: "pass" | "fail" | "unknown";
  readonly sharpFrom: boolean;
  readonly sharpTo: boolean;
  readonly blame?: ReadonlyMap<string, number>;
}

interface Pane {
  readonly from: number;
  readonly to: number;
  readonly sharpFrom: boolean;
  readonly sharpTo: boolean;
}

const spread = (d: Lin): number => {
  let sum = 0;
  for (let i = 1; i < d.e.length; i += 2) sum += Math.abs(d.e[i]!);
  return sum + d.r;
};

function timely(view: View, d: Lin, half: number): boolean {
  const linear = Math.abs(d.k) * half;
  let timed = linear + d.r;
  let total = linear + d.r;
  for (let i = 0; i < d.e.length; i += 2) {
    const weight = Math.abs(d.e[i + 1]!);
    total += weight;
    const key = view.blame(d.e[i]!);
    if (key === undefined || dimOf(key) === undefined) timed += weight;
  }
  return !(timed < total / 2);
}

function blameOf(view: View, pending: ReadonlyArray<Pending>, ambiguous: ReadonlySet<string>): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const { d } of pending) {
    for (let i = 0; i < d.e.length; i += 2) {
      const key = view.blame(d.e[i]!);
      const dim = key === undefined ? undefined : dimOf(key);
      if (dim !== undefined) out.set(dim, (out.get(dim) ?? 0) + Math.abs(d.e[i + 1]!));
    }
  }
  for (const dim of ambiguous) out.set(dim, Infinity);
  return out;
}

function cutsOf(p: Pending, from: number, to: number): ReadonlyArray<readonly [number, boolean]> {
  const { d, slack, sign } = p;
  if (d.k === 0 || !Number.isFinite(d.k) || !Number.isFinite(d.c)) return [];
  const inside = (t: number) => t > from && t < to && t - from > (to - from) * 1e-9 && to - t > (to - from) * 1e-9;
  const mid = (from + to) / 2;
  if (d.e.length === 0 && d.r === 0) {
    const root = mid + ((-sign * slack) / 2 - d.c) / d.k;
    return inside(root) ? [[root, true]] : [];
  }
  const R = spread(d);
  const fail = mid + (sign * -R - d.c) / d.k;
  const pass = mid + (sign * (R - slack) - d.c) / d.k;
  return [fail, pass].filter(inside).map((t) => [t, false] as const);
}

export function solve(view: View, holds: Bool, from: number, to: number, options: SolveOptions = {}): Solved {
  const budget = options.budget ?? budgetDefault;
  const { clocks, params } = footprint(view.ir, holds);
  const spannable = clocks.length === 0 && params.length === 0;
  const leaves: Leaf[] = [];
  let cells = 0;
  let complete = true;
  const fresh = (snapping: ReadonlyMap<number, ReadonlyMap<number, number>>): Context => ({ view, snaps: snapping, pending: [], poison: { nan: false }, ambiguous: new Set() });
  const coarse = (a: number, b: number): boolean => {
    if (!spannable || !(b > a) || cells >= budget) return false;
    cells++;
    const cell = view.cell(a, b);
    if (view.empty(cell)) return true;
    const v = decide(cellDomain(fresh(new Map()), cell, 0, new Map()), holds, 1);
    return v.wt;
  };
  const probe = (t: number, snapping: ReadonlyMap<number, ReadonlyMap<number, number>>) => {
    const cell = view.cell(t, t);
    if (view.empty(cell)) return { v: yes, ctx: fresh(snapping) };
    const ctx = fresh(snapping);
    return { v: decide(cellDomain(ctx, cell, 0, new Map()), holds, 1), ctx };
  };
  if (coarse(from, to)) return { fails: [], unknown: [], precision: 0, complete: true, cells, blame: new Map() };
  const { knots, snaps } = partition(view, holds, from, to);
  const { frame } = view;
  const point = (t: number) => {
    if (frame !== undefined) {
      const v = verdictAt(frame(t), holds);
      leaves.push({ from: t, to: t, status: v.wt ? "pass" : "fail", sharpFrom: true, sharpTo: true });
      return;
    }
    cells++;
    const { v, ctx } = probe(t, snaps);
    if (v.wt || v.sf) leaves.push({ from: t, to: t, status: v.wt ? "pass" : "fail", sharpFrom: true, sharpTo: true });
    else leaves.push({ from: t, to: t, status: "unknown", sharpFrom: true, sharpTo: true, blame: blameOf(view, ctx.pending, ctx.ambiguous) });
  };
  const gap = (t: number, next: number) => {
    const stack: Pane[] = [{ from: t, to: next, sharpFrom: true, sharpTo: true }];
    while (stack.length > 0) {
      const pane = stack.pop()!;
      if (cells >= budget) {
        complete = false;
        leaves.push({ ...pane, status: "unknown" });
        continue;
      }
      cells++;
      const cell = view.cell(pane.from, pane.to);
      if (view.empty(cell)) {
        leaves.push({ ...pane, status: "pass" });
        continue;
      }
      const ctx = fresh(snaps);
      const { pending, poison } = ctx;
      const v = decide(cellDomain(ctx, cell, 0, new Map()), holds, 1);
      if (v.wt || v.sf) {
        leaves.push({ ...pane, status: v.wt ? "pass" : "fail" });
        continue;
      }
      if (frame === undefined) {
        const tested = probe((pane.from + pane.to) / 2, snaps);
        if (!tested.v.wt && !tested.v.sf) {
          complete = false;
          leaves.push({ ...pane, status: "unknown", blame: blameOf(view, tested.ctx.pending, tested.ctx.ambiguous) });
          continue;
        }
      }
      if (poison.nan && pending.length === 0) {
        complete = false;
        leaves.push({ ...pane, status: "unknown", blame: blameOf(view, pending, ctx.ambiguous) });
        continue;
      }
      const width = pane.to - pane.from;
      if (!(width > (frame === undefined ? 1e-9 : 1e-12) * Math.max(1, Math.abs(pane.from)))) {
        complete = false;
        leaves.push({ ...pane, status: "unknown", blame: blameOf(view, pending, ctx.ambiguous) });
        continue;
      }
      const chosen = pending[0];
      if (chosen !== undefined && frame !== undefined && !timely(view, chosen.d, width / 2)) {
        complete = false;
        leaves.push({ ...pane, status: "unknown" });
        continue;
      }
      const cuts = chosen === undefined ? [] : cutsOf(chosen, pane.from, pane.to);
      const points: ReadonlyArray<readonly [number, boolean]> = cuts.length > 0 ? cuts.toSorted((a, b) => a[0] - b[0]) : [[(pane.from + pane.to) / 2, false]];
      const bounds: ReadonlyArray<readonly [number, boolean]> = [[pane.from, pane.sharpFrom], ...points, [pane.to, pane.sharpTo]];
      for (let j = bounds.length - 2; j >= 0; j--) {
        const [a, sa] = bounds[j]!;
        const [b, sb] = bounds[j + 1]!;
        if (b > a) stack.push({ from: a, to: b, sharpFrom: sa, sharpTo: sb });
      }
    }
  };
  const block = (i: number, j: number): void => {
    if (j - i === 1) return gap(knots[i]!, knots[j]!);
    if ((i > 0 || j < knots.length - 1) && coarse(knots[i]!, knots[j]!)) {
      leaves.push({ from: knots[i]!, to: knots[j]!, status: "pass", sharpFrom: true, sharpTo: true });
      return;
    }
    const m = (i + j) >> 1;
    block(i, m);
    point(knots[m]!);
    block(m, j);
  };
  point(knots[0]!);
  if (knots.length > 1) {
    block(0, knots.length - 1);
    point(knots[knots.length - 1]!);
  }
  return summarize(leaves, complete, cells);
}

function summarize(leaves: ReadonlyArray<Leaf>, complete: boolean, cells: number): Solved {
  const fails: Interval[] = [];
  const unknown: Interval[] = [];
  const blame = new Map<string, number>();
  let precision = 0;
  let previous: Leaf | undefined;
  for (const leaf of leaves) {
    if (leaf.blame !== undefined) for (const [dim, weight] of leaf.blame) blame.set(dim, (blame.get(dim) ?? 0) + weight);
    if (leaf.status !== "pass") {
      const list = leaf.status === "fail" ? fails : unknown;
      const last = list.at(-1);
      if (previous?.status === leaf.status && last !== undefined && last.to === leaf.from) list[list.length - 1] = { from: last.from, to: leaf.to };
      else list.push({ from: leaf.from, to: leaf.to });
    }
    if (previous !== undefined && previous.status !== leaf.status && (previous.status === "fail" || leaf.status === "fail")) {
      const other = previous.status === "fail" ? leaf : previous;
      const sharp = previous.status === "fail" ? leaf.sharpFrom : previous.sharpTo;
      if (!sharp && other.status === "pass") precision = Math.max(precision, other.to - other.from);
    }
    previous = leaf;
  }
  return { fails, unknown, precision, complete, cells, blame };
}

function partition(view: View, holds: Bool, from: number, to: number) {
  const { ir } = view;
  const { props, clocks, params } = footprint(ir, holds);
  const marks: number[] = [from, to];
  const snaps = new Map<number, Map<number, number>>();
  const add = (k: number, shift = 0) => {
    const t = k + shift;
    if (!(t > from && t < to)) return;
    marks.push(t);
    if (shift === 0) return;
    const snap = snaps.get(shift) ?? new Map<number, number>();
    snaps.set(shift, snap);
    snap.set(t, k);
  };
  for (const { layer, property, shift } of props) for (const k of Array.from(view.knots(layer, property))) add(k, shift);
  for (const { id, shift } of clocks) for (const k of Array.from(view.clockKnots(id))) add(k, shift);
  for (const { id, shift } of params) {
    if (own(ir.params, id) === undefined) throw new Error(`unknown param ${id}`);
    for (const at of Array.from(view.changes(id))) add(at, shift);
  }
  const shifts = new Set([0, ...props.map((each) => each.shift), ...clocks.map((each) => each.shift), ...params.map((each) => each.shift)]);
  for (const mark of Array.from(view.marks())) for (const shift of shifts) add(mark, shift);
  marks.sort((a, b) => a - b);
  const out: number[] = [];
  for (const t of marks) if (out.length === 0 || t !== out[out.length - 1]) out.push(t);
  return { knots: out, snaps };
}
