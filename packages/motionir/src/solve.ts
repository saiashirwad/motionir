import { channels, footprint, type Bool, type Num, type Side } from "./ast.ts";
import {
  own,
  paintMaxAlpha,
  rgbLuminance,
  rgbOver,
  type Rgb,
} from "./evaluate.ts";
import { shiftFrame } from "./frame.ts";
import type { Color, Paint } from "./ir.ts";
import type { Timeline } from "./motion.ts";
import { contains, covers, intersects, pathBounds } from "./space.ts";
import { clipsOf, isContainer, layersOf, lineage } from "./tree.ts";
import type { Box, FrameBase, Interval } from "./types.ts";

interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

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

const phi = (Math.sqrt(5) - 1) / 2;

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

const nowhere: Edges = {
  left: Infinity,
  top: Infinity,
  right: -Infinity,
  bottom: -Infinity,
};

const frameBoxes = new WeakMap<FrameBase, (id: string) => Edges>();

function boxesAt(frame: FrameBase): (id: string) => Edges {
  const existing = frameBoxes.get(frame);
  if (existing !== undefined) return existing;
  const ir = frame.scene;
  const memo = new Map<string, Edges>();
  const of = (id: string): Edges => {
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
  frameBoxes.set(frame, of);
  return of;
}

const kleeneNot = (v: boolean | undefined): boolean | undefined =>
  v === undefined ? undefined : !v;

function kleeneAnd<T>(
  items: ReadonlyArray<T>,
  check: (item: T) => boolean | undefined,
): boolean | undefined {
  let open = false;
  for (const item of items) {
    const v = check(item);
    if (v === false) return false;
    if (v === undefined) open = true;
  }
  return open ? undefined : true;
}

function kleeneOr<T>(
  items: ReadonlyArray<T>,
  check: (item: T) => boolean | undefined,
): boolean | undefined {
  let open = false;
  for (const item of items) {
    const v = check(item);
    if (v === true) return true;
    if (v === undefined) open = true;
  }
  return open ? undefined : false;
}

interface EvalCtx {
  readonly frame: FrameBase;
  boxes(): (id: string) => Edges;
  shift(by: number): EvalCtx;
  samples(
    text: string,
    background: string | undefined,
  ): ReadonlyArray<ContrastSample>;
}

const frameCtxs = new WeakMap<FrameBase, EvalCtx>();

function makeCtx(frame: FrameBase): EvalCtx {
  const existing = frameCtxs.get(frame);
  if (existing !== undefined) return existing;
  let cachedBoxes: ((id: string) => Edges) | undefined;
  let shifts: Map<number, EvalCtx> | undefined;
  let contrasts: Map<string, ReadonlyArray<ContrastSample>> | undefined;
  const ctx: EvalCtx = {
    frame,
    boxes: () => (cachedBoxes ??= boxesAt(frame)),
    shift: (by: number) => {
      if (by === 0) return ctx;
      shifts ??= new Map();
      let hit = shifts.get(by);
      if (hit === undefined) {
        hit = makeCtx(shiftFrame(frame, -by));
        shifts.set(by, hit);
      }
      return hit;
    },
    samples: (text, background) => {
      contrasts ??= new Map();
      const key =
        background === undefined ? text : `${text}\u0000${background}`;
      let hit = contrasts.get(key);
      if (hit === undefined) {
        const line = lineage(frame.scene, text);
        const list: ContrastSample[] = [];
        for (const active of activeStacksAt(frame, text, background)) {
          const sample = worstOnStack(frame, text, line, active);
          if (sample !== undefined) list.push(sample);
        }
        hit = list;
        contrasts.set(key, hit);
      }
      return hit;
    },
  };
  frameCtxs.set(frame, ctx);
  return ctx;
}

function evalNum(ctx: EvalCtx, n: Num): number {
  const { frame } = ctx;
  switch (n.kind) {
    case "lit":
      return n.value;
    case "time":
      return frame.time;
    case "prop": {
      const [property, index] = channels[n.channel];
      if (property === "fill") {
        const paint = frame.value(n.layer, "fill");
        return paint.kind === "solid"
          ? paint.color[index]!
          : paint.stops[0]![1][index]!;
      }
      const value = frame.value(n.layer, property) as
        | number
        | ReadonlyArray<number>;
      return typeof value === "number" ? value : value[index]!;
    }
    case "edge":
      return ctx.boxes()(n.layer)[n.side as Side];
    case "world": {
      if (n.field === "opacity") return frame.opacity(n.layer);
      const m = frame.layer(n.layer).world;
      return n.field === "scaleX"
        ? Math.hypot(m[0], m[1])
        : Math.hypot(m[2], m[3]);
    }
    case "chars":
      return frame.value(n.layer, "content").length;
    case "clock":
      return frame.clock(n.id);
    case "add":
      return evalNum(ctx, n.a) + evalNum(ctx, n.b);
    case "sub":
      return evalNum(ctx, n.a) - evalNum(ctx, n.b);
    case "mul":
      return evalNum(ctx, n.a) * evalNum(ctx, n.b);
    case "min":
      return Math.min(evalNum(ctx, n.a), evalNum(ctx, n.b));
    case "max":
      return Math.max(evalNum(ctx, n.a), evalNum(ctx, n.b));
    case "neg":
      return -evalNum(ctx, n.a);
    case "abs":
      return Math.abs(evalNum(ctx, n.a));
    case "sq": {
      const a = evalNum(ctx, n.a);
      return a * a;
    }
    case "pick":
      return evalBool(ctx, n.if) === false
        ? evalNum(ctx, n.else)
        : evalNum(ctx, n.then);
    case "delay":
      return evalNum(ctx.shift(n.by), n.of);
  }
}

function aloneOf(frame: FrameBase, id: string): boolean | undefined {
  if (!frame.value(id, "visible")) return false;
  const opacity = frame.value(id, "opacity");
  return Number.isNaN(opacity) ? undefined : opacity > 0;
}

function hasOf(ctx: EvalCtx, id: string): boolean | undefined {
  const { frame } = ctx;
  const ir = frame.scene;
  const layer = own(ir.layers, id);
  if (layer === undefined) throw new Error(`unknown layer ${id}`);
  if (layer.kind === "clip" || clipsOf(ir, id).length > 0) {
    const box = ctx.boxes()(id);
    const dx = box.right - box.left;
    const dy = box.bottom - box.top;
    if (Number.isNaN(dx) || Number.isNaN(dy))
      return dx <= 0 || dy <= 0 ? false : undefined;
    return dx > 0 && dy > 0;
  }
  if (layer.kind === "group") {
    return kleeneOr(layer.children, (child) => {
      const a = aloneOf(frame, child);
      if (a === false) return false;
      const h = hasOf(ctx, child);
      if (h === false) return false;
      return a === undefined || h === undefined ? undefined : true;
    });
  }
  return layer.kind !== "path" || pathBounds(layer.segments) !== undefined;
}

function evalBool(ctx: EvalCtx, b: Bool): boolean | undefined {
  const { frame } = ctx;
  switch (b.kind) {
    case "const":
      return b.value;
    case "ge": {
      const d = evalNum(ctx, b.a) - evalNum(ctx, b.b);
      return Number.isNaN(d) ? undefined : d >= 0;
    }
    case "shown":
      return kleeneAnd(lineage(frame.scene, b.layer), (each) =>
        aloneOf(frame, each),
      );
    case "has":
      return hasOf(ctx, b.layer);
    case "is":
      return b.values.includes(String(frame.param(b.param)));
    case "settled":
      return frame.settled(b.param);
    case "content":
      return b.values.includes(frame.value(b.layer, "content"));
    case "contrast": {
      if (!frame.visible(b.text)) return true;
      return kleeneAnd(ctx.samples(b.text, b.background), (sample) => {
        const d1 = sample.a - b.min * sample.b;
        const d2 = sample.b - b.min * sample.a;
        if (d1 >= 0 || d2 >= 0) return true;
        return Number.isNaN(d1) || Number.isNaN(d2) ? undefined : false;
      });
    }
    case "and":
      return kleeneAnd(b.of, (each) => evalBool(ctx, each));
    case "or":
      return kleeneOr(b.of, (each) => evalBool(ctx, each));
    case "not":
      return kleeneNot(evalBool(ctx, b.of));
  }
}

const isDiscreteGate = (b: Bool): boolean =>
  b.kind === "const" ||
  b.kind === "shown" ||
  b.kind === "has" ||
  b.kind === "is" ||
  b.kind === "settled" ||
  b.kind === "content" ||
  (b.kind === "not" && isDiscreteGate(b.of)) ||
  ((b.kind === "and" || b.kind === "or") && b.of.every(isDiscreteGate));

function evalMargin(ctx: EvalCtx, b: Bool): number {
  const { frame } = ctx;
  switch (b.kind) {
    case "const":
      return b.value ? 1 : -1;
    case "ge": {
      const d = evalNum(ctx, b.a) - evalNum(ctx, b.b);
      return Number.isNaN(d) ? -1 : d;
    }
    case "shown": {
      let best = Infinity;
      for (const each of lineage(frame.scene, b.layer)) {
        if (!frame.value(each, "visible")) return -1;
        const opacity = frame.value(each, "opacity");
        if (!(opacity > 0)) return -1;
        if (opacity < best) best = opacity;
      }
      return best;
    }
    case "has":
      return hasOf(ctx, b.layer) === true ? 1 : -1;
    case "is":
      return b.values.includes(String(frame.param(b.param))) ? 1 : -1;
    case "settled":
      return frame.settled(b.param) ? 1 : -1;
    case "content":
      return b.values.includes(frame.value(b.layer, "content")) ? 1 : -1;
    case "contrast": {
      if (!frame.visible(b.text)) return 1;
      let worst = Infinity;
      for (const sample of ctx.samples(b.text, b.background)) {
        if (sample.contrast < worst) worst = sample.contrast;
      }
      if (worst === Infinity) return 1;
      return Number.isNaN(worst) ? -1 : worst - b.min;
    }
    case "and": {
      if (b.of.length === 0) return 1;
      let best = Infinity;
      for (const each of b.of) {
        const m = evalMargin(ctx, each);
        if (m === -1 && isDiscreteGate(each)) return -1;
        if (m < best) best = m;
      }
      return best;
    }
    case "or": {
      if (b.of.length === 0) return -1;
      let best = -Infinity;
      for (const each of b.of) {
        const m = evalMargin(ctx, each);
        if (m === 1 && isDiscreteGate(each)) return 1;
        if (m > best) best = m;
      }
      return best;
    }
    case "not":
      return -evalMargin(ctx, b.of);
  }
}

export function marginAt(frame: FrameBase, b: Bool): number {
  return evalMargin(makeCtx(frame), b);
}

export function numAt(frame: FrameBase, value: Num): number {
  return evalNum(makeCtx(frame), value);
}

export function holdsAt(frame: FrameBase, holds: Bool): boolean {
  return evalBool(makeCtx(frame), holds) === true;
}

function hasTimeAst(b: Bool): boolean {
  const num = (n: Num): boolean => {
    switch (n.kind) {
      case "time":
      case "clock":
      case "delay":
        return true;
      case "add":
      case "sub":
      case "mul":
      case "min":
      case "max":
        return num(n.a) || num(n.b);
      case "neg":
      case "abs":
      case "sq":
        return num(n.a);
      case "pick":
        return bool(n.if) || num(n.then) || num(n.else);
      default:
        return false;
    }
  };
  const bool = (x: Bool): boolean => {
    switch (x.kind) {
      case "ge":
        return num(x.a) || num(x.b);
      case "and":
      case "or":
        return x.of.some(bool);
      case "not":
        return bool(x.of);
      default:
        return false;
    }
  };
  return bool(b);
}

function gatherKnots(
  timeline: Timeline,
  holds: Bool,
  from: number,
  to: number,
): { readonly knots: ReadonlyArray<number>; readonly constant: boolean } {
  const { ir } = timeline;
  const { props, clocks, params } = footprint(ir, holds);
  const raw: number[] = [from];
  const interior: number[] = [];
  let varies = timeline.base.events.length > 0 || hasTimeAst(holds);
  const add = (t: number) => {
    if (t > from && t < to) interior.push(t);
  };
  for (const { layer, property, shift } of props) {
    const tr = timeline.track(layer, property);
    if (tr.knots.length > 1 || tr.shapes[0]?.kind !== "hold") varies = true;
    const ks = tr.knots;
    for (let i = 0; i < ks.length; i++) add(ks[i]! + shift);
  }
  for (const { id, shift } of clocks) {
    varies = true;
    const ks = timeline.timing(id).line.knots;
    for (let i = 0; i < ks.length; i++) add(ks[i]! + shift);
  }
  for (const { id, shift } of params) {
    const spec = own(ir.params, id);
    if (spec === undefined) throw new Error(`unknown param ${id}`);
    const transition = spec.kind === "choice" ? spec.transition : 0;
    for (const event of timeline.base.events) {
      if (event.param !== id) continue;
      add(event.at + shift);
      if (event.kind === "choose" && transition > 0)
        add(event.at + transition + shift);
    }
  }
  interior.sort((a, b) => a - b);
  for (const t of interior) {
    const prev = raw[raw.length - 1]!;
    if (
      t - prev > 1e-12 * Math.max(1, Math.abs(prev)) &&
      to - t > 1e-12 * Math.max(1, Math.abs(t))
    )
      raw.push(t);
  }
  if (to > raw[raw.length - 1]!) raw.push(to);
  return { knots: raw, constant: !varies && raw.length <= 2 };
}

export function failingIntervals(
  timeline: Timeline,
  holds: Bool,
  from: number,
  to: number,
): { readonly fails: ReadonlyArray<Interval>; readonly precision: number } {
  if (to < from) return { fails: [], precision: 0 };
  const oks = new Map<number, boolean>();
  const ok = (t: number): boolean => {
    let v = oks.get(t);
    if (v === undefined) {
      v = evalBool(makeCtx(timeline.frame(t)), holds) === true;
      oks.set(t, v);
    }
    return v;
  };
  const margin = (t: number): number =>
    evalMargin(makeCtx(timeline.frame(t)), holds);

  const { knots, constant } = gatherKnots(timeline, holds, from, to);
  if (constant) {
    return ok(from)
      ? { fails: [], precision: 0 }
      : { fails: [{ from, to }], precision: 0 };
  }
  const fails: Interval[] = [];
  let precision = 0;

  const pushInterval = (f: number, t: number) => {
    const last = fails[fails.length - 1];
    if (last !== undefined && f <= last.to)
      fails[fails.length - 1] = { from: last.from, to: Math.max(last.to, t) };
    else fails.push({ from: f, to: t });
  };

  if (!ok(knots[0]!)) pushInterval(knots[0]!, knots[0]!);

  for (let i = 0; i + 1 < knots.length; i++) {
    const a = knots[i]!;
    const b = knots[i + 1]!;
    if (b > a) {
      const eps = Math.min(1e-7, (b - a) * 1e-4);
      const lo = a + eps;
      const hi = b - eps;
      if (!(lo < hi)) {
        const mid = (a + b) / 2;
        if (mid > a && mid < b && !ok(mid)) pushInterval(a, b);
      } else {
        const steps = Math.max(4, Math.min(8, Math.ceil((b - a) * 12)));
        const grid = new Array<number>(steps + 1);
        const gridCtxs = new Array<EvalCtx>(steps + 1);
        const gridOks = new Array<boolean>(steps + 1);
        let allPass = true;
        for (let k = 0; k <= steps; k++) {
          const t = k === steps ? hi : lo + ((hi - lo) * k) / steps;
          grid[k] = t;
          const c = makeCtx(timeline.frame(t));
          gridCtxs[k] = c;
          const v = evalBool(c, holds) === true;
          gridOks[k] = v;
          if (!v) allPass = false;
        }
        let samples = grid;
        let sampleOks = gridOks;
        if (allPass) {
          const margins = new Array<number>(steps + 1);
          for (let idx = 0; idx <= steps; idx++)
            margins[idx] = evalMargin(gridCtxs[idx]!, holds);
          let i0 = -1;
          let m0 = Infinity;
          let i1 = -1;
          let m1 = Infinity;
          for (let idx = 1; idx < steps; idx++) {
            const m = margins[idx]!;
            const prev = margins[idx - 1]!;
            const next = margins[idx + 1]!;
            if (!(m <= prev && m <= next && (m < prev || m < next))) continue;
            if (m < m0) {
              i1 = i0;
              m1 = m0;
              i0 = idx;
              m0 = m;
            } else if (m < m1) {
              i1 = idx;
              m1 = m;
            }
          }
          const brackets: Array<readonly [number, number]> = [];
          if (i0 > 0) brackets.push([grid[i0 - 1]!, grid[i0 + 1]!]);
          if (i1 > 0) brackets.push([grid[i1 - 1]!, grid[i1 + 1]!]);
          const extra: number[] = [];
          for (const [bl0, br0] of brackets) {
            if (!(br0 > bl0)) continue;
            let bl = bl0;
            let br = br0;
            let x1 = br - phi * (br - bl);
            let x2 = bl + phi * (br - bl);
            let f1 = margin(x1);
            let f2 = margin(x2);
            let bestT = f1 < f2 ? x1 : x2;
            let bestM = Math.min(f1, f2);
            for (let iter = 0; iter < 18; iter++) {
              if (f1 < f2) {
                br = x2;
                x2 = x1;
                f2 = f1;
                x1 = br - phi * (br - bl);
                f1 = margin(x1);
                if (f1 < bestM) {
                  bestM = f1;
                  bestT = x1;
                }
              } else {
                bl = x1;
                x1 = x2;
                f1 = f2;
                x2 = bl + phi * (br - bl);
                f2 = margin(x2);
                if (f2 < bestM) {
                  bestM = f2;
                  bestT = x2;
                }
              }
            }
            const span = br0 - bl0;
            const probes = [bestT];
            for (const d of [span * 1e-4, span * 1e-3, span * 1e-2]) {
              if (bestT - d > lo) probes.push(bestT - d);
              if (bestT + d < hi) probes.push(bestT + d);
            }
            for (const p of probes) {
              if (!ok(p)) extra.push(p);
            }
          }
          if (extra.length > 0) {
            samples = [...grid, ...extra].sort((x, y) => x - y);
            sampleOks = samples.map((t) => ok(t));
          }
        }

        if (!allPass || samples !== grid) {
          let inFail = !sampleOks[0]!;
          let failStart = inFail ? a : 0;
          for (let j = 0; j + 1 < samples.length; j++) {
            const t0 = samples[j]!;
            const t1 = samples[j + 1]!;
            if (!(t1 > t0)) continue;
            const ok0 = sampleOks[j]!;
            const ok1 = sampleOks[j + 1]!;
            if (ok0 === ok1) continue;
            let sLo = t0;
            let sHi = t1;
            for (let step = 0; step < 30; step++) {
              const mid = (sLo + sHi) / 2;
              if (ok(mid) === ok0) sLo = mid;
              else sHi = mid;
            }
            precision = Math.max(precision, sHi - sLo);
            if (ok0 && !ok1) {
              failStart = sHi;
              inFail = true;
            } else if (!ok0 && ok1) {
              pushInterval(failStart, sLo);
              inFail = false;
            }
          }
          if (inFail) pushInterval(failStart, b);
        }
      }
    }
    if (!ok(b)) pushInterval(b, b);
  }

  return { fails, precision };
}
