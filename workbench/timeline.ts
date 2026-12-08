import { Schema } from "effect";
import type {
  Binding,
  Color,
  Keyframe,
  Paint,
  Property,
  PropertyMap,
  Scene,
  Trace,
} from "motionir";
import { at, track, type Curve, type Frame } from "motionir/query";
import { ColorSchema, PaintSchema } from "@motionir/effect/schema";

interface Piece<T> {
  readonly from: number;
  readonly to: number;
  readonly start: T;
  readonly end: T;
}

const flattening = 16;

const flatten = <T>(curve: Curve<T>): ReadonlyArray<Piece<T>> =>
  curve.segments.flatMap((segment): ReadonlyArray<Piece<T>> => {
    if (
      segment.exact &&
      (segment.ease.kind === "linear" || segment.ease.kind === "step")
    ) {
      return [
        {
          from: segment.from,
          to: segment.to,
          start: segment.start,
          end: segment.end,
        },
      ];
    }
    return Array.from({ length: flattening }, (_, k) => {
      const from =
        segment.from + ((segment.to - segment.from) * k) / flattening;
      const to =
        segment.from + ((segment.to - segment.from) * (k + 1)) / flattening;
      return { from, to, start: curve.at(from), end: curve.at(to) };
    });
  });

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

type Value = PropertyMap[Property];

interface Ranged {
  readonly param: string;
  readonly min: number;
  readonly max: number;
  readonly pieces: ReadonlyArray<Piece<Value>>;
}

export type TimelineRow =
  | { readonly kind: "clock"; readonly clock: string; readonly summary: string }
  | {
      readonly kind: "property";
      readonly node: string;
      readonly property: Property;
      readonly match: string | undefined;
      readonly ranged: Ranged | undefined;
    };

type Row = TimelineRow;
type PropertyRow = Extract<Row, { kind: "property" }>;
type ClockRow = Extract<Row, { kind: "clock" }>;

interface Drawn {
  readonly pieces: ReadonlyArray<Piece<Value>>;
  readonly bounds: Bounds | undefined;
}

