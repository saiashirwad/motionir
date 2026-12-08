import { expect, test } from "bun:test";
import { BunServices } from "@effect/platform-bun";
import { Duration, Effect, FileSystem, Layer, Path, Schema } from "effect";
import { scene } from "motionir";
import {
  buildArgv,
  defaultAgentCommand,
  parseAgentTelemetry,
  splitCommand,
} from "./agent.ts";
import { Grader } from "./grade.ts";
import { renderMarkdownSummary, spreadOf } from "./report.ts";
import { benchLayer, runBenchmark } from "./run.ts";
import { authorTasks, fixTasks, taskById, tasks } from "./tasks.ts";
import { BenchmarkReportSchema } from "./types.ts";
import {
  baselineDocsFrom,
  sanitizePathForBaseline,
  WorkspaceManager,
} from "./workspace.ts";

const runtimeLayer = Layer.provideMerge(benchLayer, BunServices.layer);

const runWithLayer = <A, E>(
  effect: Effect.Effect<A, E, Layer.Success<typeof runtimeLayer>>,
) => Effect.runPromise(Effect.provide(effect, runtimeLayer));

const emptyScene = scene({ size: [1, 1], duration: 0 }, () => ({}));

test("benchmark defines 20 authoring tasks and 7 bug-fixing tasks with unique IDs and well-formed hidden graders", () => {
  expect(authorTasks.length).toBe(20);
  expect(fixTasks.length).toBe(7);
  expect(tasks.length).toBe(27);
  const ids = new Set(tasks.map((task) => task.id));
  expect(ids.size).toBe(tasks.length);
  for (const task of tasks) {
    expect(task.brief.length).toBeGreaterThan(80);
    const plan = task.grade(emptyScene);
    expect(plan.shapeChecks.length).toBeGreaterThanOrEqual(3);
    expect(plan.proveChecks.length).toBeGreaterThanOrEqual(3);
  }
});

test("every bug-fixing starter scene loads, passes all shape checks, and fails hidden prove checks", async () => {
  await runWithLayer(
    Effect.forEach(fixTasks, (task) =>
      Effect.scoped(
        Effect.gen(function* () {
          const workspaces = yield* WorkspaceManager;
          const grader = yield* Grader;
          const fs = yield* FileSystem.FileSystem;

          expect(task.initialScene).toBeDefined();
          const ws = yield* workspaces.prepare(task, "baseline");
          expect(yield* fs.exists(ws.sceneFile)).toBe(true);

          const graded = yield* grader.grade(
            task,
            ws.sceneFile,
            Duration.seconds(5),
          );
          expect(graded.sceneLoaded).toBe(true);
          const shapeFailures = graded.checks.filter(
            (item) => item.kind === "shape" && item.status !== "pass",
          );
          expect(shapeFailures).toEqual([]);
          const proveFailures = graded.checks.filter(
            (item) => item.kind === "prove" && item.status === "fail",
          );
          expect(proveFailures.length).toBeGreaterThanOrEqual(2);
          expect(graded.passed).toBe(false);
        }),
      ),
    ),
  );
});

test("buildArgv handles default agy command, placeholders, and custom commands", () => {
  expect(splitCommand(`agy -p --model "gemini-4-neon-medium"`)).toEqual([
    "agy",
    "-p",
    "--model",
    "gemini-4-neon-medium",
  ]);

  const agy = buildArgv(defaultAgentCommand, "Write scene.ts");
  expect(agy.bin).toBe("agy");
  expect(agy.args).toEqual([
    "-p",
    "Write scene.ts",
    "--model",
    "gemini-4-neon-medium",
    "--mode",
    "auto",
    "--output-format",
    "json",
  ]);

  const custom = buildArgv("my-agent --prompt-text {prompt} --fast", "hello");
  expect(custom).toEqual({
    bin: "my-agent",
    args: ["--prompt-text", "hello", "--fast"],
  });

  const plain = buildArgv("bun script.ts --flag", "task prompt");
  expect(plain).toEqual({
    bin: "bun",
    args: ["script.ts", "--flag", "task prompt"],
  });
});

