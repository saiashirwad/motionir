import { Schema } from "effect";
import type { SceneIR, Trace } from "motionir";
import type { Outcome } from "motionir/prove";
import { SceneIRSchema, TraceSchema } from "@motionir/effect/schema";

export const Cell = Schema.Struct({
  label: Schema.String,
  trace: TraceSchema,
  marks: Schema.Array(Schema.String),
});
export type Cell = typeof Cell.Type;

export const Sheet = Schema.Struct({
  ir: SceneIRSchema,
  scale: Schema.Finite,
  size: Schema.Tuple([Schema.Finite, Schema.Finite]),
  cells: Schema.Array(
    Schema.Struct({
      ...Cell.fields,
      box: Schema.Tuple([
        Schema.Finite,
        Schema.Finite,
        Schema.Finite,
        Schema.Finite,
      ]),
    }),
  ),
});
export type Sheet = typeof Sheet.Type;

const gap = 16;
const caption = 24;

export const sheetOf = (
  ir: SceneIR,
  cells: ReadonlyArray<Cell>,
  { columns, scale }: { readonly columns: number; readonly scale: number },
): Sheet => {
  const [w, h] = ir.size;
  const [only, ...others] = cells;
  if (only !== undefined && others.length === 0)
    return { ir, scale, size: [w, h], cells: [{ ...only, box: [0, 0, w, h] }] };
  const across = Math.max(1, Math.min(columns, cells.length));
  const down = Math.ceil(cells.length / across);
  return {
    ir,
    scale,
    size: [gap + across * (w + gap), gap + down * (h + caption + gap)],
    cells: cells.map((cell, index) => ({
      ...cell,
      box: [
        gap + (index % across) * (w + gap),
        gap + Math.floor(index / across) * (h + caption + gap),
        w,
        h,
      ],
    })),
  };
};

export const moments = (
  state: Omit<Trace, "time">,
  times: ReadonlyArray<number>,
  marks: ReadonlyArray<string>,
): ReadonlyArray<Cell> =>
  times.map((time) => ({
    label: `t=${Number(time.toFixed(2))}s`,
    trace: { ...state, time },
    marks,
  }));

export const overview = (ir: SceneIR, count: number): ReadonlyArray<Cell> => [
  ...moments(
    { params: {}, events: [] },
    Array.from(
      { length: Math.max(1, count) },
      (_, index) => (index * ir.duration) / Math.max(1, count - 1),
    ),
    [],
  ),
  ...Object.entries(ir.params).flatMap(([id, param]) =>
    (param.kind === "choice" ? param.values : [param.min, param.max])
      .filter((value) => value !== param.initial)
      .map((value) => ({
        label: `${id}=${value}`,
        trace: { time: ir.duration, params: { [id]: value }, events: [] },
        marks: [],
      })),
  ),
  ...Object.entries(ir.clocks).flatMap(([id, clock]): ReadonlyArray<Cell> => {
    if (clock.kind !== "since") return [];
    const param = ir.params[clock.param];
    if (param?.kind !== "choice") return [];
    const other =
      param.initial !== clock.value
        ? param.initial
        : param.values.find((value) => value !== clock.value);
    if (other === undefined) return [];
    const [before, after] =
      clock.edge === "enter" ? [other, clock.value] : [clock.value, other];
    const fireAt = Math.min(1, ir.duration / 2);
    return [
      {
        label: `${id} (${clock.edge} ${clock.param}=${clock.value})`,
        trace: {
          time: fireAt + clock.duration * 0.4,
          params: before === param.initial ? {} : { [clock.param]: before },
          events: [
            { kind: "choose", at: fireAt, param: clock.param, value: after },
          ],
        },
        marks: [],
      },
    ];
  }),
];

export const counterexamples = (
  outcomes: ReadonlyArray<Outcome>,
): ReadonlyArray<Cell> =>
  outcomes.flatMap((outcome, index) =>
    outcome.status === "fail"
      ? [
          {
            label: `✗ ${index + 1} ${outcome.label}`,
            trace: outcome.counterexample.trace,
            marks: outcome.layers,
          },
        ]
      : [],
  );
