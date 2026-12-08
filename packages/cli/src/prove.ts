import { Clock, Console, Effect, Record, Stream } from "effect";
import { Command } from "effect/cli";
import { ChecksFailed } from "./errors.ts";
import { budget, file, json, scene } from "./input.ts";
import { describe, print, ProveOutput, reporting } from "./output.ts";
import { Prover } from "./Prover.ts";
import { SceneLoader } from "./SceneLoader.ts";

export const prove = Command.make(
  "prove",
  { file, scene, json, budget },
  Effect.fn(
    function* (input) {
      const loader = yield* SceneLoader;
      const prover = yield* Prover;
      const loaded = yield* loader.load(input.file, input.scene);
      const started = yield* Clock.currentTimeMillis;
      const outcomes = yield* prover
        .outcomes(loaded.scene, loaded.checks, {
          budgetMs: input.budget * 1000,
        })
        .pipe(
          Stream.zipWithIndex,
          Stream.map(([outcome, index]) => ({
            index: index + 1,
            outcome,
            sources: Record.filter(loaded.scene.sources, (_, id) =>
              outcome.layers.includes(id),
            ),
          })),
          Stream.tap((outcome) =>
            input.json
              ? Effect.void
              : Console.log(describe(loaded.file, outcome)),
          ),
          Stream.runCollect,
        );
      const ms = (yield* Clock.currentTimeMillis) - started;
      const failed = outcomes.filter(
        ({ outcome }) => outcome.status === "fail",
      ).length;
      const unknown = outcomes.filter(
        ({ outcome }) => outcome.status === "unknown",
      ).length;
      const ok = outcomes.every(
        ({ outcome }) =>
          outcome.status === "pass" || outcome.severity === "warning",
      );
      yield* input.json
        ? print(ProveOutput)({
            ok,
            file: loaded.file,
            scene: loaded.name,
            proved: outcomes.every(
              ({ outcome }) =>
                outcome.status === "pass" && outcome.scope === "all",
            ),
            ms,
            outcomes,
          })
        : Console.log(
            `${loaded.file} ${loaded.name}: ${outcomes.length - failed - unknown} passed, ${failed} failed, ${unknown} unknown in ${ms} ms`,
          );
      if (!ok) return yield* new ChecksFailed({ failed, unknown });
    },
    (effect, input) => reporting(input.json)(effect),
  ),
).pipe(
  Command.withShortDescription("Prove every exported check"),
  Command.withDescription(
    "Prove every exported check over all times and inputs. Exits 1 when an error-severity check fails or stays unknown, 2 when the scene cannot be loaded.",
  ),
  Command.withExamples([
    {
      command: "motionir prove examples/lamp.ts",
      description: "Print each check as it is decided",
    },
    {
      command: "motionir prove examples/lamp.ts --json --budget 2",
      description: "One JSON document, giving each check at most two seconds",
    },
  ]),
);
