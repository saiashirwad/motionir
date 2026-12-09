import {
  own,
  paintMaxAlpha,
  rgbLuminance,
  rgbOver,
  srgbJump,
  srgbSlope,
  srgbThreshold,
  srgbTransfer,
  type Rgb,
} from "./evaluate.ts";
import { channels, footprint, type Bool, type Num, type Side } from "./ast.ts";
import { shiftFrame } from "./frame.ts";
import type { Color, Continuous, Paint, SceneIR } from "./ir.ts";
import * as L from "./lin.ts";
import type { Cell, Lin } from "./lin.ts";
import { dimOf } from "./region.ts";
import { signalsOf, type Signals } from "./signal.ts";
import { contains, covers, intersects, pathBounds } from "./space.ts";
import { clipsOf, isContainer, layersOf, lineage } from "./tree.ts";
import type { Box, Cause, FrameBase, Interval } from "./types.ts";
import type { View } from "./view.ts";

export interface Verdict {
  readonly wt: boolean;
  readonly wf: boolean;
  readonly st: boolean;
  readonly sf: boolean;
}

export type Causes = Map<string, readonly [Cause, number]>;

export interface Blame {
  readonly blame: ReadonlyMap<string, number>;
  readonly unblamed: number;
  readonly causes: ReadonlyMap<string, readonly [Cause, number]>;
}

export interface Solved extends Blame {
  readonly fails: ReadonlyArray<Interval>;
  readonly unknown: ReadonlyArray<Interval>;
  readonly precision: number;
  readonly complete: boolean;
  readonly cells: number;
}

function tally(into: Causes, cause: Cause, weight: number): void {
  const key = JSON.stringify(cause);
  into.set(key, [cause, (into.get(key)?.[1] ?? 0) + weight]);
}

export function absorb(
  blame: Map<string, number>,
  causes: Causes,
  from: Blame,
): void {
  for (const [dim, weight] of from.blame)
    blame.set(dim, (blame.get(dim) ?? 0) + weight);
  for (const [cause, weight] of from.causes.values())
    tally(causes, cause, weight);
}

interface SolveOptions {
  readonly budget?: number;
  readonly expired?: () => boolean;
}

const yes: Verdict = { wt: true, st: true, wf: false, sf: false };
const no: Verdict = { wt: false, st: false, wf: true, sf: true };
const open: Verdict = { wt: false, st: false, wf: false, sf: false };

const truth = (value: boolean | undefined): Verdict =>
  value === undefined ? open : value ? yes : no;

function within<V>(
  possible: ReadonlyArray<V>,
  wanted: ReadonlyArray<V>,
): Verdict {
  const hits = possible.filter((value) => wanted.includes(value)).length;
  return hits === possible.length ? yes : hits === 0 ? no : open;
}

const negate = (v: Verdict): Verdict => ({
  wt: v.wf,
  st: v.sf,
  wf: v.wt,
  sf: v.st,
});

const both = (a: Verdict, b: Verdict): Verdict => ({
  wt: a.wt && b.wt,
  st: a.st && b.st,
  wf: a.wf || b.wf,
  sf: a.sf || b.sf,
});

const either = (a: Verdict, b: Verdict): Verdict => ({
  wt: a.wt || b.wt,
  st: a.st || b.st,
  wf: a.wf && b.wf,
  sf: a.sf && b.sf,
});

function conjoinList<T>(
  items: ReadonlyArray<T>,
  evalItem: (item: T) => Verdict,
): Verdict {
  let wt = true;
  let st = true;
  let wf = false;
  let sf = false;
  for (const item of items) {
    const v = evalItem(item);
    if (v.sf && !v.wt) return no;
    wt &&= v.wt;
    st &&= v.st;
    wf ||= v.wf;
    sf ||= v.sf;
  }
  return { wt, st, wf, sf };
}

function disjoinList<T>(
  items: ReadonlyArray<T>,
  evalItem: (item: T) => Verdict,
): Verdict {
  let wf = true;
  let sf = true;
  let wt = false;
  let st = false;
  for (const item of items) {
    const v = evalItem(item);
    if (v.st && !v.wf) return yes;
    wf &&= v.wf;
    sf &&= v.sf;
    wt ||= v.wt;
    st ||= v.st;
  }
  return { wt, st, wf, sf };
}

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
  settled(id: string): ReadonlyArray<boolean>;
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
  tentative<R>(run: () => R, keep: (result: R) => boolean): R;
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
      return n.field === "opacity"
        ? D.opacity(n.layer)
        : D.scale(n.layer, n.field === "scaleX" ? 0 : 1);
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
  return conjoinList(lineage(D.ir, id), (each) => aloneOf(D, each, sign));
}

function aloneOf<T>(D: Domain<T>, id: string, sign: Sign): Verdict {
  const vis = within(D.visible(id), [true]);
  if (vis.sf && !vis.wt) return no;
  return both(vis, D.gt(D.local(id), 0, sign));
}

function hasOf<T>(D: Domain<T>, id: string, sign: Sign): Verdict {
  const layer = own(D.ir.layers, id);
  if (layer === undefined) throw new Error(`unknown layer ${id}`);
  if (layer.kind === "clip" || clipsOf(D.ir, id).length > 0) {
    const box = D.edges(id);
    if (box === undefined) return open;
    const dx = D.gt(D.sub(box.right, box.left), 0, sign);
    if (dx.sf && !dx.wt) return no;
    return both(dx, D.gt(D.sub(box.bottom, box.top), 0, sign));
  }
  if (layer.kind === "group") {
    return disjoinList(layer.children, (child) => {
      const a = aloneOf(D, child, sign);
      if (a.sf && !a.wt) return no;
      return both(a, hasOf(D, child, sign));
    });
  }
  return truth(
    layer.kind !== "path" || pathBounds(layer.segments) !== undefined,
  );
}