export interface Timeline {
  readonly count: number;
  readonly height: number;
  readonly focus: (nodes: ReadonlySet<string>) => number | undefined;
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

const order: ReadonlyArray<Property> = [
  "offset",
  "rotate",
  "scale",
  "opacity",
  "size",
  "fill",
  "radius",
  "strokeWidth",
  "strokeColor",
  "visible",
  "content",
];

const css = ([r, g, b, a]: Color) =>
  `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
const hexOf = (color: Color) =>
  `#${color
    .slice(0, 3)
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const isColor = Schema.is(ColorSchema);
const isPaint = Schema.is(PaintSchema);
const colorOf = (value: Value): Color | undefined =>
  isColor(value)
    ? value
    : isPaint(value)
      ? value.kind === "solid"
        ? value.color
        : value.stops[0]?.[1]
      : undefined;
const numbers = (value: Value): ReadonlyArray<number> =>
  typeof value === "number" ? [value] : Array.isArray(value) ? value : [];
const trim = (n: number) => Number(n.toFixed(2));

export const format = (value: Value): string =>
  typeof value === "number"
    ? value.toFixed(2)
    : typeof value === "boolean"
      ? String(value)
      : typeof value === "string"
        ? JSON.stringify(value)
        : isColor(value)
          ? hexOf(value)
          : isPaint(value)
            ? value.kind === "solid"
              ? hexOf(value.color)
              : `${value.kind}(${value.stops.map(([, c]) => hexOf(c)).join("→")})`
            : `${value[0].toFixed(1)}, ${value[1].toFixed(1)}`;

const boundsOf = (pieces: ReadonlyArray<Piece<Value>>): Bounds | undefined => {
  const all = pieces.flatMap((piece) => [
    ...numbers(piece.start),
    ...numbers(piece.end),
  ]);
  if (all.length === 0) return undefined;
  return { low: Math.min(...all), high: Math.max(...all) };
};

const timed = (scene: Scene, id: string): boolean => {
  let current = id;
  for (;;) {
    const found = scene.ir.clocks[current];
    if (found === undefined) return current === "time";
    if (found.kind === "since") return true;
    current = found.parent;
  }
};

const rangedOf = (
  scene: Scene,
  clock: string,
  keyframes: ReadonlyArray<Keyframe<Value>>,
): Ranged | undefined => {
  const param = scene.ir.params[clock];
  if (param?.kind !== "range") return undefined;
  const pieces = keyframes.slice(1).map((key, i): Piece<Value> => ({
    from: keyframes[i]!.at,
    to: key.at,
    start: keyframes[i]!.value,
    end: key.value,
  }));
  return { param: clock, min: param.min, max: param.max, pieces };
};

function rowsOf(scene: Scene, mode: TimelineMode): ReadonlyArray<Row> {
  const { ir } = scene;
  if (mode === "clocks") {
    return Object.entries(ir.clocks).flatMap(([clock, found]): Row[] => {
      if (!timed(scene, clock)) return [];
      const summary =
        found.kind === "loop"
          ? `loop ${trim(found.period)}s`
          : found.kind === "since"
            ? `${found.edge} ${found.param}=${found.value} (${trim(found.duration)}s)`
            : `${trim(found.start)}–${trim(found.start + found.duration)}s`;
      return [{ kind: "clock", clock, summary }];
    });
  }
  const nodes: string[] = [];
  const visit = (id: string) => {
    nodes.push(id);
    const layer = ir.layers[id];
    if (layer?.kind === "group" || layer?.kind === "clip")
      layer.children.forEach(visit);
  };
  visit(ir.root);
  return nodes.flatMap((node) =>
    order.flatMap((property): Row[] => {
      const binding: Binding<Value> | undefined = ir.bindings[node]?.[property];
      if (binding === undefined || binding.kind === "const") return [];
      return [
        {
          kind: "property",
          node,
          property,
          match: binding.kind === "match" ? binding.param : undefined,
          ranged:
            binding.kind === "keyframes"
              ? rangedOf(scene, binding.clock, binding.keyframes)
              : undefined,
        },
      ];
    }),
  );
}

function surface(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): CanvasRenderingContext2D {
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

export const rowCount = (scene: Scene, mode: TimelineMode): number =>
  rowsOf(scene, mode).length;

export function createTimeline(
  ruler: HTMLCanvasElement,
  body: HTMLCanvasElement,
  scene: Scene,
  mode: TimelineMode,
  palette: Palette,
  initialWidth: number,
  initialViewportHeight: number,
): Timeline {
  const duration = scene.ir.duration;
  const rows = rowsOf(scene, mode);
  const height = rows.length * rowHeight;
  let horizon = duration;
  let width = Math.max(1, initialWidth);
  let viewportHeight = Math.max(rowHeight, initialViewportHeight);
  let scrollTop = 0;
  let viewStart = 0;
  let pinned = false;
  let top = surface(ruler, width, rulerHeight);
  let rowsContext = surface(body, width, viewportHeight);
  let cacheKey = "";
  let curves = new Map<number, Drawn>();
  let clocks = new Map<number, ReadonlyArray<Piece<number>>>();
  const clipped = new Map<string, string>();
  let focused: ReadonlySet<string> = new Set();

  const isFocused = (row: Row) =>
    row.kind === "property" && focused.has(row.node);
  const dimming = () => focused.size > 0;
  const plot = () => Math.max(0, width - labels - values);
  const x = (t: number) =>
    duration <= 0 ? labels : labels + ((t - viewStart) / duration) * plot();

  const sync = (trace: Trace) => {
    const end = viewStart + duration;
    if (duration > 0 && end > horizon)
      horizon = Math.ceil((end - 1e-9) / duration) * duration;
    const key = `${horizon}|${JSON.stringify(trace.params)}|${JSON.stringify(trace.events)}`;
    if (key !== cacheKey) {
      cacheKey = key;
      curves = new Map();
      clocks = new Map();
    }
  };

  const drawnOf = (index: number, row: PropertyRow, trace: Trace): Drawn => {
    const cached = curves.get(index);
    if (cached !== undefined) return cached;
    const pieces =
      row.ranged?.pieces ??
      flatten(
        track(scene, row.node, row.property, {
          params: trace.params,
          events: trace.events,
          until: horizon,
        }),
      );
    const drawn: Drawn = { pieces, bounds: boundsOf(pieces) };
    curves.set(index, drawn);
    return drawn;
  };

  const piecesOf = (
    index: number,
    row: ClockRow,
    trace: Trace,
  ): ReadonlyArray<Piece<number>> => {
    const cached = clocks.get(index);
    if (cached !== undefined) return cached;
    const pieces = flatten(
      track(scene, row.clock, {
        params: trace.params,
        events: trace.events,
        until: horizon,
      }),
    );
    clocks.set(index, pieces);
    return pieces;
  };

  const line = (
    context: CanvasRenderingContext2D,
    points: ReadonlyArray<readonly [number, number]>,
    color: string,
  ) => {
    context.beginPath();
    points.forEach(([px, py], i) =>
      i === 0 ? context.moveTo(px, py) : context.lineTo(px, py),
    );
    context.strokeStyle = color;
    context.lineWidth = 1.5;
    context.lineJoin = "round";
    context.stroke();
  };

  const scale = ({ low, high }: Bounds, y: number) => {
    return (v: number) =>
      y +
      rowHeight -
      6 -
      (high === low ? 0.5 : (v - low) / (high - low)) * (rowHeight - 12);
  };

  const clip = (
    context: CanvasRenderingContext2D,
    text: string,
    room: number,
    keepEnd: boolean,
  ) => {
    const key = `${keepEnd ? 1 : 0}:${room}:${text}`;
    const cached = clipped.get(key);
    if (cached !== undefined) return cached;
    if (context.measureText(text).width <= room) {
      clipped.set(key, text);
      return text;
    }
    let cut = text;
    const shown = () => (keepEnd ? `…${cut}` : `${cut}…`);
    while (cut.length > 1 && context.measureText(shown()).width > room)
      cut = keepEnd ? cut.slice(1) : cut.slice(0, -1);
    const result = shown();
    clipped.set(key, result);
    return result;
  };

  const drawCurve = (
    context: CanvasRenderingContext2D,
    row: PropertyRow,
    drawn: Drawn,
    y: number,
    frame: Frame,
  ) => {
    const base = context.globalAlpha;
    const channel = [
      palette.accent,
      palette.second,
      palette.muted,
      palette.muted,
    ];
    const ranged = row.ranged;
    const px =
      ranged === undefined
        ? x
        : (d: number) =>
            labels +
            ((d - ranged.min) / (ranged.max - ranged.min || 1)) * plot();
    const viewEnd = viewStart + duration;
    const pieces =
      ranged === undefined
        ? drawn.pieces.filter((p) => p.to >= viewStart && p.from <= viewEnd)
        : drawn.pieces;
    const first = pieces[0];
    if (first !== undefined) {
      const sample = first.start;
      if (isColor(sample) || isPaint(sample)) {
        for (const p of pieces) {
          const startColor = colorOf(p.start);
          const endColor = colorOf(p.end);
          if (startColor === undefined || endColor === undefined) continue;
          const gradient = context.createLinearGradient(
            px(p.from),
            0,
            px(p.to),
            0,
          );
          gradient.addColorStop(0, css(startColor));
          gradient.addColorStop(1, css(endColor));
          context.fillStyle = gradient;
          context.fillRect(
            px(p.from),
            y + 7,
            Math.max(1, px(p.to) - px(p.from)),
            rowHeight - 14,
          );
        }
      } else if (typeof sample === "boolean") {
        context.fillStyle = palette.accent;
        context.globalAlpha = base * 0.55;
        for (const p of pieces) {
          if (p.start !== true) continue;
          context.beginPath();
          context.roundRect(
            px(p.from),
            y + 8,
            Math.max(2, px(p.to) - px(p.from) - 1),
            rowHeight - 16,
            2,
          );
          context.fill();
        }
      } else if (typeof sample === "string") {
        context.font = `11px ${palette.font}`;
        pieces.forEach((p, k) => {
          const left = px(p.from);
          const room = px(p.to) - left - 1;
          context.globalAlpha = base * (k % 2 === 0 ? 0.55 : 0.35);
          context.fillStyle = palette.accent;
          context.beginPath();
          context.roundRect(left, y + 5, Math.max(2, room), rowHeight - 10, 2);
          context.fill();
          context.globalAlpha = base;
          context.fillStyle = palette.text;
          context.textAlign = "left";
          if (room > 24)
            context.fillText(
              clip(context, String(p.start), room - 8, false),
              left + 4,
              y + rowHeight / 2,
            );
        });
      } else if (drawn.bounds !== undefined) {
        const v = scale(drawn.bounds, y);
        numbers(sample).forEach((_, c) =>
          line(
            context,
            pieces.flatMap(
              (p) =>
                [
                  [px(p.from), v(numbers(p.start)[c]!)],
                  [px(p.to), v(numbers(p.end)[c]!)],
                ] as const,
            ),
            channel[c]!,
          ),
        );
      }
    }
    if (ranged !== undefined) {
      context.fillStyle = palette.text;
      context.beginPath();
      context.arc(
        px(Number(frame.param(ranged.param))),
        y + rowHeight / 2,
        3,
        0,
        Math.PI * 2,
      );
      context.fill();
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
    top.fillText(
      mode === "clocks" ? "Clock" : "Property",
      12,
      rulerHeight / 2 - 2,
    );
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
        viewStart === 0
          ? t === 0
            ? "left"
            : Math.abs(t - duration) < 1e-6
              ? "right"
              : "center"
          : "center";
      top.fillText(`${trim(t)}s`, tx, rulerHeight / 2 - 2);
    }
    top.restore();
    top.textAlign = "left";
    top.fillStyle = palette.muted;
    top.fillText(
      mode === "clocks" ? "time" : "value",
      labels + plot() + 12,
      rulerHeight / 2 - 2,
    );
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
    const frame = at(scene, trace);
    context.clearRect(0, 0, width, viewportHeight);
    const spanHeight = Math.max(
      0,
      Math.min(viewportHeight, height - scrollTop),
    );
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
    const last = Math.min(
      rows.length - 1,
      Math.ceil((scrollTop + viewportHeight) / rowHeight) + 1,
    );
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
      const label =
        row.kind === "clock" ? row.clock : `${row.node}.${row.property}`;
      context.fillStyle = palette.text;
      context.fillText(
        clip(context, label, labels - 24, row.kind === "property"),
        12,
        middle,
      );
      switch (row.kind) {
        case "clock": {
          context.save();
          context.beginPath();
          context.rect(labels, y, plot(), rowHeight);
          context.clip();
          piecesOf(i, row, trace).forEach((p, k) => {
            if (
              p.to < viewStart ||
              p.from > viewEnd ||
              Math.abs(p.start - p.end) < 1e-9
            )
              return;
            const active = trace.time >= p.from && trace.time <= p.to;
            context.globalAlpha =
              rowAlpha * (active ? 0.95 : k % 2 === 0 ? 0.55 : 0.35);
            context.fillStyle = palette.accent;
            context.beginPath();
            context.roundRect(
              x(p.from),
              y + 8,
              Math.max(2, x(p.to) - x(p.from) - 1),
              rowHeight - 16,
              2,
            );
            context.fill();
          });
          context.restore();
          context.globalAlpha = rowAlpha;
          context.fillStyle = palette.text;
          context.fillText(
            `${frame.clock(row.clock).toFixed(2)}s`,
            labels + plot() + 12,
            middle,
          );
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
          drawCurve(context, row, drawnOf(i, row, trace), y, frame);
          context.restore();
          context.globalAlpha = rowAlpha;
          const now = frame.value(row.node, row.property);
          const tag =
            row.match === undefined
              ? undefined
              : String(frame.param(row.match));
          const tagWidth =
            tag === undefined ? 0 : context.measureText(tag).width + 12;
          let left = labels + plot() + 12;
          const swatch = colorOf(now);
          if (swatch !== undefined) {
            context.fillStyle = css(swatch);
            context.fillRect(left, middle - 5, 10, 10);
            context.strokeStyle = palette.grid;
            context.strokeRect(left + 0.5, middle - 4.5, 9, 9);
            left += 16;
          }
          context.fillStyle = palette.text;
          const shown = format(now);
          const room = Math.max(
            24,
            values - 24 - tagWidth - (left - labels - plot() - 12),
          );
          context.fillText(
            typeof now === "string" ? clip(context, shown, room, false) : shown,
            left,
            middle,
          );
          if (tag !== undefined) {
            context.fillStyle = palette.muted;
            context.textAlign = "right";
            context.fillText(tag, width - 12, middle);
          }
          break;
        }
      }
      context.globalAlpha = 1;
    }
    const head = x(trace.time);
    if (head >= labels - 0.5 && head <= labels + plot() + 0.5) {
      context.fillStyle = palette.accent;
      context.fillRect(
        Math.min(Math.max(head, labels), labels + plot()) - 0.5,
        0,
        1,
        spanHeight,
      );
    }
  };

  return {
    count: rows.length,
    height,
    draw: (trace) => {
      if (!pinned)
        viewStart = duration <= 0 ? 0 : Math.max(0, trace.time - duration);
      sync(trace);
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
    timeAt: (px) =>
      px < labels || px > labels + plot()
        ? undefined
        : duration <= 0
          ? 0
          : viewStart + ((px - labels) / plot()) * duration,
    rowAt: (px, py) =>
      px < labels + plot() || py < 0
        ? undefined
        : rows[Math.floor((py + scrollTop) / rowHeight)],
    reset: () => {
      viewStart = 0;
      pinned = false;
      horizon = duration;
    },
  };
}