test("parseAgentTelemetry decodes agy JSON lines after warnings and ignores plain text", () => {
  const agyStdout = [
    "warning: --mode auto is not available for this account; continuing in the default mode.",
    JSON.stringify({
      conversation_id: "conv-1",
      status: "SUCCESS",
      response: "done",
      num_turns: 4,
      usage: {
        input_tokens: 1200,
        output_tokens: 340,
        thinking_tokens: 90,
        cache_read_tokens: 800,
        total_tokens: 1540,
      },
    }),
  ].join("\n");

  expect(parseAgentTelemetry(agyStdout)).toEqual({
    numTurns: 4,
    usage: {
      inputTokens: 1200,
      outputTokens: 340,
      thinkingTokens: 90,
      cacheReadTokens: 800,
      totalTokens: 1540,
    },
  });

  expect(parseAgentTelemetry("plain stdout with no json")).toEqual({});
});

test("workspaces isolate baseline vs loop and close all CLI, prover, and doc leaks", async () => {
  const task = taskById("morph-button")!;
  let baselineDir = "";
  let loopDir = "";

  await runWithLayer(
    Effect.gen(function* () {
      const workspaces = yield* WorkspaceManager;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      yield* Effect.scoped(
        Effect.gen(function* () {
          const fakeBin = yield* fs.makeTempDirectoryScoped({
            prefix: "motionir-fake-bin-",
          });
          yield* fs.writeFileString(
            path.join(fakeBin, "motionir"),
            "#!/bin/sh\n",
          );
          const delimiter = path.sep === "\\" ? ";" : ":";
          const sanitized = yield* sanitizePathForBaseline(
            `${fakeBin}${delimiter}/usr/bin`,
          );
          expect(sanitized.split(delimiter)).not.toContain(fakeBin);
          expect(sanitized.split(delimiter)).toContain("/usr/bin");
        }),
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          const base = yield* workspaces.prepare(task, "baseline");
          baselineDir = base.dir;
          const docs = yield* fs.readFileString(
            path.join(base.dir, "docs", "llms.md"),
          );
          expect(docs).toContain("## `motionir`");
          expect(docs).toContain("## `motionir/fonts`");
          for (const forbidden of [
            "motionir/prove",
            "motionir/expr",
            "motionir/query",
            "@motionir/cli",
            "@motionir/effect",
            "motionir prove",
            "motionir frame",
            "motionir sheet",
            "proveCheck",
            "SKILL.md",
          ]) {
            expect(docs).not.toContain(forbidden);
          }

          expect(
            yield* fs.exists(path.join(base.dir, "node_modules", "motionir")),
          ).toBe(true);
          expect(
            yield* fs.exists(
              path.join(base.dir, "skills", "motionir", "SKILL.md"),
            ),
          ).toBe(false);
          expect(
            yield* fs.exists(path.join(base.dir, "node_modules", ".bin")),
          ).toBe(false);
          expect(yield* fs.exists(path.join(base.dir, "bench"))).toBe(false);

          const pkg = Schema.decodeUnknownSync(
            Schema.fromJsonString(
              Schema.Struct({
                scripts: Schema.optionalKey(
                  Schema.Record(Schema.String, Schema.String),
                ),
              }),
            ),
          )(yield* fs.readFileString(path.join(base.dir, "package.json")));
          expect(pkg.scripts).toBeUndefined();

          const baseEnv = { ...process.env, PATH: base.env.PATH ?? "" };
          const okImport = Bun.spawnSync(
            [
              "bun",
              "-e",
              `await import("motionir"); await import("motionir/fonts");`,
            ],
            { cwd: base.dir, env: baseEnv },
          );
          expect(okImport.exitCode).toBe(0);

          for (const blocked of [
            "motionir/prove",
            "motionir/expr",
            "motionir/query",
            "@motionir/cli",
            "@motionir/effect",
          ]) {
            const attempt = Bun.spawnSync(
              ["bun", "-e", `await import(${JSON.stringify(blocked)})`],
              { cwd: base.dir, env: baseEnv },
            );
            expect(attempt.exitCode).not.toBe(0);
          }

          const cliAttempt = Bun.spawnSync(
            ["sh", "-c", "command -v motionir"],
            {
              cwd: base.dir,
              env: baseEnv,
            },
          );
          expect(cliAttempt.exitCode).not.toBe(0);
        }),
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          const loop = yield* workspaces.prepare(task, "loop");
          loopDir = loop.dir;
          const docs = yield* fs.readFileString(
            path.join(loop.dir, "docs", "llms.md"),
          );
          expect(docs).toContain("## `motionir/prove`");
          expect(docs).toContain("## `@motionir/cli`");
          expect(
            yield* fs.exists(
              path.join(loop.dir, "skills", "motionir", "SKILL.md"),
            ),
          ).toBe(true);
          expect(
            yield* fs.exists(
              path.join(loop.dir, "node_modules", ".bin", "motionir"),
            ),
          ).toBe(true);
          expect(yield* fs.exists(path.join(loop.dir, "bench"))).toBe(false);
          const loopEnv = { ...process.env, PATH: loop.env.PATH ?? "" };
          const cliFound = Bun.spawnSync(["sh", "-c", "command -v motionir"], {
            cwd: loop.dir,
            env: loopEnv,
          });
          expect(cliFound.exitCode).toBe(0);
        }),
      );

      expect(yield* fs.exists(baselineDir)).toBe(false);
      expect(yield* fs.exists(loopDir)).toBe(false);
    }),
  );
  expect(baselineDocsFrom("## `motionir/prove`\n- `prove`")).not.toContain(
    "prove",
  );
});

