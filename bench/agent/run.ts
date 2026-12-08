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
} from "./report.ts";
import { taskById, tasks } from "./tasks.ts";
import {
  BenchmarkError,
  type BenchmarkReport,
  type BenchmarkTask,
  type Condition,
  type TaskRunResult,
} from "./types.ts";
import { WorkspaceManager } from "./workspace.ts";

export interface RunOptions {
  readonly agentCommand: string;
  readonly selectedTasks: ReadonlyArray<BenchmarkTask>;
  readonly conditions: ReadonlyArray<Condition>;
  readonly outDir: string;
  readonly budgetSeconds: number;
  readonly timeoutSeconds: number;
  readonly concurrency: number;
  readonly keepWorkspaces: boolean;
}

export const runBenchmark = Effect.fn("runBenchmark")(function* (
  options: RunOptions,
) {
  const workspaces = yield* WorkspaceManager;
  const agent = yield* AgentRunner;
  const grader = yield* Grader;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const jobs = options.selectedTasks.flatMap((task) =>
    options.conditions.map((condition) => ({ task, condition })),
  );

  const results: ReadonlyArray<TaskRunResult> = yield* Effect.forEach(
    jobs,
    ({ task, condition }) =>
      Effect.scoped(
        Effect.gen(function* () {
          yield* Console.log(`[${condition}] running ${task.id}...`);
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
          const verdict = graded.passed
            ? "PASS"
            : graded.sceneLoaded
              ? "FAIL"
              : "ERR";
          yield* Console.log(
            `[${condition}] ${task.id}: ${verdict} (${graded.checksPassed}/${graded.checksTotal}) in ${(run.durationMs / 1000).toFixed(1)}s`,
          );
          return {
            taskId: task.id,
            taskTitle: task.title,
            track: task.track,
            condition,
            passed: graded.passed,
            sceneLoaded: graded.sceneLoaded,
            ...(graded.loadError === undefined
              ? {}
              : { loadError: graded.loadError }),
            checksPassed: graded.checksPassed,
            checksFailed: graded.checksFailed,
            checksUnknown: graded.checksUnknown,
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
    conditions: options.conditions,
    summaries: summarizeByCondition(options.conditions, results),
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
) {
  if (requested.length === 0) return tasks;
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
    condition: Flag.Literals("condition", ["baseline", "loop"]).pipe(
      Flag.withAlias("c"),
      Flag.withDescription(
        "Condition to run (repeatable); defaults to baseline and loop",
      ),
      Flag.atLeast(0),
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
    const selectedTasks = yield* resolveTasks(input.task);
    const conditions: ReadonlyArray<Condition> =
      input.condition.length > 0 ? input.condition : ["baseline", "loop"];
    yield* runBenchmark({
      agentCommand: input.agent,
      selectedTasks,
      conditions,
      outDir: input.out,
      budgetSeconds: input.budget,
      timeoutSeconds: input.timeout,
      concurrency: input.concurrency,
      keepWorkspaces: input.keepWorkspaces,
    });
  }),
).pipe(
  Command.withDescription(
    "Benchmark a headless coding agent authoring motionir scenes with and without the verification loop.",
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