function decide<T>(D: Domain<T>, b: Bool, sign: Sign): Verdict {
  switch (b.kind) {
    case "const":
      return truth(b.value);
    case "ge": {
      const x = evaluate(D, b.a);
      const y = evaluate(D, b.b);
      return D.ge(
        x === undefined || y === undefined ? undefined : D.sub(x, y),
        b.slack,
        sign,
      );
    }
    case "shown":
      return shownOf(D, b.layer, sign);
    case "has":
      return hasOf(D, b.layer, sign);
    case "is":
      return within(D.param(b.param), b.values);
    case "settled":
      return within(D.settled(b.param), [true]);
    case "content":
      return within(D.content(b.layer), b.values);
    case "contrast":
      return D.frame !== undefined
        ? contrastAtPoint(D.frame, b.text, b.background, b.min, b.slack)
        : contrastOf(D, b.text, b.background, b.min, b.slack, sign);
    case "and":
      return conjoinList(b.of, (each) => decide(D, each, sign));
    case "or":
      return disjoinList(b.of, (each) => decide(D, each, sign));
    case "not":
      return negate(decide(D, b.of, sign === 1 ? -1 : 1));
  }
}

const combos = 4;

interface CandidateInfo<T> {
  readonly id: string;
  readonly chain: ReadonlyArray<string>;
  readonly fill: readonly [T, T, T, T];
}

function contrastOf<T>(
  D: Domain<T>,
  text: string,
  background: string | undefined,
  min: number,
  slack: number,
  sign: Sign,
): Verdict {
  const { ir } = D;
  const candidates = layersOf(ir, text, background);
  const box =
    background === undefined && candidates.length > 0
      ? D.edges(text)
      : undefined;
  const line = lineage(ir, text);
  const lineSet = new Set(line);
  const fixed: string[] = [];
  const partial: string[] = [];
  const maybe: string[] = [];
  const info = new Map<string, CandidateInfo<T>>();
  const colorOf = (id: string): readonly [T, T, T, T] => [
    D.prop(id, "fill", 0),
    D.prop(id, "fill", 1),
    D.prop(id, "fill", 2),
    D.prop(id, "fill", 3),
  ];

  for (const id of candidates) {
    const chain = lineage(ir, id);
    const meeting = chain.findIndex((each) => lineSet.has(each));
    const ownChain = meeting < 0 ? chain : chain.slice(0, meeting);
    const outcome = D.tentative(
      () => {
        const fillAlpha = D.prop(id, "fill", 3);
        let vis = conjoinList(ownChain, (each) => aloneOf(D, each, 1));
        if (!vis.sf || vis.wt) {
          vis = both(
            vis,
            D.gt(
              ownChain.reduce(
                (product, each) => D.mul(product, D.local(each)),
                fillAlpha,
              ),
              0,
              1,
            ),
          );
        }
        if (vis.sf && !vis.wt) return { kind: "skip" as const };
        if (background !== undefined) {
          return {
            kind: vis.st ? ("fixed" as const) : ("maybe" as const),
            fillAlpha,
          };
        }
        const around = D.edges(id);
        if (box === undefined || around === undefined)
          return { kind: "maybe" as const, fillAlpha };
        const full = conjoinList(
          [
            D.sub(box.left, around.left),
            D.sub(around.right, box.right),
            D.sub(box.top, around.top),
            D.sub(around.bottom, box.bottom),
          ],
          (d) => D.ge(d, 0, 1),
        );
        const touch = conjoinList(
          [
            D.sub(box.right, around.left),
            D.sub(around.right, box.left),
            D.sub(box.bottom, around.top),
            D.sub(around.bottom, box.top),
          ],
          (d) => D.gt(d, 0, 1),
        );
        if (touch.sf && full.sf) return { kind: "skip" as const };
        if (vis.st && full.st) return { kind: "fixed" as const, fillAlpha };
        if (vis.st && touch.st && full.sf)
          return { kind: "partial" as const, fillAlpha };
        return { kind: "maybe" as const, fillAlpha };
      },
      (result) => result.kind === "maybe",
    );
    if (outcome.kind === "skip") continue;
    if (outcome.kind === "fixed") fixed.push(id);
    else if (outcome.kind === "partial") partial.push(id);
    else maybe.push(id);
    info.set(id, {
      id,
      chain,
      fill: [
        D.prop(id, "fill", 0),
        D.prop(id, "fill", 1),
        D.prop(id, "fill", 2),
        outcome.fillAlpha,
      ],
    });
  }
  const hidden = negate(shownOf(D, text, sign === 1 ? -1 : 1));
  if (hidden.st && !hidden.wf) return yes;
  const varying = partial.length === 1 ? maybe : [...maybe, ...partial];
  const singlePartial = partial.length === 1 ? partial[0]! : undefined;
  if (varying.length + (singlePartial === undefined ? 0 : 1) > combos)
    return either(hidden, open);
  const textFill = colorOf(text);
  const evalChosen = (chosen: ReadonlySet<string>) => {
    const active: CandidateInfo<T>[] = [];
    for (const id of candidates) if (chosen.has(id)) active.push(info.get(id)!);
    return composite(D, text, line, textFill, active, min, slack, sign);
  };
  const verdicts: Verdict[] = [];
  for (let mask = 0; mask < 1 << varying.length; mask++) {
    const chosen = new Set(fixed);
    for (let i = 0; i < varying.length; i++)
      if (mask & (1 << i)) chosen.add(varying[i]!);
    if (singlePartial === undefined) {
      verdicts.push(evalChosen(chosen));
    } else {
      const without = evalChosen(chosen);
      chosen.add(singlePartial);
      verdicts.push(both(without, evalChosen(chosen)));
    }
  }
  return either(hidden, meet(verdicts));
}