const validStackedToasts = `
import { cubic, scene } from "motionir";

const ease = cubic(0.2, 0.7, 0.2, 1);

export const stacked = scene({ size: [360, 280], duration: 4 }, (s) => {
  const topToast = s.choice("topToast", ["hidden", "shown"], { transition: 0.4, ease });
  const bottomToast = s.choice("bottomToast", ["hidden", "shown"], { transition: 0.4, ease });
  s.rect("backdrop", { size: [360, 280], offset: [180, 140], fill: "#0f172a" });
  s.group("upper", { offset: topToast.match({ hidden: [540, 100], shown: [180, 100] }) }, (g) => {
    g.rect("upperSurface", { size: [260, 48], radius: 14, fill: "#1e293b" });
    g.text("upperLabel", { content: "Sync complete", fontSize: 14, weight: 600, fill: "#f8fafc" });
  });
  s.group("lower", { offset: bottomToast.match({ hidden: [180, 320], shown: [180, 180] }) }, (g) => {
    g.rect("lowerSurface", { size: [260, 48], radius: 14, fill: "#1e293b" });
    g.text("lowerLabel", { content: "Backup uploaded", fontSize: 14, weight: 600, fill: "#f8fafc" });
  });
  return { topToast, bottomToast };
});
`;

const collidingStackedToasts = validStackedToasts.replace(
  "hidden: [180, 320]",
  "hidden: [180, -40]",
);

test("grader deterministically passes valid scenes, catches hidden bugs, and handles missing scenes", async () => {
  const task = taskById("stacked-toasts")!;

  await runWithLayer(
    Effect.scoped(
      Effect.gen(function* () {
        const workspaces = yield* WorkspaceManager;
        const grader = yield* Grader;
        const fs = yield* FileSystem.FileSystem;

        const ws = yield* workspaces.prepare(task, "baseline");

        const missing = yield* grader.grade(
          task,
          ws.sceneFile,
          Duration.seconds(5),
        );
        expect(missing.sceneLoaded).toBe(false);
        expect(missing.passed).toBe(false);
        expect(missing.checksPassed).toBe(0);
        expect(missing.checksTotal).toBeGreaterThan(8);

        yield* fs.writeFileString(ws.sceneFile, validStackedToasts);
        const first = yield* grader.grade(
          task,
          ws.sceneFile,
          Duration.seconds(5),
        );
        const second = yield* grader.grade(
          task,
          ws.sceneFile,
          Duration.seconds(5),
        );
        expect(first.passed).toBe(true);
        expect(first.checksPassed).toBe(first.checksTotal);
        expect(first.checks).toEqual(second.checks);

        yield* fs.writeFileString(ws.sceneFile, collidingStackedToasts);
        const buggy = yield* grader.grade(
          task,
          ws.sceneFile,
          Duration.seconds(5),
        );
        expect(buggy.sceneLoaded).toBe(true);
        expect(buggy.passed).toBe(false);
        expect(
          buggy.checks.some(
            (item) =>
              item.kind === "prove" &&
              item.status === "fail" &&
              item.label.includes("never overlap"),
          ),
        ).toBe(true);
      }),
    ),
  );
});

