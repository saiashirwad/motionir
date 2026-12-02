import { clockPieces, curve, inputValue, properties, valueAt, type Curve, type Piece } from "./evaluate.ts";
import type { Animatable, ClockId, Color, Id, Property, Trace } from "./model.ts";
import type { Interval } from "./prove.ts";
import { clocksOf } from "./tables.ts";
import type { Checked } from "./validate.ts";

export interface Band {
  readonly label: string;
  readonly intervals: ReadonlyArray<Interval>;
}

type Row =
  | { readonly kind: "clock"; readonly clock: ClockId; readonly pieces: ReadonlyArray<Piece<number>> }
  | { readonly kind: "band"; readonly band: Band }
  | { readonly kind: "property"; readonly node: Id; readonly property: Property; readonly curve: Exclude<Curve<Animatable[Property]>, { kind: "rest" }> };

interface Sample {
  readonly time: number;
  readonly value: Animatable[Property];
}

const rowHeight = 22;
const header = 26;
const labels = 190;
const values = 150;
const channels = ["#3b82f6", "#f59e0b", "#10b981", "#a855f7"];

const css = ([r, g, b, a]: Color) => `rgba(${r * 255}, ${g * 255}, ${b * 255}, ${a})`;
const isColor = (value: Animatable[Property]): value is Color => Array.isArray(value) && value.length === 4;
const numbers = (value: Animatable[Property]): ReadonlyArray<number> => (typeof value === "number" ? [value] : value);

const format = (value: Animatable[Property]) =>
  typeof value === "number" ? value.toFixed(2)
  : isColor(value) ? `#${value.slice(0, 3).map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`
  : `${value[0].toFixed(1)}, ${value[1].toFixed(1)}`;

function rowsOf(motion: Checked, bands: ReadonlyArray<Band>): ReadonlyArray<Row> {
  const order: Id[] = [];
  const visit = (id: Id) => {
    order.push(id);
    const node = motion.nodes[id];
    if (node?.kind === "group") node.children.forEach(visit);
  };
  visit(motion.root);
  const clocks = Object.keys(clocksOf(motion)).flatMap((clock): Row[] => {
    const { driver, pieces } = clockPieces(motion, clock);
    return driver.kind === "time" ? [{ kind: "clock", clock, pieces }] : [];
  });
  const animated = order.flatMap((node) =>
    properties.flatMap((property): Row[] => {
      const found = curve(motion, node, property);
      return found.kind === "rest" ? [] : [{ kind: "property", node, property, curve: found }];
    }),
  );
  return [...clocks, ...bands.map((band): Row => ({ kind: "band", band })), ...animated];
}

export interface Timeline {
  readonly draw: (trace: Trace) => void;
  readonly reset: () => void;
}

