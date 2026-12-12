#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Prover, SceneLoader } from "@motionir/effect";
import {
  Clock,
  Console,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Path,
} from "effect";
import { Command, Flag } from "effect/cli";
import { AgentRunner, defaultAgentCommand } from "./agent.ts";
import { Grader } from "./grade.ts";
import {
  encodeReportJson,
  renderMarkdownSummary,
  summarizeByCondition,
  summarizeByTask,
  summarizeByTrack,
} from "./report.ts";
import { taskById, tasks } from "./tasks.ts";
import {
  BenchmarkError,
  type BenchmarkReport,
  type BenchmarkTask,
  type Condition,
  type TaskRunResult,
  type Track,
} from "./types.ts";
import { WorkspaceManager } from "./workspace.ts";

export interface RunOptions {
  readonly agentCommand: string;
  readonly selectedTasks: ReadonlyArray<BenchmarkTask>;
  readonly conditions: ReadonlyArray<Condition>;
  readonly repeats: number;
  readonly outDir: string;
  readonly budgetSeconds: number;
  readonly timeoutSeconds: number;
  readonly concurrency: number;
  readonly keepWorkspaces: boolean;
}

export const runBenchmark = Effect.fn("runBenchmark")(function* (
  options: RunOptions,
) {
  if (options.repeats < 1) {
    return yield* new BenchmarkError({
      message: `repeats must be at least 1, got ${options.repeats}`,
    });
  }
  const workspaces = yield* WorkspaceManager;
  const agent = yield* AgentRunner;
  const grader = yield* Grader;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const jobs: Array<{
    readonly task: BenchmarkTask;
    readonly condition: Condition;
    readonly repeat: number;
  }> = [];
  for (let repeat = 1; repeat <= options.repeats; repeat++) {
    for (const task of options.selectedTasks) {
      for (const condition of options.conditions) {
        jobs.push({ task, condition, repeat });
      }
    }
  }

  const results: ReadonlyArray<TaskRunResult> = yield* Effect.forEach(
    jobs,
    ({ task, condition, repeat }) =>
      Effect.scoped(
        Effect.gen(function* () {
          const tag =
            options.repeats > 1
              ? `${condition} r${repeat}/${options.repeats}`
              : condition;
          yield* Console.log(`[${tag}] running ${task.id}...`);
          const prepared = yield* workspaces.prepare(task, condition, {
            keep: options.keepWorkspaces,
          });
          const run = yield* agent.run({
            command: options.agentCommand,
            prompt: prepared.prompt,
            cwd: prepared.dir,
            env: prepared.env,
            timeout: Duration.seconds(options.timeoutSeconds),
          });
          const graded = yield* grader.grade(
            task,
            prepared.sceneFile,
            Duration.seconds(options.budgetSeconds),
          );
          let verdict: string;
          if (graded.passed) verdict = "PASS";
          else if (graded.sceneLoaded) verdict = "FAIL";
          else verdict = "ERR";
          yield* Console.log(
            `[${tag}] ${task.id}: ${verdict} (${graded.checksPassed}/${graded.checksTotal}, ${graded.oracleViolations} bugs, prover ${graded.proverPassed}p/${graded.proverFailed}f/${graded.proverUnknown}u) in ${(run.durationMs / 1000).toFixed(1)}s`,
          );

          return {
            taskId: task.id,
            taskTitle: task.title,
            track: task.track,
            condition,
            repeat,
            passed: graded.passed,
            sceneLoaded: graded.sceneLoaded,
            ...(graded.loadError === undefined
              ? {}
              : { loadError: graded.loadError }),
            shapePassed: graded.shapePassed,
            shapeFailed: graded.shapeFailed,
            shapeTotal: graded.shapeTotal,
            oraclePassed: graded.oraclePassed,
            oracleViolations: graded.oracleViolations,
            oracleTotal: graded.oracleTotal,
            proverPassed: graded.proverPassed,
            proverFailed: graded.proverFailed,
            proverUnknown: graded.proverUnknown,
            proverTotal: graded.proverTotal,
            checksPassed: graded.checksPassed,
            checksFailed: graded.checksFailed,
            checksTotal: graded.checksTotal,
            durationMs: run.durationMs,
            gradeMs: graded.gradeMs,
            agentExitCode: run.exitCode,
            ...(run.numTurns === undefined ? {} : { numTurns: run.numTurns }),
            ...(run.usage === undefined ? {} : { usage: run.usage }),
            checks: graded.checks,
          };
        }),
      ),
    { concurrency: Math.max(1, options.concurrency) },
  );

  const nowMillis = yield* Clock.currentTimeMillis;
  const report: BenchmarkReport = {
    generatedAt: new Date(nowMillis).toISOString(),
    agentCommand: options.agentCommand,
    budgetSeconds: options.budgetSeconds,
    repeats: options.repeats,
    conditions: options.conditions,
    summaries: summarizeByCondition(options.conditions, results),
    trackSummaries: summarizeByTrack(options.conditions, results),
    taskStats: summarizeByTask(options.conditions, results),
    results,
  };

  yield* fs
    .makeDirectory(options.outDir, { recursive: true })
    .pipe(
      Effect.mapError(
        (cause) => new BenchmarkError({ message: cause.message }),
      ),
    );
  const jsonPath = path.join(options.outDir, "results.json");
  const mdPath = path.join(options.outDir, "summary.md");
  const jsonText = yield* encodeReportJson(report);
  const markdown = renderMarkdownSummary(report);
  yield* fs
    .writeFileString(jsonPath, `${jsonText}\n`)
    .pipe(
      Effect.mapError(
        (cause) => new BenchmarkError({ message: cause.message }),
      ),
    );
  yield* fs
    .writeFileString(mdPath, markdown)
    .pipe(
      Effect.mapError(
        (cause) => new BenchmarkError({ message: cause.message }),
      ),
    );
  yield* Console.log(`\nWrote ${jsonPath} and ${mdPath}\n\n${markdown}`);

  return report;
});

