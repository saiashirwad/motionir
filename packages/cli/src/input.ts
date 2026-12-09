import { Effect, Record } from "effect";
import { Argument, Flag } from "effect/cli";
import type { SceneIR } from "motionir";
import { traceIssues } from "motionir/ir";
import { InputError } from "./errors.ts";

export const file = Argument.Path("file").pipe(
  Argument.withDescription("Module that exports a scene and its checks"),
);

export const scene = Flag.String("scene").pipe(
  Flag.withDescription("Exported scene to use when the module has several"),
  Flag.optional,
);

export const json = Flag.Boolean("json").pipe(
  Flag.withDescription("Print one line of JSON on stdout instead of text"),
  Flag.withDefault(false),
);

export const param = Flag.KeyValuePair("param").pipe(
  Flag.withAlias("p"),
  Flag.withDescription("Value of a param, as name=value"),
  Flag.withDefault({}),
);

export const out = Flag.Path("out").pipe(
  Flag.withAlias("o"),
  Flag.withDescription("Where to write; defaults to out/<scene file name>/"),
  Flag.optional,
);

export const stateOf = Effect.fn("stateOf")(function* (
  ir: SceneIR,
  rawParams: Readonly<Record<string, string>>,
) {
  const params = Record.map(rawParams, (raw, id) =>
    ir.params[id]?.kind === "range" ? Number(raw) : raw,
  );
  const issues = traceIssues(ir, { time: 0, params });
  if (issues.length > 0)
    return yield* new InputError({
      message: issues
        .map(({ path, message }) => `${path}: ${message}`)
        .join("\n"),
      issues,
    });
  return params;
});
