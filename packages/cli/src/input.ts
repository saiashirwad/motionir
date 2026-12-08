import { Effect, Record, Schema, SchemaTransformation } from "effect";
import { Argument, Flag } from "effect/cli";
import type { Event, SceneIR } from "motionir";
import { traceIssues } from "motionir/ir";
import { InputError } from "./errors.ts";

const Change = Schema.String.pipe(
  Schema.decodeTo(
    Schema.TemplateLiteralParser([
      Schema.String,
      "=",
      Schema.String,
      "@",
      Schema.FiniteFromString,
    ]),
    SchemaTransformation.passthroughSupertype(),
  ),
);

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
  Flag.withDescription("Settled value of a param, as name=value"),
  Flag.withDefault({}),
);

export const event = Flag.String("event").pipe(
  Flag.withAlias("e"),
  Flag.withDescription("Change of a param at a time, as name=value@seconds"),
  Flag.withSchema(Change),
  Flag.atLeast(0),
);

export const budget = Flag.Finite("budget").pipe(
  Flag.withDescription("Seconds allowed per check; past it a check is unknown"),
  Flag.withDefault(10),
);

export const out = Flag.Path("out").pipe(
  Flag.withAlias("o"),
  Flag.withDescription("Where to write; defaults to out/<scene file name>/"),
  Flag.optional,
);

export const stateOf = Effect.fn("stateOf")(function* (
  ir: SceneIR,
  input: {
    readonly param: Readonly<Record<string, string>>;
    readonly event: ReadonlyArray<typeof Change.Type>;
  },
) {
  const valueOf = (id: string, raw: string) =>
    ir.params[id]?.kind === "range" ? Number(raw) : raw;
  const state = {
    params: Record.map(input.param, (raw, id) => valueOf(id, raw)),
    events: input.event.map(([param, , raw, , at]): Event => {
      const value = valueOf(param, raw);
      return typeof value === "number"
        ? { kind: "set", at, param, value }
        : { kind: "choose", at, param, value };
    }),
  };
  const issues = traceIssues(ir, state);
  if (issues.length > 0)
    return yield* new InputError({
      message: issues
        .map(({ path, message }) => `${path}: ${message}`)
        .join("\n"),
      issues,
    });
  return state;
});