function composite<T>(
  D: Domain<T>,
  text: string,
  textLine: ReadonlyArray<string>,
  textFill: readonly [T, T, T, T],
  layers: ReadonlyArray<CandidateInfo<T>>,
  min: number,
  slack: number,
  sign: Sign,
): Verdict {
  const common =
    layers.length === 0
      ? undefined
      : textLine.find((candidate) =>
          layers.every((layer) => layer.chain.includes(candidate)),
        );
  const one = D.lit(1);
  const relative = (id: string, chain: ReadonlyArray<string>): T => {
    if (common === undefined) return D.opacity(id);
    let product = one;
    const stop = chain.indexOf(common);
    for (let i = 0; i < stop; i++) product = D.mul(product, D.local(chain[i]!));
    return product;
  };
  const over = (
    c: readonly [T, T, T, T],
    alpha: T,
    below: readonly [T, T, T],
  ): readonly [T, T, T] => {
    const rest = D.sub(one, alpha);
    return [
      D.add(D.mul(c[0], alpha), D.mul(below[0], rest)),
      D.add(D.mul(c[1], alpha), D.mul(below[1], rest)),
      D.add(D.mul(c[2], alpha), D.mul(below[2], rest)),
    ];
  };
  const alpha = D.mul(textFill[3], relative(text, textLine));
  let backdrop: readonly [T, T, T] = [one, one, one];
  for (const layer of layers) {
    backdrop = over(
      layer.fill,
      D.mul(layer.fill[3], relative(layer.id, layer.chain)),
      backdrop,
    );
  }
  const foreground = over(textFill, alpha, backdrop);
  const luminance = ([r, g, b]: readonly [T, T, T]): T =>
    D.add(
      D.add(
        D.mul(D.lit(0.2126), D.channel(r)),
        D.mul(D.lit(0.7152), D.channel(g)),
      ),
      D.mul(D.lit(0.0722), D.channel(b)),
    );
  const a = D.add(luminance(foreground), D.lit(0.05));
  const b = D.add(luminance(backdrop), D.lit(0.05));
  const m = D.lit(min);
  const ratio = either(
    D.ge(D.sub(a, D.mul(m, b)), slack, sign),
    D.ge(D.sub(b, D.mul(m, a)), slack, sign),
  );
  return either(negate(D.gt(alpha, 0, sign === 1 ? -1 : 1)), ratio);
}

const pointVerdict = (d: number, slack: number, strict: boolean): Verdict =>
  Number.isNaN(d)
    ? open
    : strict
      ? { st: d > 0, wt: d > -slack, sf: d <= 0, wf: d <= slack }
      : { st: d >= 0, wt: d >= -slack, sf: d < 0, wf: d < slack };

interface ActiveLayer {
  readonly id: string;
  readonly chain: ReadonlyArray<string>;
}

interface ContrastSample {
  readonly contrast: number;
  readonly foreground: Rgb;
  readonly backdrop: Rgb;
  readonly a: number;
  readonly b: number;
}

export interface PointContrast {
  readonly contrast: number;
  readonly foreground: Rgb;
  readonly backdrop: Rgb;
  readonly background: ReadonlyArray<string>;
  readonly a: number;
  readonly b: number;
}

const lerpColor = (c0: Color, c1: Color, u: number): Color => [
  c0[0] + (c1[0] - c0[0]) * u,
  c0[1] + (c1[1] - c0[1]) * u,
  c0[2] + (c1[2] - c0[2]) * u,
  c0[3] + (c1[3] - c0[3]) * u,
];

function paintSegments(paint: Paint): ReadonlyArray<readonly [Color, Color]> {
  if (paint.kind === "solid") return [[paint.color, paint.color]];
  const { stops } = paint;
  if (stops.length <= 1) return [[stops[0]![1], stops[0]![1]]];
  return stops.slice(1).map((stop, i) => [stops[i]![1], stop[1]] as const);
}

function samplePaintPoints(paint: Paint): ReadonlyArray<Color> {
  if (paint.kind === "solid") return [paint.color];
  const out: Color[] = [];
  for (const [c0, c1] of paintSegments(paint)) {
    out.push(c0, lerpColor(c0, c1, 0.5), c1);
  }
  return out;
}

function pruneBackdrops(backdrops: ReadonlyArray<Rgb>): ReadonlyArray<Rgb> {
  if (backdrops.length <= 8) return backdrops;
  const sorted = backdrops
    .map((rgb) => [rgbLuminance(rgb), rgb] as const)
    .sort((a, b) => a[0] - b[0]);
  const out: Rgb[] = [];
  for (let i = 0; i < 8; i++) {
    const idx = Math.round((i * (sorted.length - 1)) / 7);
    out.push(sorted[idx]![1]);
  }
  return out;
}

function paintMinAlpha(paint: Paint): number {
  if (paint.kind === "solid") return paint.color[3];
  let lo = Infinity;
  for (const [, color] of paint.stops) if (color[3] < lo) lo = color[3];
  return lo;
}

function evalPair(
  fill: Color,
  textRel: number,
  backdrop: Rgb,
): ContrastSample | undefined {
  const alpha = fill[3] * textRel;
  if (!(alpha > 0)) return undefined;
  const foreground = rgbOver(fill, alpha, backdrop);
  const a = rgbLuminance(foreground) + 0.05;
  const b = rgbLuminance(backdrop) + 0.05;
  return {
    contrast: Math.max(a, b) / Math.min(a, b),
    foreground,
    backdrop,
    a,
    b,
  };
}

const phi = (Math.sqrt(5) - 1) / 2;

