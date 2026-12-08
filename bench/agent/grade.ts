import { Prover, SceneLoader } from "@motionir/effect";
import {
  Clock,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Stream,
} from "effect";
import { scene } from "motionir";
import type { Check } from "motionir/prove";
import type { BenchmarkTask, CheckOutcome } from "./types.ts";

export interface GradeResult {
  readonly sceneLoaded: boolean;
  readonly loadError?: string;
  readonly passed: boolean;
  readonly checksPassed: number;
  readonly checksFailed: number;
  readonly checksUnknown: number;
  readonly checksTotal: number;
  readonly gradeMs: number;
  readonly checks: ReadonlyArray<CheckOutcome>;
}

const emptyScene = scene({ size: [1, 1], duration: 0 }, () => ({}));

export class Grader extends Context.Service<
  Grader,
  {
    grade(
      task: BenchmarkTask,
      sceneFile: string,
      budget: Duration.Input,
    ): Effect.Effect<GradeResult>;
  }
>()("@motionir/bench/Grader") {
  static readonly layer = Layer.effect(
    Grader,
    Effect.gen(function* () {
      const loader = yield* SceneLoader;
      const prover = yield* Prover;

      const grade = Effect.fn("Grader.grade")(function* (
        task: BenchmarkTask,
        sceneFile: string,
        budget: Duration.Input,
      ) {
        const started = yield* Clock.currentTimeMillis;
        return yield* Effect.matchEffect(
          loader.load(sceneFile, Option.none()),
          {
            onFailure: (error) =>
              Effect.map(Clock.currentTimeMillis, (ended): GradeResult => {
                const skeleton = task.grade(emptyScene);
                const checks: ReadonlyArray<CheckOutcome> = [
                  ...skeleton.shapeChecks.map((shape): CheckOutcome => ({
                    label: shape.label,
                    kind: "shape",
                    status: "fail",
                    message: error.message,
                  })),
                  ...skeleton.proveChecks.map((planned): CheckOutcome => ({
                    label:
                      planned.kind === "check"
                        ? planned.check.label
                        : planned.label,
                    kind: "prove",
                    status: "fail",
                    message: error.message,
                  })),
                ];
                return {
                  sceneLoaded: false,
                  loadError: error.message,
                  passed: false,
                  checksPassed: 0,
                  checksFailed: checks.length,
                  checksUnknown: 0,
                  checksTotal: checks.length,
                  gradeMs: ended - started,
                  checks,
                };
              }),
            onSuccess: (loaded) =>
              Effect.gen(function* () {
                const plan = task.grade(loaded.scene);
                const shapeOutcomes: ReadonlyArray<CheckOutcome> =
                  plan.shapeChecks.map((shape) => ({
                    label: shape.label,
                    kind: "shape",
                    status: shape.pass ? "pass" : "fail",
                    ...(shape.message === undefined
                      ? {}
                      : { message: shape.message }),
                  }));

                const runnable: ReadonlyArray<Check> = plan.proveChecks.flatMap(
                  (planned) =>
                    planned.kind === "check" ? [planned.check] : [],
                );
                const timed = yield* Stream.runCollect(
                  prover.outcomes(loaded.scene, runnable, budget),
                );
                let cursor = 0;
                const proveOutcomes: ReadonlyArray<CheckOutcome> =
                  plan.proveChecks.map((planned): CheckOutcome => {
                    if (planned.kind === "missing") {
                      return {
                        label: planned.label,
                        kind: "prove",
                        status: "fail",
                        message: planned.message,
                      };
                    }
                    const entry = timed[cursor++]!;
                    const { outcome } = entry;
                    return {
                      label: outcome.label,
                      kind: "prove",
                      status: outcome.status,
                      ...(outcome.status === "pass"
                        ? {}
                        : { message: outcome.message }),
                    };
                  });

                const checks = [...shapeOutcomes, ...proveOutcomes];
                const checksPassed = checks.filter(
                  (item) => item.status === "pass",
                ).length;
                const checksFailed = checks.filter(
                  (item) => item.status === "fail",
                ).length;
                const checksUnknown = checks.filter(
                  (item) => item.status === "unknown",
                ).length;
                const ended = yield* Clock.currentTimeMillis;

                return {
                  sceneLoaded: true,
                  passed: checksFailed === 0 && checksUnknown === 0,
                  checksPassed,
                  checksFailed,
                  checksUnknown,
                  checksTotal: checks.length,
                  gradeMs: ended - started,
                  checks,
                };
              }),
          },
        );
      });

      return Grader.of({ grade });
    }),
  );
}