const resolveTasks = Effect.fn("resolveTasks")(function* (
  requested: ReadonlyArray<string>,
  tracks: ReadonlyArray<Track>,
) {
  const pool =
    tracks.length > 0
      ? tasks.filter((task) => tracks.includes(task.track))
      : tasks;
  if (requested.length === 0) return pool;
  const ids = requested.flatMap((entry) =>
    entry
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0),
  );
  const resolved: BenchmarkTask[] = [];
  for (const id of ids) {
    const found = taskById(id);
    if (found === undefined) {
      return yield* new BenchmarkError({
        message: `unknown task "${id}"; available: ${tasks.map((t) => t.id).join(", ")}`,
      });
    }
    resolved.push(found);
  }
  return resolved;
});

export const command = Command.make(
  "motionir-bench",
  {
    agent: Flag.String("agent").pipe(
      Flag.withDescription("Headless coding agent command"),
      Flag.withDefault(defaultAgentCommand),
    ),
    task: Flag.String("task").pipe(
      Flag.withAlias("t"),
      Flag.withDescription(
        "Task ID to run (repeatable or comma-separated); defaults to all",
      ),
      Flag.atLeast(0),
    ),
    track: Flag.Literals("track", ["author", "fix"]).pipe(
      Flag.withDescription(
        "Filter tasks by track (author or fix, repeatable); defaults to both",
      ),
      Flag.atLeast(0),
    ),
    condition: Flag.Literals("condition", ["baseline", "loop"]).pipe(
      Flag.withAlias("c"),
      Flag.withDescription(
        "Condition to run (repeatable); defaults to baseline and loop",
      ),
      Flag.atLeast(0),
    ),
    repeats: Flag.Int("repeats").pipe(
      Flag.withAlias("r"),
      Flag.withDescription("Number of repeat runs per task and condition"),
      Flag.withDefault(1),
    ),
    out: Flag.Path("out").pipe(
      Flag.withAlias("o"),
      Flag.withDescription("Directory for results.json and summary.md"),
      Flag.withDefault("out/bench-agent"),
    ),
    budget: Flag.Finite("budget").pipe(
      Flag.withDescription("Seconds allowed per hidden prove check"),
      Flag.withDefault(10),
    ),
    timeout: Flag.Finite("timeout").pipe(
      Flag.withDescription("Seconds allowed per agent invocation"),
      Flag.withDefault(300),
    ),
    concurrency: Flag.Int("concurrency").pipe(
      Flag.withDescription("Number of agent runs to execute concurrently"),
      Flag.withDefault(1),
    ),
    keepWorkspaces: Flag.Boolean("keep-workspaces").pipe(
      Flag.withDescription("Keep temp workspaces after grading"),
      Flag.withDefault(false),
    ),
  },
  Effect.fn(function* (input) {
    const selectedTasks = yield* resolveTasks(input.task, input.track);
    const conditions: ReadonlyArray<Condition> =
      input.condition.length > 0 ? input.condition : ["baseline", "loop"];
    yield* runBenchmark({
      agentCommand: input.agent,
      selectedTasks,
      conditions,
      repeats: input.repeats,
      outDir: input.out,
      budgetSeconds: input.budget,
      timeoutSeconds: input.timeout,
      concurrency: input.concurrency,
      keepWorkspaces: input.keepWorkspaces,
    });
  }),
).pipe(
  Command.withDescription(
    "Benchmark a headless coding agent authoring and fixing motionir scenes with and without the verification loop.",
  ),
);

export const benchLayer = Layer.mergeAll(
  WorkspaceManager.layer,
  AgentRunner.layer,
  Grader.layer.pipe(
    Layer.provide(Layer.mergeAll(SceneLoader.layer, Prover.layer)),
  ),
);

if (import.meta.main) {
  command.pipe(
    Command.run({ version: "0.1.0" }),
    Effect.provide(Layer.provideMerge(benchLayer, BunServices.layer)),
    BunRuntime.runMain,
  );
}