function minimizeSegment(
  evalAt: (u: number) => ContrastSample | undefined,
): ContrastSample | undefined {
  const steps = 16;
  let best: ContrastSample | undefined;
  let bestK = 0;
  const pick = (candidate: ContrastSample | undefined) => {
    if (
      candidate !== undefined &&
      (best === undefined || candidate.contrast < best.contrast)
    )
      best = candidate;
  };
  const grid: Array<ContrastSample | undefined> = [];
  for (let k = 0; k <= steps; k++) {
    const s = evalAt(k / steps);
    grid.push(s);
    if (s !== undefined && (best === undefined || s.contrast < best.contrast)) {
      best = s;
      bestK = k;
    }
  }
  for (let k = 0; k < steps; k++) {
    const r0 = grid[k];
    const r1 = grid[k + 1];
    if (r0 === undefined || r1 === undefined) continue;
    const d0 = r0.a - r0.b;
    const d1 = r1.a - r1.b;
    if (d0 * d1 <= 0 && (d0 !== 0 || d1 !== 0)) {
      let lo = k / steps;
      let hi = (k + 1) / steps;
      let fLo = d0;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        const s = evalAt(mid);
        if (s === undefined) break;
        pick(s);
        const dm = s.a - s.b;
        if (fLo * dm <= 0) hi = mid;
        else {
          lo = mid;
          fLo = dm;
        }
      }
    }
  }
  if (best === undefined) return undefined;
  let lo = Math.max(0, (bestK - 1) / steps);
  let hi = Math.min(1, (bestK + 1) / steps);
  let x1 = hi - phi * (hi - lo);
  let x2 = lo + phi * (hi - lo);
  let f1 = evalAt(x1);
  let f2 = evalAt(x2);
  pick(f1);
  pick(f2);
  for (let i = 0; i < 24; i++) {
    const c1 = f1?.contrast ?? Infinity;
    const c2 = f2?.contrast ?? Infinity;
    if (c1 < c2) {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - phi * (hi - lo);
      f1 = evalAt(x1);
      pick(f1);
    } else {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + phi * (hi - lo);
      f2 = evalAt(x2);
      pick(f2);
    }
  }
  return best;
}