export function createTimeline(canvas: HTMLCanvasElement, motion: Checked, bands: ReadonlyArray<Band>, width: number): Timeline {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  const rows = rowsOf(motion, bands);
  const height = header + rows.length * rowHeight;
  const ratio = window.devicePixelRatio;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const duration = motion.kind === "still" ? 0 : motion.duration;
  const plot = width - labels - values;
  const x = (t: number) => labels + (Math.min(Math.max(t, 0), duration) / duration) * plot;
  let history = new Map<string, Sample[]>();

  const line = (points: ReadonlyArray<readonly [number, number]>, color: string) => {
    context.beginPath();
    points.forEach(([px, py], i) => (i === 0 ? context.moveTo(px, py) : context.lineTo(px, py)));
    context.strokeStyle = color;
    context.lineWidth = 1.5;
    context.stroke();
  };

  const scale = (samples: ReadonlyArray<Animatable[Property]>, top: number) => {
    const all = samples.flatMap(numbers);
    const low = Math.min(...all);
    const high = Math.max(...all);
    return (v: number) => top + rowHeight - 4 - (high === low ? 0.5 : (v - low) / (high - low)) * (rowHeight - 8);
  };

  const drawCurve = (row: Extract<Row, { kind: "property" }>, top: number, trace: Trace) => {
    const found = row.curve;
    if (found.kind === "track") {
      const range = found.driver.kind === "range" ? found.pieces : undefined;
      const domainLow = range?.[0]?.from ?? 0;
      const domainHigh = range?.at(-1)?.to ?? duration;
      const px = (d: number) => labels + ((d - domainLow) / (domainHigh - domainLow || 1)) * plot;
      const ends = found.pieces.flatMap((p) => [p.start, p.end]);
      if (isColor(ends[0]!)) {
        for (const p of found.pieces) {
          const gradient = context.createLinearGradient(px(p.from), 0, px(p.to), 0);
          gradient.addColorStop(0, css(p.start as Color));
          gradient.addColorStop(1, css(p.end as Color));
          context.fillStyle = gradient;
          context.fillRect(px(p.from), top + 5, Math.max(1, px(p.to) - px(p.from)), rowHeight - 10);
        }
      } else {
        const y = scale(ends, top);
        numbers(ends[0]!).forEach((_, channel) =>
          line(
            found.pieces.flatMap((p) => [[px(p.from), y(numbers(p.start)[channel]!)], [px(p.to), y(numbers(p.end)[channel]!)]] as const),
            channels[channel]!,
          ),
        );
      }
      if (found.driver.kind === "range") {
        const at = px(Number(inputValue(motion, found.driver.input, trace)));
        context.fillStyle = "#ef4444";
        context.fillRect(at - 1, top + 2, 2, rowHeight - 4);
      }
      return;
    }
    const key = `${row.node}.${row.property}`;
    const samples = history.get(key) ?? [];
    samples.push({ time: trace.time, value: valueAt(motion, row.node, row.property, trace) });
    while (samples.length > 0 && samples[0]!.time < trace.time - duration) samples.shift();
    history.set(key, samples);
    const px = (t: number) => labels + plot - ((trace.time - t) / duration) * plot;
    const first = samples[0]?.value;
    if (first === undefined) return;
    if (isColor(first)) {
      samples.forEach((s, i) => {
        const next = samples[i + 1];
        context.fillStyle = css(s.value as Color);
        context.fillRect(px(s.time), top + 5, Math.max(1, (next === undefined ? px(trace.time) : px(next.time)) - px(s.time) + 0.5), rowHeight - 10);
      });
    } else {
      const y = scale([...Object.values(found.values), ...samples.map((s) => s.value)], top);
      numbers(first).forEach((_, channel) => line(samples.map((s) => [px(s.time), y(numbers(s.value)[channel]!)] as const), channels[channel]!));
    }
  };

  const draw = (trace: Trace) => {
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.font = "11px ui-monospace, monospace";
    context.textBaseline = "middle";
    context.fillStyle = "#6b7480";
    for (let t = 0; t <= duration + 1e-9; t += 0.5) {
      context.fillText(`${t}s`, x(t) - 6, header / 2);
      context.fillStyle = "#e3e6ea";
      context.fillRect(x(t), header, 1, height - header);
      context.fillStyle = "#6b7480";
    }
    rows.forEach((row, i) => {
      const top = header + i * rowHeight;
      if (i % 2 === 0) {
        context.fillStyle = "#f8f9fb";
        context.fillRect(0, top, width, rowHeight);
      }
      context.fillStyle = "#1d2128";
      const label = row.kind === "clock" ? `⏱ ${row.clock}` : row.kind === "band" ? `⚠ ${row.band.label}` : `${row.node}.${row.property}`;
      context.fillText(label.length > 26 ? `…${label.slice(-25)}` : label, 8, top + rowHeight / 2);
      switch (row.kind) {
        case "clock":
          row.pieces.forEach((p, k) => {
            if (Math.abs(p.start - p.end) < 1e-9) return;
            context.fillStyle = k % 2 === 0 ? "#93c5fd" : "#60a5fa";
            context.fillRect(x(p.from), top + 6, Math.max(1, x(p.to) - x(p.from)), rowHeight - 12);
          });
          break;
        case "band":
          context.fillStyle = "rgba(239, 68, 68, 0.05)";
          for (const interval of row.band.intervals) context.fillRect(x(interval.from), header, x(interval.to) - x(interval.from), height - header);
          context.fillStyle = "#ef4444";
          for (const interval of row.band.intervals) context.fillRect(x(interval.from), top + 7, x(interval.to) - x(interval.from), rowHeight - 14);
          break;
        case "property": {
          drawCurve(row, top, trace);
          const now = valueAt(motion, row.node, row.property, trace);
          if (isColor(now)) {
            context.fillStyle = css(now);
            context.fillRect(labels + plot + 8, top + 5, 12, rowHeight - 10);
          }
          context.fillStyle = "#1d2128";
          context.fillText(format(now), labels + plot + 26, top + rowHeight / 2);
          if (row.curve.kind === "choice") {
            context.fillStyle = "#6b7480";
            context.fillText(String(inputValue(motion, row.curve.input, trace)), labels + plot + 100, top + rowHeight / 2);
          }
          break;
        }
      }
    });
    const playhead = x(trace.time);
    context.fillStyle = trace.time > duration ? "rgba(239, 68, 68, 0.4)" : "#ef4444";
    context.fillRect(playhead - 1, header - 6, 2, height - header + 6);
    context.fillStyle = "#1d2128";
    context.fillText(`${trace.time.toFixed(2)}s`, Math.min(playhead + 4, labels + plot - 40), 8);
  };

  return { draw, reset: () => (history = new Map()) };
}
