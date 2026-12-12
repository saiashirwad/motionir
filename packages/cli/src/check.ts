import { Checker, SceneLoader } from "@motionir/effect";
import { Clock, Console, Effect, Record, Stream } from "effect";
import { Command } from "effect/cli";
import { summarize } from "motionir/check";
import { ChecksFailed } from "./errors.ts";
import { file, json, scene } from "./input.ts";
import { describe, print, CheckOutput, reporting } from "./output.ts";

export const checkCommand = Command.make(
  "check",
  { file, scene, json },
  Effect.fn(
    function* (input) {
      const loader = yield* SceneLoader;
      const checker = yield* Checker;
      const loaded = yield* loader.load(input.file, input.scene);
      const started = yield* Clock.currentTimeMillis;
      const outcomes = yield* checker
        .outcomes(loaded.scene, loaded.checks)
        .pipe(
          Stream.zipWithIndex,
          Stream.map(([{ outcome, ms }, index]) => ({
            index: index + 1,
            outcome,
            ms,
            sources: Record.filter(loaded.scene.sources, (_, id) =>
              outcome.layers.includes(id),
            ),
          })),
          Stream.tap((each) =>
            input.json ? Effect.void : Console.log(describe(loaded.file, each)),
          ),
          Stream.runCollect,
        );
      const ms = (yield* Clock.currentTimeMillis) - started;
      const { ok, pass, fail } = summarize(
        outcomes.map(({ outcome }) => outcome),
      );
      yield* input.json
        ? print(CheckOutput)({
            ok,
            coverage: "sampled",
            file: loaded.file,
            scene: loaded.name,
            ms,
            outcomes,
          })
        : Console.log(
            `${loaded.file} ${loaded.name}: ${pass} passed, ${fail} failed in ${ms} ms (sampled states)`,
          );
      if (!ok) return yield* new ChecksFailed({ failed: fail });
    },
    (effect, input) => reporting(input.json)(effect),
  ),
).pipe(
  Command.withShortDescription("Check sampled scene states"),
  Command.withDescription(
    "Search for counterexamples across time and inputs. A pass means no violation was found in the states searched. Narrow failures can be missed. Exits 1 when an error-severity check fails, 2 when the scene cannot be loaded.",
  ),
  Command.withExamples([
    {
      command: "motionir check examples/kinetic.ts",
      description: "Print each check as it is decided",
    },
    {
      command: "motionir check examples/kinetic.ts --json",
      description: "One JSON document",
    },
  ]),
);