function uniqueSorted(values: ReadonlyArray<number>): ReadonlyArray<number> {
  const sorted = values.toSorted((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted)
    if (out.length === 0 || v > out[out.length - 1]!) out.push(v);
  return out;
}

function activeStacksAt(
  frame: FrameBase,
  text: string,
  background: string | undefined,
): ReadonlyArray<ReadonlyArray<ActiveLayer>> {
  const ir = frame.scene;
  const box = frame.bounds(text);
  const line = lineage(ir, text);
  const lineSet = new Set(line);
  const fixed = new Set<string>();
  const partial: Array<{ readonly id: string; readonly around: Box }> = [];
  const entries = new Map<string, ActiveLayer>();
  const ordered: string[] = [];

  for (const id of layersOf(ir, text, background)) {
    const chain = lineage(ir, id);
    const meeting = chain.findIndex((each) => lineSet.has(each));
    const ownChain = meeting < 0 ? chain : chain.slice(0, meeting);
    if (
      !ownChain.every(
        (each) =>
          frame.value(each, "visible") && frame.value(each, "opacity") > 0,
      )
    )
      continue;
    const alpha = ownChain.reduce(
      (product, each) => product * frame.value(each, "opacity"),
      paintMaxAlpha(frame.value(id, "fill")),
    );
    if (!(alpha > 0)) continue;
    if (background !== undefined) {
      fixed.add(id);
      ordered.push(id);
      entries.set(id, { id, chain });
      continue;
    }
    const around = frame.bounds(id);
    if (box === undefined || around === undefined) continue;
    if (contains(around, box)) {
      fixed.add(id);
      ordered.push(id);
      entries.set(id, { id, chain });
    } else if (intersects(around, box)) {
      partial.push({ id, around });
      ordered.push(id);
      entries.set(id, { id, chain });
    }
  }

  if (partial.length === 0 || box === undefined)
    return [ordered.map((id) => entries.get(id)!)];

  const clipX = (x: number) => Math.max(box.min[0], Math.min(box.max[0], x));
  const clipY = (y: number) => Math.max(box.min[1], Math.min(box.max[1], y));
  const xs = uniqueSorted([
    box.min[0],
    box.max[0],
    ...partial.flatMap(({ around }) => [
      clipX(around.min[0]),
      clipX(around.max[0]),
    ]),
  ]);
  const ys = uniqueSorted([
    box.min[1],
    box.max[1],
    ...partial.flatMap(({ around }) => [
      clipY(around.min[1]),
      clipY(around.max[1]),
    ]),
  ]);
  const sampleX =
    xs.length === 1 ? [xs[0]!] : xs.slice(1).map((x, i) => (xs[i]! + x) / 2);
  const sampleY =
    ys.length === 1 ? [ys[0]!] : ys.slice(1).map((y, i) => (ys[i]! + y) / 2);

  const seen = new Set<string>();
  const stacks: Array<ReadonlyArray<ActiveLayer>> = [];
  for (const mx of sampleX) {
    for (const my of sampleY) {
      const chosen = new Set(fixed);
      let key = "";
      for (let i = 0; i < partial.length; i++) {
        if (covers(partial[i]!.around, [mx, my])) {
          chosen.add(partial[i]!.id);
          key += `${i},`;
        }
      }
      if (seen.has(key)) continue;
      seen.add(key);
      stacks.push(
        ordered.filter((id) => chosen.has(id)).map((id) => entries.get(id)!),
      );
    }
  }
  return stacks;
}

function worstOnStack(
  frame: FrameBase,
  text: string,
  line: ReadonlyArray<string>,
  active: ReadonlyArray<ActiveLayer>,
): ContrastSample | undefined {
  const common =
    active.length === 0
      ? undefined
      : line.find((candidate) =>
          active.every((entry) => entry.chain.includes(candidate)),
        );
  const relative = (id: string, chain: ReadonlyArray<string>): number => {
    if (common === undefined) return frame.opacity(id);
    let product = 1;
    const stop = chain.indexOf(common);
    for (let i = 0; i < stop; i++) product *= frame.value(chain[i]!, "opacity");
    return product;
  };
  const allFills = active.map((entry) => ({
    rel: relative(entry.id, entry.chain),
    paint: frame.value(entry.id, "fill"),
  }));
  let opaqueStart = 0;
  for (let i = allFills.length - 1; i >= 0; i--) {
    const { rel, paint } = allFills[i]!;
    if (paintMinAlpha(paint) * rel >= 1) {
      opaqueStart = i;
      break;
    }
  }
  const fills = opaqueStart > 0 ? allFills.slice(opaqueStart) : allFills;
  const textRel = relative(text, line);
  const textPaint = frame.value(text, "fill");
  let lastGrad = textPaint.kind === "solid" ? -1 : fills.length;
  if (lastGrad < 0) {
    for (let i = fills.length - 1; i >= 0; i--) {
      if (fills[i]!.paint.kind !== "solid") {
        lastGrad = i;
        break;
      }
    }
  }
  if (lastGrad < 0) {
    let backdrop: Rgb = [1, 1, 1];
    for (const { rel, paint } of fills) {
      const color = (paint as Extract<Paint, { kind: "solid" }>).color;
      backdrop = rgbOver(color, color[3] * rel, backdrop);
    }
    return evalPair(
      (textPaint as Extract<Paint, { kind: "solid" }>).color,
      textRel,
      backdrop,
    );
  }
  let best: ContrastSample | undefined;
  const pick = (candidate: ContrastSample | undefined) => {
    if (
      candidate !== undefined &&
      (best === undefined || candidate.contrast < best.contrast)
    )
      best = candidate;
  };
  if (lastGrad === fills.length) {
    let backdrops: ReadonlyArray<Rgb> = [[1, 1, 1]];
    for (const { rel, paint } of fills) {
      const colors = samplePaintPoints(paint);
      backdrops = pruneBackdrops(
        backdrops.flatMap((below) =>
          colors.map((color) => rgbOver(color, color[3] * rel, below)),
        ),
      );
    }
    const textSegs = paintSegments(textPaint);
    for (const backdrop of backdrops) {
      for (const [f0, f1] of textSegs) {
        pick(
          minimizeSegment((u) =>
            evalPair(lerpColor(f0, f1, u), textRel, backdrop),
          ),
        );
      }
    }
    return best;
  }
  let belows: ReadonlyArray<Rgb> = [[1, 1, 1]];
  for (let i = 0; i < lastGrad; i++) {
    const { rel, paint } = fills[i]!;
    const colors = samplePaintPoints(paint);
    belows = pruneBackdrops(
      belows.flatMap((below) =>
        colors.map((color) => rgbOver(color, color[3] * rel, below)),
      ),
    );
  }
  const gradLayer = fills[lastGrad]!;
  const above = fills.slice(lastGrad + 1).map(({ rel, paint }) => ({
    rel,
    color: (paint as Extract<Paint, { kind: "solid" }>).color,
  }));
  const textColor = (textPaint as Extract<Paint, { kind: "solid" }>).color;
  for (const below of belows) {
    for (const [c0, c1] of paintSegments(gradLayer.paint)) {
      pick(
        minimizeSegment((u) => {
          const c = lerpColor(c0, c1, u);
          let bg = rgbOver(c, c[3] * gradLayer.rel, below);
          for (const top of above)
            bg = rgbOver(top.color, top.color[3] * top.rel, bg);
          return evalPair(textColor, textRel, bg);
        }),
      );
    }
  }
  return best;
}

export function worstContrastAt(
  frame: FrameBase,
  text: string,
  background: string | undefined,
): PointContrast | undefined {
  const line = lineage(frame.scene, text);
  let best: PointContrast | undefined;
  for (const active of activeStacksAt(frame, text, background)) {
    const sample = worstOnStack(frame, text, line, active);
    if (sample === undefined) continue;
    if (best === undefined || sample.contrast < best.contrast) {
      best = {
        ...sample,
        background: active.map((entry) => entry.id),
      };
    }
  }
  return best;
}

function contrastAtPoint(
  frame: FrameBase,
  text: string,
  background: string | undefined,
  min: number,
  slack: number,
): Verdict {
  if (!frame.visible(text)) return yes;
  const line = lineage(frame.scene, text);
  const stacks = activeStacksAt(frame, text, background);
  return conjoinList(stacks, (active) => {
    const sample = worstOnStack(frame, text, line, active);
    if (sample === undefined) return yes;
    return either(
      pointVerdict(sample.a - min * sample.b, slack, false),
      pointVerdict(sample.b - min * sample.a, slack, false),
    );
  });
}

const nowhere: Edges<number> = {
  left: Infinity,
  top: Infinity,
  right: -Infinity,
  bottom: -Infinity,
};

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
        if (
          !frame.value(child, "visible") ||
          !(frame.value(child, "opacity") > 0)
        )
          continue;
        const box = of(child);
        made = {
          left: Math.min(made.left, box.left),
          top: Math.min(made.top, box.top),
          right: Math.max(made.right, box.right),
          bottom: Math.max(made.bottom, box.bottom),
        };
      }
    } else {
      const box = frame.bounds(id);
      if (box !== undefined)
        made = {
          left: box.min[0],
          top: box.min[1],
          right: box.max[0],
          bottom: box.max[1],
        };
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
        return paint.kind === "solid"
          ? paint.color[index]!
          : paint.stops[0]![1][index]!;
      }
      const value = frame.value(layer, property) as
        | number
        | ReadonlyArray<number>;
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
    settled: (id) => [frame.settled(id)],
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
    channel: srgbTransfer,
    ge: (d, slack) => (d === undefined ? open : pointVerdict(d, slack, false)),
    gt: (d, slack) => (d === undefined ? open : pointVerdict(d, slack, true)),
    shift: (by) => pointDomain(shiftFrame(frame, -by)),
    tentative: (run) => run(),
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

