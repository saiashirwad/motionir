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
import { oracleChecks } from "./oracle.ts";
import type { BenchmarkTask, CheckOutcome } from "./types.ts";

export interface GradeResult {
  readonly sceneLoaded: boolean;
  readonly loadError?: string;
  readonly passed: boolean;
  readonly shapePassed: number;
  readonly shapeFailed: number;
  readonly shapeTotal: number;
  readonly oraclePassed: number;
  readonly oracleViolations: number;
  readonly oracleTotal: number;
  readonly proverPassed: number;
  readonly proverFailed: number;
  readonly proverUnknown: number;
  readonly proverTotal: number;
  readonly checksPassed: number;
  readonly checksFailed: number;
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
                    kind: "behavior",
                    status: "fail",
                    message: error.message,
                  })),
                ];
                return {
                  sceneLoaded: false,
                  loadError: error.message,
                  passed: false,
                  shapePassed: 0,
                  shapeFailed: skeleton.shapeChecks.length,
                  shapeTotal: skeleton.shapeChecks.length,
                  oraclePassed: 0,
                  oracleViolations: 0,
                  oracleTotal: skeleton.proveChecks.length,
                  proverPassed: 0,
                  proverFailed: 0,
                  proverUnknown: 0,
                  proverTotal: skeleton.proveChecks.length,
                  checksPassed: 0,
                  checksFailed: checks.length,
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
                const oracleResults = oracleChecks(loaded.scene, runnable);
                const timed = yield* Stream.runCollect(
                  prover.outcomes(loaded.scene, runnable, budget),
                );

                let cursor = 0;
                let oraclePassed = 0;
                let oracleViolations = 0;
                let proverPassed = 0;
                let proverFailed = 0;
                let proverUnknown = 0;

                const behaviorOutcomes: ReadonlyArray<CheckOutcome> =
                  plan.proveChecks.map((planned): CheckOutcome => {
                    if (planned.kind === "missing") {
                      return {
                        label: planned.label,
                        kind: "behavior",
                        status: "fail",
                        message: planned.message,
                      };
                    }
                    const oracle = oracleResults[cursor]!;
                    const { outcome } = timed[cursor]!;
                    cursor++;

                    if (oracle.status === "pass") oraclePassed++;
                    else oracleViolations++;

                    if (outcome.status === "pass") proverPassed++;
                    else if (outcome.status === "fail") proverFailed++;
                    else proverUnknown++;

                    return {
                      label: outcome.label,
                      kind: "behavior",
                      status: oracle.status,
                      ...(oracle.message === undefined
                        ? {}
                        : { message: oracle.message }),
                      proverStatus: outcome.status,
                      ...(outcome.status === "pass"
                        ? {}
                        : { proverMessage: outcome.message }),
                      checkedTraces: oracle.checkedTraces,
                    };
                  });

                const shapePassed = shapeOutcomes.filter(
                  (item) => item.status === "pass",
                ).length;
                const shapeFailed = shapeOutcomes.length - shapePassed;
                const checks = [...shapeOutcomes, ...behaviorOutcomes];
                const checksPassed = checks.filter(
                  (item) => item.status === "pass",
                ).length;
                const checksFailed = checks.length - checksPassed;
                const ended = yield* Clock.currentTimeMillis;

                return {
                  sceneLoaded: true,
                  passed: shapeFailed === 0 && checksFailed === 0,
                  shapePassed,
                  shapeFailed,
                  shapeTotal: shapeOutcomes.length,
                  oraclePassed,
                  oracleViolations,
                  oracleTotal: plan.proveChecks.length,
                  proverPassed,
                  proverFailed,
                  proverUnknown,
                  proverTotal: plan.proveChecks.length,
                  checksPassed,
                  checksFailed,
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
