import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record,
  Runtime,
  Schema,
} from "effect";
import { CliError } from "effect/cli";
import type { Location, Scene } from "motionir";
import { mkScene } from "motionir/ir";
import type { Check } from "motionir/prove";
import { LocationSchema, sceneModule } from "./schema.ts";

export class SceneLoadError extends Schema.TaggedError<SceneLoadError>()(
  "SceneLoadError",
  {
    file: Schema.String,
    message: Schema.String,
    location: Schema.optional(LocationSchema),
  },
) {
  override readonly [Runtime.errorExitCode] = 2;
  override get [CliError.userMessage]() {
    const { file, line, column } = this.location ?? { file: this.file };
    return line === undefined
      ? `${file}: ${this.message}`
      : `${file}:${line}:${column}: ${this.message}`;
  }
}

export interface LoadedScene {
  readonly file: string;
  readonly name: string;
  readonly scene: Scene;
  readonly checks: ReadonlyArray<Check>;
}

const BuildFailure = Schema.Struct({
  errors: Schema.NonEmptyArray(
    Schema.Struct({
      message: Schema.String,
      position: Schema.Struct({ line: Schema.Finite, column: Schema.Finite }),
    }),
  ),
});

export class SceneLoader extends Context.Service<
  SceneLoader,
  {
    load(
      file: string,
      scene: Option.Option<string>,
    ): Effect.Effect<LoadedScene, SceneLoadError>;
  }
>()("@motionir/effect/SceneLoader") {
  static readonly layer = Layer.effect(
    SceneLoader,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const cwd = path.resolve();
      const local = (location: Location): Location => ({
        ...location,
        file: path.relative(cwd, location.file),
      });

      const load = Effect.fn("SceneLoader.load")(function* (
        given: string,
        wanted: Option.Option<string>,
      ) {
        const absolute = path.resolve(given);
        const file = path.relative(cwd, absolute);
        const fail = (message: string) => new SceneLoadError({ file, message });

        const { mtime } = yield* Effect.mapError(fs.stat(absolute), () =>
          fail("no such file"),
        );
        const exported: Readonly<Record<string, unknown>> =
          yield* Effect.tryPromise({
            try: () =>
              import(
                `${absolute}?v=${Option.getOrUndefined(mtime)?.getTime()}`
              ),
            catch: (cause) =>
              Option.match(Schema.decodeUnknownOption(BuildFailure)(cause), {
                onSome: ({ errors: [{ message, position }] }) =>
                  new SceneLoadError({
                    file,
                    message,
                    location: { file, ...position },
                  }),
                onNone: () => {
                  const [, line, column] =
                    (cause instanceof Error ? (cause.stack ?? "") : "")
                      .split(`${absolute}:`)[1]
                      ?.match(/^(\d+):(\d+)/) ?? [];
                  return new SceneLoadError({
                    file,
                    message:
                      cause instanceof Error ? cause.message : String(cause),
                    location:
                      line === undefined
                        ? undefined
                        : { file, line: Number(line), column: Number(column) },
                  });
                },
              }),
          });

        const scenes = sceneModule(exported);
        const [first, ...rest] = Object.keys(scenes);
        if (first === undefined)
          return yield* fail("exports no scene; export the result of scene()");
        if (Option.isNone(wanted) && rest.length > 0)
          return yield* fail(
            `exports several scenes (${[first, ...rest].join(", ")}); pick one with --scene`,
          );
        const name = Option.getOrElse(wanted, () => first);
        const scene = scenes[name];
        if (scene === undefined)
          return yield* fail(
            `exports no scene named ${name}; it exports ${[first, ...rest].join(", ")}`,
          );

        const checks = scene.checks.map((check) => ({
          ...check,
          ...(check.source && { source: local(check.source) }),
        }));
        return {
          file,
          name,
          scene: mkScene({
            ir: scene.ir,
            refs: scene.refs,
            sources: Record.map(scene.sources, local),
            checks,
          }),
          checks,
        };
      });

      return SceneLoader.of({ load });
    }),
  );
}