test("runBenchmark executes repeats end-to-end with mean, spread, and per-task pass rates", async () => {
  expect(spreadOf([10, 20, 30])).toEqual({
    mean: 20,
    min: 10,
    max: 30,
    std: Math.sqrt(200 / 3),
  });

  const task = taskById("stacked-toasts")!;

  await runWithLayer(
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tmpOut = yield* fs.makeTempDirectoryScoped({
          prefix: "motionir-bench-out-",
        });
        const counterFile = path.join(tmpOut, "counter.txt");
        yield* fs.writeFileString(counterFile, "0");
        const mockAgent = path.join(tmpOut, "mock-agent.ts");
        yield* fs.writeFileString(
          mockAgent,
          [
            `import { existsSync, readFileSync, writeFileSync } from "node:fs";`,
            `const isLoop = existsSync("skills/motionir/SKILL.md");`,
            `const n = Number(readFileSync(${JSON.stringify(counterFile)}, "utf8")) + 1;`,
            `writeFileSync(${JSON.stringify(counterFile)}, String(n));`,
            `const passBaseline = n === 1;`,
            `const code = isLoop || passBaseline ? ${JSON.stringify(validStackedToasts)} : ${JSON.stringify(collidingStackedToasts)};`,
            `writeFileSync("scene.ts", code);`,
            `console.log(JSON.stringify({ num_turns: isLoop ? 3 : 1, usage: { input_tokens: 500 + n * 10, output_tokens: 200, total_tokens: 700 + n * 10 } }));`,
          ].join("\n"),
        );

        const report = yield* runBenchmark({
          agentCommand: `bun ${mockAgent}`,
          selectedTasks: [task],
          conditions: ["baseline", "loop"],
          repeats: 3,
          outDir: tmpOut,
          budgetSeconds: 5,
          timeoutSeconds: 30,
          concurrency: 1,
          keepWorkspaces: false,
        });

        expect(report.repeats).toBe(3);
        expect(report.results.length).toBe(6);
        const baseSummary = report.summaries.find(
          (s) => s.condition === "baseline",
        )!;
        const loopSummary = report.summaries.find(
          (s) => s.condition === "loop",
        )!;
        expect(baseSummary.runsPassed).toBe(1);
        expect(baseSummary.runsTotal).toBe(3);
        expect(loopSummary.runsPassed).toBe(3);
        expect(loopSummary.runsTotal).toBe(3);
        expect(baseSummary.tokens?.max).toBeGreaterThan(
          baseSummary.tokens?.min ?? 0,
        );

        const baseTaskStat = report.taskStats.find(
          (s) => s.taskId === "stacked-toasts" && s.condition === "baseline",
        )!;
        expect(baseTaskStat.runsPassed).toBe(1);
        expect(baseTaskStat.runsTotal).toBe(3);
        expect(baseTaskStat.checksPassed.min).toBe(14);
        expect(baseTaskStat.checksPassed.max).toBe(16);

        const rawJson = yield* fs.readFileString(
          path.join(tmpOut, "results.json"),
        );
        const decoded = Schema.decodeUnknownSync(
          Schema.fromJsonString(BenchmarkReportSchema),
        )(rawJson);
        expect(decoded.repeats).toBe(3);
        expect(decoded.trackSummaries.length).toBe(2);
        expect(decoded.taskStats.length).toBe(2);

        const md = yield* fs.readFileString(path.join(tmpOut, "summary.md"));
        expect(md).toBe(renderMarkdownSummary(report));
        expect(md).toContain("- Repeats: 3");
        expect(md).toContain("| baseline | 1/3 (33%) |");
        expect(md).toContain("| loop | 3/3 (100%) |");
        expect(md).toContain("## By Track");
        expect(md).toContain("`stacked-toasts`");
      }),
    ),
  );
});
