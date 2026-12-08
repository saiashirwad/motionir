import { Effect, Schema, SchemaTransformation } from "effect";
import { Argument, Flag } from "effect/cli";
import type { Event, SceneIR } from "motionir";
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
  const settle = Effect.fn(function* (id: string, raw: string) {
    const known = ir.params[id];
    if (known === undefined)
      return yield* new InputError({
        message: `no param named ${id}; the params are ${Object.entries(
          ir.params,
        )
          .map(([name, each]) =>
            each.kind === "choice"
              ? `${name} (${each.values.join(" | ")})`
              : `${name} (${each.min} to ${each.max})`,
          )
          .join(", ")}`,
      });
    const Value: Schema.Codec<string | number, string> =
      known.kind === "choice"
        ? Schema.Literals(known.values)
        : Schema.FiniteFromString.check(
            Schema.isBetween({ minimum: known.min, maximum: known.max }),
          );
    return yield* Effect.mapError(
      Schema.decodeEffect(Value)(raw),
      ({ message }) => new InputError({ message: `${id}=${raw}: ${message}` }),
    );
  });
  return {
    params: Object.fromEntries(
      yield* Effect.forEach(Object.entries(input.param), ([id, raw]) =>
        Effect.map(settle(id, raw), (value) => [id, value] as const),
      ),
    ),
    events: yield* Effect.forEach(input.event, ([id, , raw, , at]) =>
      Effect.map(settle(id, raw), (value): Event =>
        typeof value === "number"
          ? { kind: "set", at, param: id, value }
          : { kind: "choose", at, param: id, value },
      ),
    ),
  };
});
