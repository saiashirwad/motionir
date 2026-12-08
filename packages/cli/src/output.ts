import { Console, Effect, FileSystem, Path, Schema } from "effect";
import type { Trace } from "motionir";
import { showCause } from "motionir/prove";
import {
  EmitReportSchema,
  LocationSchema,
  TimedSchema,
} from "@motionir/effect/schema";
import { Failure, FileError } from "./errors.ts";
import { Sheet } from "./sheet.ts";

export const Proved = Schema.Struct({
  index: Schema.Int,
  ...TimedSchema.fields,
  sources: Schema.Record(Schema.String, LocationSchema),
});
export type Proved = typeof Proved.Type;

const subject = { file: Schema.String, scene: Schema.String };

export const ProveOutput = Schema.Struct({
  ok: Schema.Boolean,
  ...subject,
  proved: Schema.Boolean,
  ms: Schema.Finite,
  outcomes: Schema.Array(Proved),
});

export const FrameOutput = Schema.Struct({
  ok: Schema.Literal(true),
  ...subject,
  out: Schema.String,
  scale: Sheet.fields.scale,
  size: Sheet.fields.size,
  cells: Sheet.fields.cells,
});

export const EmitOutput = Schema.Struct({
  ok: Schema.Boolean,
  ...subject,
  outputs: Schema.Array(
    Schema.Struct({ path: Schema.String, report: EmitReportSchema }),
  ),
});

const FailureOutput = Schema.Struct({
  ok: Schema.Literal(false),
  error: Failure,
});

export const print =
  <S extends Schema.Codec<any, any>>(schema: S) =>
  (value: S["Type"]) =>
    Effect.flatMap(
      Effect.orDie(Schema.encodeEffect(Schema.fromJsonString(schema))(value)),
      Console.log,
    );

export const reporting =
  (json: boolean) =>
  <A, E, R>(self: Effect.Effect<A, E, R>) =>
    json
      ? Effect.tapError(self, (error) =>
          Schema.is(Failure)(error)
            ? print(FailureOutput)({ ok: false, error })
            : Effect.void,
        )
      : self;

export const save = Effect.fn("save")(function* (
  target: string,
  data: string | Uint8Array,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(target), { recursive: true }).pipe(
    Effect.andThen(
      typeof data === "string"
        ? fs.writeFileString(target, data)
        : fs.writeFile(target, data),
    ),
    Effect.mapError(({ message }) => new FileError({ path: target, message })),
  );
});

const at = ({ file, line, column }: typeof LocationSchema.Type) =>
  `${file}:${line}:${column}`;

const short = (value: number) => Number(value.toFixed(3));

export const flagsOf = ({ params, events, time }: Trace) =>
  [
    ...Object.entries(params).map(([id, value]) => `--param ${id}=${value}`),
    ...events.map(
      (event) => `--event ${event.param}=${event.value}@${short(event.at)}`,
    ),
    `--at ${short(time)}`,
  ].join(" ");

export const describe = (
  file: string,
  { index, outcome, ms, sources }: Proved,
) =>
  [
    `${{ pass: "✓", fail: "✗", unknown: "?" }[outcome.status]} ${index} ${outcome.label}  (${[
      outcome.kind,
      ...(outcome.severity === "warning" ? ["warning"] : []),
      `${short(ms)} ms`,
    ].join(", ")})`,
    ...(outcome.status === "pass"
      ? []
      : [
          ...(outcome.check.source
            ? [`at     ${at(outcome.check.source)}`]
            : []),
          `why    ${outcome.message}`,
          ...(outcome.status === "unknown"
            ? outcome.reason.causes.map((cause) => `cause  ${showCause(cause)}`)
            : []),
          ...Object.entries(sources).map(
            ([id, source]) => `layer  ${id} at ${at(source)}`,
          ),
          ...(outcome.status === "fail"
            ? [
                `when   ${flagsOf(outcome.counterexample.trace)}`,
                `fails  ${outcome.counterexample.during
                  .map(({ from, to }) => `${short(from)}s to ${short(to)}s`)
                  .join(", ")}`,
                `see    motionir frame ${file} --check ${index}`,
              ]
            : []),
        ].map((line) => `    ${line}`)),
  ].join("\n");
