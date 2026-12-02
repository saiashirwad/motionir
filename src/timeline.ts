import { clockPieces, clockTime, curve, inputValue, properties, valueAt, type Curve, type Piece } from "./evaluate.ts";
import type { Animatable, ClockId, Color, Id, Property, Trace } from "./model.ts";
import { clocksOf } from "./tables.ts";
import type { Checked } from "./validate.ts";

export type TimelineMode = "clocks" | "properties";

export interface Palette {
  readonly text: string;
  readonly muted: string;
  readonly faint: string;
  readonly grid: string;
  readonly stripe: string;
  readonly accent: string;
  readonly second: string;
  readonly danger: string;
  readonly font: string;
}

interface Bounds {
  readonly low: number;
  readonly high: number;
}

export type TimelineRow =
  | { readonly kind: "clock"; readonly clock: ClockId; readonly pieces: ReadonlyArray<Piece<number>>; readonly summary: string }
  | {
      readonly kind: "property";
      readonly node: Id;
      readonly property: Property;
      readonly curve: Exclude<Curve<Animatable[Property]>, { kind: "rest" }>;
      readonly bounds: Bounds | undefined;
    };

type Row = TimelineRow;

interface Sample {
  readonly time: number;
  readonly value: Animatable[Property];
}

export interface Timeline {
  readonly count: number;
  readonly height: number;
  readonly focus: (nodes: ReadonlySet<Id>) => number | undefined;
  readonly draw: (trace: Trace) => void;
  readonly resize: (width: number, viewportHeight: number) => void;
  readonly scroll: (top: number) => void;
  readonly pin: (locked: boolean) => void;
  readonly timeAt: (x: number) => number | undefined;
  readonly rowAt: (x: number, y: number) => TimelineRow | undefined;
  readonly reset: () => void;
}

const rowHeight = 24;
const rulerHeight = 28;
const labels = 200;
const values = 168;

const css = ([r, g, b, a]: Color) => `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
const isColor = (value: Animatable[Property]): value is Color => Array.isArray(value) && value.length === 4;
const numbers = (value: Animatable[Property]): ReadonlyArray<number> => (typeof value === "number" ? [value] : value);
const trim = (n: number) => Number(n.toFixed(2));

const format = (value: Animatable[Property]) =>
  typeof value === "number" ? value.toFixed(2)
  : isColor(value) ? `#${value.slice(0, 3).map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`
  : `${value[0].toFixed(1)}, ${value[1].toFixed(1)}`;

const boundsOf = (samples: ReadonlyArray<Animatable[Property]>): Bounds | undefined => {
  const all = samples.flatMap(numbers);
  if (all.length === 0) return undefined;
  return { low: Math.min(...all), high: Math.max(...all) };
};

function rowsOf(motion: Checked, mode: TimelineMode, until: number): ReadonlyArray<Row> {
  if (mode === "clocks") {
    const table = clocksOf(motion);
    return Object.keys(table).flatMap((clock): Row[] => {
      const { driver, pieces } = clockPieces(motion, clock, until);
      if (driver.kind !== "time") return [];
      const found = table[clock];
      const summary =
        found?.kind === "loop" ? `loop ${trim(found.period)}s`
        : found?.kind === "span" ? `${trim(found.start)}–${trim(found.start + found.duration)}s`
        : "";
      return [{ kind: "clock", clock, pieces, summary }];
    });
  }
  const order: Id[] = [];
  const visit = (id: Id) => {
    order.push(id);
    const node = motion.nodes[id];
    if (node?.kind === "group") node.children.forEach(visit);
  };
  visit(motion.root);
  return order.flatMap((node) =>
    properties.flatMap((property): Row[] => {
      const found = curve(motion, node, property, until);
      if (found.kind === "rest") return [];
      const bounds =
        found.kind === "track" && found.pieces.length > 0 && !isColor(found.pieces[0]!.start)
          ? boundsOf(found.pieces.flatMap((piece) => [piece.start, piece.end]))
          : undefined;
      return [{ kind: "property", node, property, curve: found, bounds }];
    }),
  );
}

function surface(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const ratio = window.devicePixelRatio;
  canvas.width = Math.round(safeWidth * ratio);
  canvas.height = Math.round(safeHeight * ratio);
  canvas.style.width = `${safeWidth}px`;
  canvas.style.height = `${safeHeight}px`;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return context;
}

const durationOf = (motion: Checked) => (motion.kind === "still" ? 0 : motion.duration);