const finite = (x: Lin): boolean => Number.isFinite(x.c);

function extended(
  cell: Cell,
  a: Lin,
  b: Lin,
  f: (x: number, y: number) => number,
): Lin {
  if ((!finite(a) && !L.isConstant(a)) || (!finite(b) && !L.isConstant(b)))
    return L.unbounded;
  const [al, ah] = finite(a) ? L.range(cell, a) : [a.c, a.c];
  const [bl, bh] = finite(b) ? L.range(cell, b) : [b.c, b.c];
  const first = f(al, bl);
  const rest = [f(al, bh), f(ah, bl), f(ah, bh)];
  return rest.every(
    (v) => Object.is(v, first) || (Number.isNaN(v) && Number.isNaN(first)),
  )
    ? L.lit(first)
    : L.unbounded;
}

function beyond(cell: Cell, a: Lin, b: Lin, sign: 1 | -1): Lin {
  if ((!finite(a) && !L.isConstant(a)) || (!finite(b) && !L.isConstant(b)))
    return L.unbounded;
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

function shifted(
  base: Cell,
  by: number,
  snap: ReadonlyMap<number, number> | undefined,
): Cell {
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

type Culprit = Cause & { readonly param: string };

interface Context {
  readonly view: View;
  readonly snaps: ReadonlyMap<number, ReadonlyMap<number, number>>;
  readonly pending: Pending[];
  readonly poison: { nan: boolean };
  readonly ambiguous: Culprit[];
}

function linVerdict(
  cell: Cell,
  d: Lin | undefined,
  slack: number,
  sign: Sign,
  strict: boolean,
  pending: Pending[],
  poison: { nan: boolean },
): Verdict {
  if (d === undefined) return open;
  const [lo, hi] = L.range(cell, d);
  if (Number.isNaN(lo) || Number.isNaN(hi) || Number.isNaN(d.c)) {
    poison.nan = true;
    return open;
  }
  const openAffine =
    strict && cell.to > cell.from && d.e.length === 0 && d.r === 0 && d.k !== 0;
  const affineLo = d.c - Math.abs(d.k) * cell.half;
  const v = strict
    ? {
        st: lo > 0 || (openAffine && affineLo >= 0),
        wt: lo > -slack || (openAffine && affineLo >= -slack),
        sf: hi <= 0,
        wf: hi <= slack,
      }
    : { st: lo >= 0, wt: lo >= -slack, sf: hi < 0, wf: hi < slack };
  if (sign === 1 ? !v.wt && !v.sf : !v.wf && !v.st)
    pending.push({ d, slack, sign });
  return v;
}

function sqrtLin(cell: Cell, x: Lin): Lin {
  const [l, h] = L.range(cell, x);
  if (l > 1e-12)
    return L.apply(cell, x, Math.sqrt, (a, b) => [
      0.5 / Math.sqrt(b),
      0.5 / Math.sqrt(a),
    ]);
  const a = Math.sqrt(Math.max(0, l));
  const b = Math.sqrt(Math.max(0, h));
  return { c: (a + b) / 2, k: 0, e: [], r: (b - a) / 2, lo: a, hi: b };
}

function channelLin(cell: Cell, x: Lin): Lin {
  const [l, h] = L.range(cell, x);
  if (l === h) return L.lit(srgbTransfer(l));
  const fitted = L.apply(cell, x, srgbTransfer, (a, b) => {
    if (b <= srgbThreshold) return [1 / 12.92, 1 / 12.92];
    if (a >= srgbThreshold) return [srgbSlope(a), srgbSlope(b)];
    return [
      Math.min(1 / 12.92, srgbSlope(srgbThreshold)),
      Math.max(1 / 12.92, srgbSlope(b)),
    ];
  });
  return l <= srgbThreshold && h > srgbThreshold
    ? L.add(fitted, {
        c: 0,
        k: 0,
        e: [],
        r: srgbJump,
        lo: -srgbJump,
        hi: srgbJump,
      })
    : fitted;
}

function cellDomain(
  ctx: Context,
  base: Cell,
  offset: number,
  shifts: Map<number, Domain<Lin>>,
): Domain<Lin> {
  const { view, pending } = ctx;
  const { ir } = view;
  const cell =
    offset === 0 ? base : shifted(base, offset, ctx.snaps.get(offset));
  let signals: Signals | undefined;
  const S = () => (signals ??= signalsOf(view, cell));
  const noted = <V>(
    found: ReadonlyArray<V>,
    causes: () => ReadonlyArray<Culprit>,
  ): ReadonlyArray<V> => {
    if (found.length > 1) ctx.ambiguous.push(...causes());
    return found;
  };
  const culprits = (layer: string, property: "visible" | "content") => () =>
    view
      .culprits(layer, property)
      .map((param): Culprit => ({ kind: "property", layer, property, param }));
  const prop = (node: string, property: Continuous, index: number): Lin => {
    const value = view.over(node, property, cell) as Lin | ReadonlyArray<Lin>;
    return Array.isArray(value)
      ? (value as ReadonlyArray<Lin>)[index]!
      : (value as Lin);
  };
  const D: Domain<Lin> = {
    ir,
    lit: L.lit,
    time: () => L.exact(cell, cell.mid, 1),
    prop,
    edges: (node) => S().edges(node),
    opacity: (node) => S().opacity(node),
    local: (node) => prop(node, "opacity", 0),
    visible: (node) =>
      noted(view.over(node, "visible", cell), culprits(node, "visible")),
    scale: (node, axis) => {
      const m = S().world(node);
      return sqrtLin(
        cell,
        L.add(L.sq(cell, m[axis * 2]!), L.sq(cell, m[axis * 2 + 1]!)),
      );
    },
    chars: (node) => {
      const lengths = noted(
        view.over(node, "content", cell),
        culprits(node, "content"),
      ).map((content) => content.length);
      const [low, high] = [Math.min(...lengths), Math.max(...lengths)];
      return low === high
        ? L.lit(low)
        : {
            c: (low + high) / 2,
            k: 0,
            e: [],
            r: (high - low) / 2,
            lo: low,
            hi: high,
          };
    },
    content: (layer) =>
      noted(view.over(layer, "content", cell), culprits(layer, "content")),
    param: (id) =>
      noted(view.choices(id, cell), () => [{ kind: "param", param: id }]),
    settled: (id) =>
      noted(view.settled(id, cell), () => [{ kind: "param", param: id }]),
    clock: (id) => view.clock(id, cell),
    add: (a, b) =>
      finite(a) && finite(b)
        ? L.add(a, b)
        : extended(cell, a, b, (x, y) => x + y),
    sub: (a, b) =>
      finite(a) && finite(b)
        ? L.tightenDiff(cell, a, b, L.sub(a, b))
        : extended(cell, a, b, (x, y) => x - y),
    mul: (a, b) =>
      finite(a) && finite(b)
        ? L.mul(cell, a, b)
        : extended(cell, a, b, (x, y) => x * y),
    min: (a, b) =>
      finite(a) && finite(b) ? L.min(cell, a, b) : beyond(cell, a, b, -1),
    max: (a, b) =>
      finite(a) && finite(b) ? L.max(cell, a, b) : beyond(cell, a, b, 1),
    neg: L.neg,
    abs: (a) => (finite(a) ? L.abs(cell, a) : L.lit(Math.abs(a.c))),
    sq: (a) => (finite(a) ? L.sq(cell, a) : L.lit(a.c * a.c)),
    hull: (a, b) =>
      finite(a) && finite(b)
        ? L.hull(cell, a, b)
        : a.c === b.c && L.isConstant(a) && L.isConstant(b)
          ? a
          : L.unbounded,
    channel: (c) => channelLin(cell, c),
    ge: (d, slack, sign) =>
      linVerdict(cell, d, slack, sign, false, pending, ctx.poison),
    gt: (d, slack, sign) =>
      linVerdict(cell, d, slack, sign, true, pending, ctx.poison),
    shift: (by) => {
      if (by === 0) return D;
      const total = offset + by;
      const found = shifts.get(total);
      if (found !== undefined) return found;
      const made = cellDomain(ctx, base, total, shifts);
      shifts.set(total, made);
      return made;
    },
    tentative: (run, keep) => {
      const pendingMark = ctx.pending.length;
      const ambiguousMark = ctx.ambiguous.length;
      const poisonMark = ctx.poison.nan;
      const result = run();
      if (!keep(result)) {
        ctx.pending.length = pendingMark;
        ctx.ambiguous.length = ambiguousMark;
        ctx.poison.nan = poisonMark;
      }
      return result;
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
  readonly blame?: Blame;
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

function blameOf(view: View, ctx: Context): Blame {
  const blame = new Map<string, number>();
  const causes: Causes = new Map();
  let unblamed = 0;
  for (const { d } of ctx.pending) {
    unblamed += d.r;
    for (let i = 0; i < d.e.length; i += 2) {
      const weight = Math.abs(d.e[i + 1]!);
      const key = view.blame(d.e[i]!);
      const dim = key === undefined ? undefined : dimOf(key);
      if (dim === undefined) unblamed += weight;
      else blame.set(dim, (blame.get(dim) ?? 0) + weight);
      const cause = view.cause(d.e[i]!);
      if (cause !== undefined) tally(causes, cause, weight);
    }
  }
  for (const cause of ctx.ambiguous) {
    blame.set(`param:${cause.param}`, Infinity);
    tally(causes, cause, Infinity);
  }
  if (ctx.poison.nan || (unblamed > 0 && causes.size === 0))
    for (const cause of view.loose()) tally(causes, cause, Infinity);
  return { blame, unblamed, causes };
}

function cutsOf(
  p: Pending,
  from: number,
  to: number,
): ReadonlyArray<readonly [number, boolean]> {
  const { d, slack, sign } = p;
  if (d.k === 0 || !Number.isFinite(d.k) || !Number.isFinite(d.c)) return [];
  const inside = (t: number) =>
    t > from &&
    t < to &&
    t - from > (to - from) * 1e-9 &&
    to - t > (to - from) * 1e-9;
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

export function solve(
  view: View,
  holds: Bool,
  from: number,
  to: number,
  options: SolveOptions = {},
): Solved {
  const budget = options.budget ?? budgetDefault;
  const spent = () => cells >= budget || options.expired?.() === true;
  const { clocks, params } = footprint(view.ir, holds);
  const spannable = clocks.length === 0 && params.length === 0;
  const leaves: Leaf[] = [];
  let cells = 0;
  let complete = true;
  const fresh = (
    snapping: ReadonlyMap<number, ReadonlyMap<number, number>>,
  ): Context => ({
    view,
    snaps: snapping,
    pending: [],
    poison: { nan: false },
    ambiguous: [],
  });
  const coarse = (a: number, b: number): boolean => {
    if (!spannable || !(b > a) || spent()) return false;
    cells++;
    const cell = view.cell(a, b);
    if (view.empty(cell)) return true;
    const v = decide(
      cellDomain(fresh(new Map()), cell, 0, new Map()),
      holds,
      1,
    );
    return v.wt;
  };
  const probe = (
    t: number,
    snapping: ReadonlyMap<number, ReadonlyMap<number, number>>,
  ) => {
    const cell = view.cell(t, t);
    if (view.empty(cell)) return { v: yes, ctx: fresh(snapping) };
    const ctx = fresh(snapping);
    return { v: decide(cellDomain(ctx, cell, 0, new Map()), holds, 1), ctx };
  };
  if (coarse(from, to)) {
    const ok = (t: number) =>
      view.frame !== undefined
        ? verdictAt(view.frame(t), holds).wt
        : (cells++, probe(t, new Map()).v.wt);
    if (ok(from) && ok(to))
      return {
        fails: [],
        unknown: [],
        precision: 0,
        complete: true,
        cells,
        blame: new Map(),
        unblamed: 0,
        causes: new Map(),
      };
  }
  const { knots, snaps } = partition(view, holds, from, to);
  const { frame } = view;
  const point = (t: number) => {
    if (frame !== undefined) {
      const v = verdictAt(frame(t), holds);
      leaves.push({
        from: t,
        to: t,
        status: v.wt ? "pass" : "fail",
        sharpFrom: true,
        sharpTo: true,
      });
      return;
    }
    cells++;
    const { v, ctx } = probe(t, snaps);
    if (v.wt || v.sf)
      leaves.push({
        from: t,
        to: t,
        status: v.wt ? "pass" : "fail",
        sharpFrom: true,
        sharpTo: true,
      });
    else
      leaves.push({
        from: t,
        to: t,
        status: "unknown",
        sharpFrom: true,
        sharpTo: true,
        blame: blameOf(view, ctx),
      });
  };
  const gap = (t: number, next: number) => {
    const stack: Pane[] = [
      { from: t, to: next, sharpFrom: true, sharpTo: true },
    ];
    while (stack.length > 0) {
      const pane = stack.pop()!;
      if (spent()) {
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
          leaves.push({
            ...pane,
            status: "unknown",
            blame: blameOf(view, tested.ctx),
          });
          continue;
        }
      }
      if (poison.nan && pending.length === 0) {
        complete = false;
        leaves.push({
          ...pane,
          status: "unknown",
          blame: blameOf(view, ctx),
        });
        continue;
      }
      const width = pane.to - pane.from;
      if (
        !(
          width >
          (frame === undefined ? 1e-9 : 1e-12) *
            Math.max(1, Math.abs(pane.from))
        )
      ) {
        complete = false;
        leaves.push({
          ...pane,
          status: "unknown",
          blame: blameOf(view, ctx),
        });
        continue;
      }
      const chosen = pending[0];
      if (
        chosen !== undefined &&
        frame !== undefined &&
        !timely(view, chosen.d, width / 2)
      ) {
        complete = false;
        leaves.push({ ...pane, status: "unknown" });
        continue;
      }
      const cuts =
        chosen === undefined ? [] : cutsOf(chosen, pane.from, pane.to);
      const points: ReadonlyArray<readonly [number, boolean]> =
        cuts.length > 0
          ? cuts.toSorted((a, b) => a[0] - b[0])
          : [[(pane.from + pane.to) / 2, false]];
      const bounds: ReadonlyArray<readonly [number, boolean]> = [
        [pane.from, pane.sharpFrom],
        ...points,
        [pane.to, pane.sharpTo],
      ];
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
      leaves.push({
        from: knots[i]!,
        to: knots[j]!,
        status: "pass",
        sharpFrom: true,
        sharpTo: true,
      });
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

function summarize(
  leaves: ReadonlyArray<Leaf>,
  complete: boolean,
  cells: number,
): Solved {
  const fails: Interval[] = [];
  const unknown: Interval[] = [];
  const blame = new Map<string, number>();
  const causes: Causes = new Map();
  let unblamed = 0;
  let precision = 0;
  let previous: Leaf | undefined;
  for (const leaf of leaves) {
    if (leaf.blame !== undefined) {
      absorb(blame, causes, leaf.blame);
      unblamed += leaf.blame.unblamed;
    }
    if (leaf.status !== "pass") {
      const list = leaf.status === "fail" ? fails : unknown;
      const last = list.at(-1);
      if (
        previous?.status === leaf.status &&
        last !== undefined &&
        last.to === leaf.from
      )
        list[list.length - 1] = { from: last.from, to: leaf.to };
      else list.push({ from: leaf.from, to: leaf.to });
    }
    if (
      previous !== undefined &&
      previous.status !== leaf.status &&
      (previous.status === "fail" || leaf.status === "fail")
    ) {
      const other = previous.status === "fail" ? leaf : previous;
      const sharp =
        previous.status === "fail" ? leaf.sharpFrom : previous.sharpTo;
      if (!sharp && other.status === "pass")
        precision = Math.max(precision, other.to - other.from);
    }
    previous = leaf;
  }
  return {
    fails,
    unknown,
    precision,
    complete,
    cells,
    blame,
    unblamed,
    causes,
  };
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
  const addAll = (list: ArrayLike<number>, shift: number) => {
    for (let i = 0; i < list.length; i++) add(list[i]!, shift);
  };
  for (const { layer, property, shift } of props)
    addAll(view.knots(layer, property), shift);
  for (const { id, shift } of clocks) addAll(view.clockKnots(id), shift);
  for (const { id, shift } of params) {
    if (own(ir.params, id) === undefined)
      throw new Error(`unknown param ${id}`);
    addAll(view.changes(id), shift);
  }
  const shifts = new Set([
    0,
    ...props.map((each) => each.shift),
    ...clocks.map((each) => each.shift),
    ...params.map((each) => each.shift),
  ]);
  const viewMarks = view.marks();
  for (let i = 0; i < viewMarks.length; i++)
    for (const shift of shifts) add(viewMarks[i]!, shift);
  marks.sort((a, b) => a - b);
  const out: number[] = [];
  for (const t of marks)
    if (out.length === 0 || t !== out[out.length - 1]) out.push(t);
  return { knots: out, snaps };
}