export const rowCount = (motion: Checked, mode: TimelineMode): number => rowsOf(motion, mode, durationOf(motion)).length;

export function createTimeline(
  ruler: HTMLCanvasElement,
  body: HTMLCanvasElement,
  motion: Checked,
  mode: TimelineMode,
  palette: Palette,
  initialWidth: number,
  initialViewportHeight: number,
): Timeline {
  const duration = durationOf(motion);
  let horizon = duration;
  let rows = rowsOf(motion, mode, horizon);
  const height = rows.length * rowHeight;
  let width = Math.max(1, initialWidth);
  let viewportHeight = Math.max(rowHeight, initialViewportHeight);
  let scrollTop = 0;
  let viewStart = 0;
  let pinned = false;
  let top = surface(ruler, width, rulerHeight);
  let rowsContext = surface(body, width, viewportHeight);
  let history = new Map<string, Sample[]>();
  const clipped = new Map<string, string>();
  let focused: ReadonlySet<Id> = new Set();

  const ensureHorizon = (end: number) => {
    if (duration > 0 && end > horizon) {
      horizon = Math.ceil(end / duration) * duration;
      rows = rowsOf(motion, mode, horizon);
    }
  };

  const isFocused = (row: Row) => row.kind === "property" && focused.has(row.node);
  const dimming = () => focused.size > 0;
  const plot = () => Math.max(0, width - labels - values);
  const x = (t: number) => (duration <= 0 ? labels : labels + ((t - viewStart) / duration) * plot());

  const line = (context: CanvasRenderingContext2D, points: ReadonlyArray<readonly [number, number]>, color: string) => {
    context.beginPath();
    points.forEach(([px, py], i) => (i === 0 ? context.moveTo(px, py) : context.lineTo(px, py)));
    context.strokeStyle = color;
    context.lineWidth = 1.5;
    context.lineJoin = "round";
    context.stroke();
  };

  const scale = ({ low, high }: Bounds, y: number) => {
    return (v: number) => y + rowHeight - 6 - (high === low ? 0.5 : (v - low) / (high - low)) * (rowHeight - 12);
  };

  const clip = (context: CanvasRenderingContext2D, text: string, room: number, keepEnd: boolean) => {
    const cacheKey = `${keepEnd ? 1 : 0}:${room}:${text}`;
    const cached = clipped.get(cacheKey);
    if (cached !== undefined) return cached;
    if (context.measureText(text).width <= room) {
      clipped.set(cacheKey, text);
      return text;
    }
    let cut = text;
    const shown = () => (keepEnd ? `…${cut}` : `${cut}…`);
    while (cut.length > 1 && context.measureText(shown()).width > room) cut = keepEnd ? cut.slice(1) : cut.slice(0, -1);
    const result = shown();
    clipped.set(cacheKey, result);
    return result;
  };

  const drawCurve = (context: CanvasRenderingContext2D, row: Extract<Row, { kind: "property" }>, y: number, trace: Trace) => {
    const found = row.curve;
    const channel = [palette.accent, palette.second, palette.muted, palette.muted];
    if (found.kind === "track") {
      const ranged = found.driver.kind === "range";
      const low = ranged ? (found.pieces[0]?.from ?? 0) : 0;
      const high = ranged ? (found.pieces.at(-1)?.to ?? 1) : duration;
      const px = ranged ? (d: number) => labels + ((d - low) / (high - low || 1)) * plot() : x;
      const viewEnd = viewStart + duration;
      const pieces = ranged ? found.pieces : found.pieces.filter((p) => p.to >= viewStart && p.from <= viewEnd);
      const firstPiece = pieces[0];
      if (firstPiece !== undefined && isColor(firstPiece.start)) {
        for (const p of pieces) {
          const gradient = context.createLinearGradient(px(p.from), 0, px(p.to), 0);
          gradient.addColorStop(0, css(p.start as Color));
          gradient.addColorStop(1, css(p.end as Color));
          context.fillStyle = gradient;
          context.fillRect(px(p.from), y + 7, Math.max(1, px(p.to) - px(p.from)), rowHeight - 14);
        }
      } else if (firstPiece !== undefined && row.bounds !== undefined) {
        const v = scale(row.bounds, y);
        numbers(firstPiece.start).forEach((_, c) =>
          line(context, pieces.flatMap((p) => [[px(p.from), v(numbers(p.start)[c]!)], [px(p.to), v(numbers(p.end)[c]!)]] as const), channel[c]!),
        );
      }
      if (ranged) {
        const at = px(Number(inputValue(motion, found.driver.input, trace)));
        context.fillStyle = palette.text;
        context.beginPath();
        context.arc(at, y + rowHeight / 2, 3, 0, Math.PI * 2);
        context.fill();
      }
      return;
    }
    const key = `${row.node}.${row.property}`;
    const samples = history.get(key) ?? [];
    const last = samples.at(-1);
    if (last !== undefined && last.time > trace.time) samples.length = 0;
    const nextSample = { time: trace.time, value: valueAt(motion, row.node, row.property, trace) };
    if (samples.at(-1)?.time === trace.time) samples[samples.length - 1] = nextSample;
    else samples.push(nextSample);
    const keepFrom = Math.min(viewStart, trace.time - duration);
    while (samples.length > 0 && samples[0]!.time < keepFrom) samples.shift();
    history.set(key, samples);
    const first = samples[0]?.value;
    if (first === undefined) return;
    if (isColor(first)) {
      samples.forEach((s, i) => {
        const next = samples[i + 1];
        context.fillStyle = css(s.value as Color);
        context.fillRect(x(s.time), y + 7, Math.max(1, (next === undefined ? x(trace.time) : x(next.time)) - x(s.time) + 1), rowHeight - 14);
      });
    } else {
      const bounds = boundsOf([...Object.values(found.values), ...samples.map((s) => s.value)]);
      if (bounds === undefined) return;
      const v = scale(bounds, y);
      numbers(first).forEach((_, c) => line(context, samples.map((s) => [x(s.time), v(numbers(s.value)[c]!)] as const), channel[c]!));
    }
  };

  const drawRuler = (trace: Trace) => {
    top.clearRect(0, 0, width, rulerHeight);
    top.font = `11px ${palette.font}`;
    top.textBaseline = "middle";
    top.fillStyle = palette.grid;
    top.fillRect(0, rulerHeight - 1, width, 1);
    top.textAlign = "left";
    top.fillStyle = palette.muted;
    top.fillText(mode === "clocks" ? "Clock" : "Property", 12, rulerHeight / 2 - 2);
    top.save();
    top.beginPath();
    top.rect(labels, 0, plot(), rulerHeight);
    top.clip();
    const firstTick = Math.ceil((viewStart - 1e-9) / 0.5);
    const lastTick = Math.floor((viewStart + duration + 1e-9) / 0.5);
    for (let k = firstTick; k <= lastTick; k++) {
      const t = k * 0.5;
      const tx = x(t);
      top.fillStyle = palette.grid;
      top.fillRect(tx, rulerHeight - 6, 1, 6);
      top.fillStyle = palette.muted;
      top.textAlign =
        viewStart === 0 ? (t === 0 ? "left" : Math.abs(t - duration) < 1e-6 ? "right" : "center") : "center";
      top.fillText(`${trim(t)}s`, tx, rulerHeight / 2 - 2);
    }
    top.restore();
    top.textAlign = "left";
    top.fillStyle = palette.muted;
    top.fillText(mode === "clocks" ? "time" : "value", labels + plot() + 12, rulerHeight / 2 - 2);
    const head = Math.min(Math.max(x(trace.time), labels), labels + plot());
    top.fillStyle = palette.accent;
    top.beginPath();
    top.moveTo(head - 5, rulerHeight - 9);
    top.lineTo(head + 5, rulerHeight - 9);
    top.lineTo(head, rulerHeight - 2);
    top.fill();
  };

  const drawRows = (trace: Trace) => {
    const context = rowsContext;
    context.clearRect(0, 0, width, viewportHeight);
    const spanHeight = Math.max(0, Math.min(viewportHeight, height - scrollTop));
    context.save();
    context.beginPath();
    context.rect(labels, 0, plot(), spanHeight);
    context.clip();
    const firstStripe = Math.ceil((viewStart + 1e-9) / 0.5);
    const lastStripe = Math.floor((viewStart + duration - 1e-9) / 0.5);
    for (let k = firstStripe; k <= lastStripe; k++) {
      context.fillStyle = palette.stripe;
      context.fillRect(x(k * 0.5), 0, 1, spanHeight);
    }
    context.restore();
    context.font = `12px ${palette.font}`;
    context.textBaseline = "middle";
    const viewEnd = viewStart + duration;
    const first = Math.max(0, Math.floor(scrollTop / rowHeight) - 1);
    const last = Math.min(rows.length - 1, Math.ceil((scrollTop + viewportHeight) / rowHeight) + 1);
    for (let i = first; i <= last; i++) {
      const row = rows[i]!;
      const y = i * rowHeight - scrollTop;
      const middle = y + rowHeight / 2;
      context.textAlign = "left";
      context.fillStyle = palette.grid;
      context.fillRect(0, y + rowHeight - 1, width, 1);
      const lit = isFocused(row);
      if (lit) {
        context.fillStyle = palette.faint;
        context.fillRect(0, y, width, rowHeight - 1);
      }
      const rowAlpha = dimming() && !lit ? 0.55 : 1;
      context.globalAlpha = rowAlpha;
      const label = row.kind === "clock" ? row.clock : `${row.node}.${row.property}`;
      context.fillStyle = palette.text;
      context.fillText(clip(context, label, labels - 24, row.kind === "property"), 12, middle);
      switch (row.kind) {
        case "clock": {
          context.save();
          context.beginPath();
          context.rect(labels, y, plot(), rowHeight);
          context.clip();
          row.pieces.forEach((p, k) => {
            if (p.to < viewStart || p.from > viewEnd || Math.abs(p.start - p.end) < 1e-9) return;
            const active = trace.time >= p.from && trace.time <= p.to;
            context.globalAlpha = rowAlpha * (active ? 0.95 : k % 2 === 0 ? 0.55 : 0.35);
            context.fillStyle = palette.accent;
            context.beginPath();
            context.roundRect(x(p.from), y + 8, Math.max(2, x(p.to) - x(p.from) - 1), rowHeight - 16, 2);
            context.fill();
          });
          context.restore();
          context.globalAlpha = rowAlpha;
          const at = labels + plot() + 12;
          context.fillStyle = palette.text;
          context.fillText(`${clockTime(motion, row.clock, trace).toFixed(2)}s`, at, middle);
          if (row.summary !== "") {
            context.fillStyle = palette.muted;
            context.textAlign = "right";
            context.fillText(row.summary, width - 12, middle);
          }
          break;
        }
        case "property": {
          context.save();
          context.beginPath();
          context.rect(labels, y, plot(), rowHeight);
          context.clip();
          drawCurve(context, row, y, trace);
          context.restore();
          const now = valueAt(motion, row.node, row.property, trace);
          let at = labels + plot() + 12;
          if (isColor(now)) {
            context.fillStyle = css(now);
            context.fillRect(at, middle - 5, 10, 10);
            context.strokeStyle = palette.grid;
            context.strokeRect(at + 0.5, middle - 4.5, 9, 9);
            at += 16;
          }
          context.fillStyle = palette.text;
          context.fillText(format(now), at, middle);
          if (row.curve.kind === "choice") {
            context.fillStyle = palette.muted;
            context.textAlign = "right";
            context.fillText(String(inputValue(motion, row.curve.input, trace)), width - 12, middle);
          }
          break;
        }
      }
      context.globalAlpha = 1;
    }
    const head = x(trace.time);
    if (head >= labels - 0.5 && head <= labels + plot() + 0.5) {
      context.fillStyle = palette.accent;
      context.fillRect(Math.min(Math.max(head, labels), labels + plot()) - 0.5, 0, 1, spanHeight);
    }
  };

  return {
    count: rows.length,
    height,
    draw: (trace) => {
      if (!pinned) viewStart = duration <= 0 ? 0 : Math.max(0, trace.time - duration);
      ensureHorizon(viewStart + duration);
      drawRuler(trace);
      drawRows(trace);
    },
    resize: (nextWidth, nextViewportHeight) => {
      width = Math.max(1, nextWidth);
      viewportHeight = Math.max(rowHeight, nextViewportHeight);
      clipped.clear();
      top = surface(ruler, width, rulerHeight);
      rowsContext = surface(body, width, viewportHeight);
    },
    scroll: (topScroll) => {
      scrollTop = Math.max(0, topScroll);
    },
    pin: (locked) => {
      pinned = locked;
    },
    focus: (nodes) => {
      focused = nodes;
      const index = rows.findIndex(isFocused);
      return index < 0 ? undefined : index * rowHeight;
    },
    timeAt: (px) => (px < labels || px > labels + plot() ? undefined : duration <= 0 ? 0 : viewStart + ((px - labels) / plot()) * duration),
    rowAt: (px, py) => (px < labels + plot() || py < 0 ? undefined : rows[Math.floor((py + scrollTop) / rowHeight)]),
    reset: () => {
      history = new Map();
      viewStart = 0;
      pinned = false;
      if (horizon !== duration) {
        horizon = duration;
        rows = rowsOf(motion, mode, horizon);
      }
    },
  };
}
