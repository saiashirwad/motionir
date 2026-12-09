import { expect, test } from "bun:test";
import { BunServices } from "@effect/platform-bun";
import { Prover, SceneLoader } from "@motionir/effect";
import {
  Duration,
  Effect,
  FileSystem,
  Layer,
  Path,
  Schema,
  Stream,
} from "effect";
import { scene } from "motionir";
import type { Outcome } from "motionir/prove";
import {
  buildArgv,
  defaultAgentCommand,
  parseAgentTelemetry,
  splitCommand,
} from "./agent.ts";
import { findBlockedArg } from "./baseline-cli.ts";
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

test("benchmark defines 1 authoring task and 1 bug-fixing task with unique IDs and well-formed hidden graders", () => {
  expect(authorTasks.length).toBe(1);
  expect(fixTasks.length).toBe(1);
  expect(tasks.length).toBe(2);
  const ids = new Set(tasks.map((task) => task.id));
  expect(ids.size).toBe(tasks.length);
  for (const task of tasks) {
    expect(task.brief.length).toBeGreaterThan(80);
    const plan = task.grade(emptyScene);
    expect(plan.shapeChecks.length).toBeGreaterThanOrEqual(3);
    expect(plan.proveChecks.length).toBeGreaterThanOrEqual(3);
  }
});

test("every bug-fixing starter scene loads, passes all shape checks, and fails hidden oracle checks", async () => {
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
          expect(graded.shapeFailed).toBe(0);
          expect(graded.oracleViolations).toBeGreaterThanOrEqual(2);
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
    "--dangerously-skip-permissions",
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

test("findBlockedArg blocks prove, diff, and frame --check while allowing frame, sheet, and emit", () => {
  expect(findBlockedArg(["prove", "scene.ts"])).toBe("prove");
  expect(findBlockedArg(["diff", "main"])).toBe("diff");
  expect(findBlockedArg(["frame", "scene.ts", "--check", "1"])).toBe("--check");
  expect(findBlockedArg(["frame", "scene.ts", "--check=2"])).toBe("--check");
  expect(
    findBlockedArg(["frame", "scene.ts", "--at", "0.5", "--json"]),
  ).toBeUndefined();
  expect(findBlockedArg(["sheet", "scene.ts", "--json"])).toBeUndefined();
  expect(findBlockedArg(["emit", "scene.ts", "-t", "svg"])).toBeUndefined();
});

test("workspaces give baseline query, frame/sheet, and equal docs while withholding only proving", async () => {
  const task = taskById("arch-pipeline")!;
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
          for (const required of [
            "## `motionir`",
            "## `motionir/expr`",
            "## `motionir/query`",
            "## `motionir/fonts`",
            "motionir frame",
            "motionir sheet",
            "Text opacity & legibility",
            "Evaluation domain",
          ]) {
            expect(docs).toContain(required);
          }
          for (const forbidden of [
            "## `motionir/prove`",
            "motionir prove",
            "motionir diff",
            "[--check <n>]",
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
            yield* fs.exists(
              path.join(base.dir, "node_modules", ".bin", "motionir"),
            ),
          ).toBe(true);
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
          expect(pkg.scripts?.motionir).toContain("baseline-cli.ts");

          const baseEnv = { ...process.env, PATH: base.env.PATH ?? "" };
          const okImport = Bun.spawnSync(
            [
              "bun",
              "-e",
              `await import("motionir"); await import("motionir/fonts"); await import("motionir/query"); await import("motionir/expr"); await import("motionir/ir");`,
            ],
            { cwd: base.dir, env: baseEnv },
          );
          expect(okImport.exitCode).toBe(0);

          for (const blocked of [
            "motionir/prove",
            "@motionir/cli",
            "@motionir/effect",
          ]) {
            const attempt = Bun.spawnSync(
              ["bun", "-e", `await import(${JSON.stringify(blocked)})`],
              { cwd: base.dir, env: baseEnv },
            );
            expect(attempt.exitCode).not.toBe(0);
          }

          const cliFound = Bun.spawnSync(["sh", "-c", "command -v motionir"], {
            cwd: base.dir,
            env: baseEnv,
          });
          expect(cliFound.exitCode).toBe(0);

          const proveBlocked = Bun.spawnSync(
            ["motionir", "prove", "scene.ts"],
            {
              cwd: base.dir,
              env: baseEnv,
            },
          );
          expect(proveBlocked.exitCode).toBe(1);

          const diffBlocked = Bun.spawnSync(["motionir", "diff", "HEAD"], {
            cwd: base.dir,
            env: baseEnv,
          });
          expect(diffBlocked.exitCode).toBe(1);

          const checkFlagBlocked = Bun.spawnSync(
            ["motionir", "frame", "scene.ts", "--check", "1"],
            { cwd: base.dir, env: baseEnv },
          );
          expect(checkFlagBlocked.exitCode).toBe(1);

          yield* fs.writeFileString(base.sceneFile, validArchPipeline);
          const emitOk = Bun.spawnSync(
            ["motionir", "emit", "scene.ts", "-t", "svg", "--json"],
            { cwd: base.dir, env: baseEnv },
          );
          expect(emitOk.exitCode).toBe(0);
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

const validArchPipeline = `
import { cubic, keyframes, scene } from "motionir";
import { inter, notoSansJP } from "motionir/fonts";

const ease = cubic(0.2, 0.7, 0.2, 1);

export const pipeline = scene(
  { size: [560, 280], duration: 4, fonts: [...inter, ...notoSansJP] },
  (s) => {
    const theme = s.choice("theme", ["dark", "light"]);
    const locale = s.choice("locale", ["en", "ja"]);
    const pulse = s.loop("pulse", { period: 2 });

    const backdropFill = theme.match({ dark: "#0f172a", light: "#f1f5f9" });
    const cardFill = theme.match({ dark: "#1e293b", light: "#ffffff" });
    const ink = theme.match({ dark: "#f8fafc", light: "#0f172a" });

    s.rect("backdrop", { size: [560, 280], offset: [280, 140], fill: backdropFill });
    s.text("title", {
      content: locale.match({ en: "Request Pipeline", ja: "リクエスト経路" }),
      offset: [280, 48],
      fontSize: 20,
      weight: 700,
      fill: ink,
    });

    s.group("gateway", { offset: [104, 136] }, (g) => {
      g.rect("gatewayBox", { size: [124, 52], radius: 12, fill: cardFill });
      g.text("gatewayLabel", {
        content: locale.match({ en: "Gateway", ja: "ゲートウェイ" }),
        fontSize: 14,
        weight: 600,
        fill: ink,
      });
    });

    s.group("worker", { offset: [280, 136] }, (g) => {
      g.rect("workerBox", { size: [124, 52], radius: 12, fill: cardFill });
      g.text("workerLabel", {
        content: locale.match({ en: "Worker", ja: "ワーカー" }),
        fontSize: 14,
        weight: 600,
        fill: ink,
      });
    });

    s.group("storage", { offset: [456, 136] }, (g) => {
      g.rect("storageBox", { size: [124, 52], radius: 12, fill: cardFill });
      g.text("storageLabel", {
        content: locale.match({ en: "Storage", ja: "ストレージ" }),
        fontSize: 14,
        weight: 600,
        fill: ink,
      });
    });

    s.ellipse("packet", {
      size: [14, 14],
      offset: keyframes(pulse, [0, [104, 212], ease], [2, [456, 212]]),
      fill: theme.match({ dark: "#38bdf8", light: "#0284c7" }),
    });

    return { theme, locale, pulse };
  },
);
`;

const validEasedArchPipeline = validArchPipeline.replace(
  "const ease = cubic(0.2, 0.7, 0.2, 1);",
  "const ease = cubic(0.34, 1.56, 0.64, 1);",
);

const collidingArchPipeline = validArchPipeline.replace(
  "[0, [104, 212], ease], [2, [456, 212]]",
  "[0, [104, 212]], [1, [280, 136]], [2, [580, 136]]",
);

test("grader passes valid scenes (even with prover unknowns), catches oracle violations, and handles missing scenes", async () => {
  const task = taskById("arch-pipeline")!;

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
        expect(missing.oracleViolations).toBe(0);
        expect(missing.checksTotal).toBeGreaterThan(8);

        yield* fs.writeFileString(ws.sceneFile, validArchPipeline);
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
        expect(first.oracleViolations).toBe(0);
        expect(first.proverUnknown).toBe(0);
        expect(first.checksPassed).toBe(first.checksTotal);
        expect(first.checks).toEqual(second.checks);

        yield* fs.writeFileString(ws.sceneFile, validEasedArchPipeline);
        const springy = yield* grader.grade(
          task,
          ws.sceneFile,
          Duration.millis(500),
        );
        expect(springy.sceneLoaded).toBe(true);
        expect(springy.shapeFailed).toBe(0);
        expect(springy.oracleViolations).toBe(0);
        expect(springy.passed).toBe(true);

        yield* fs.writeFileString(ws.sceneFile, collidingArchPipeline);
        const buggy = yield* grader.grade(
          task,
          ws.sceneFile,
          Duration.seconds(5),
        );
        expect(buggy.sceneLoaded).toBe(true);
        expect(buggy.passed).toBe(false);
        expect(buggy.oracleViolations).toBeGreaterThanOrEqual(1);
        expect(
          buggy.checks.some(
            (item) =>
              item.kind === "behavior" &&
              item.status === "fail" &&
              item.label.includes("never overlap"),
          ),
        ).toBe(true);
      }),
    ),
  );
}, 15_000);

test("grader passes oracle-clean scenes even when the prover reports unknown", async () => {
  const task = taskById("arch-pipeline")!;
  const unknownProverLayer = Layer.provideMerge(
    Layer.mergeAll(
      WorkspaceManager.layer,
      Grader.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            SceneLoader.layer,
            Layer.succeed(
              Prover,
              Prover.of({
                outcomes: (_scene, checks) =>
                  Stream.fromIterable(
                    checks.map((chk) => {
                      const outcome: Outcome = {
                        label: chk.label,
                        kind: "predicate",
                        severity: chk.severity,
                        layers: [],
                        check: chk,
                        status: "unknown",
                        message: "simulated prover unknown",
                        reason: {
                          limit: "overlap",
                          obligation: chk.label,
                          regions: 8,
                          undecided: 8,
                          replayed: 32,
                          causes: [],
                        },
                      };
                      return { outcome, ms: 1 };
                    }),
                  ),
              }),
            ),
          ),
        ),
      ),
    ),
    BunServices.layer,
  );

  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const workspaces = yield* WorkspaceManager;
        const grader = yield* Grader;
        const fs = yield* FileSystem.FileSystem;

        const ws = yield* workspaces.prepare(task, "baseline");
        yield* fs.writeFileString(ws.sceneFile, validArchPipeline);
        const graded = yield* grader.grade(
          task,
          ws.sceneFile,
          Duration.seconds(5),
        );
        expect(graded.sceneLoaded).toBe(true);
        expect(graded.shapeFailed).toBe(0);
        expect(graded.oracleViolations).toBe(0);
        expect(graded.proverUnknown).toBe(graded.proverTotal);
        expect(graded.proverUnknown).toBeGreaterThan(0);
        expect(graded.passed).toBe(true);
      }),
    ).pipe(Effect.provide(unknownProverLayer)),
  );
});

test("runBenchmark reports oracle pass rate, real bug count, prover unknowns, time, tokens, and spread across repeats", async () => {
  expect(spreadOf([10, 20, 30])).toEqual({
    mean: 20,
    min: 10,
    max: 30,
    std: Math.sqrt(200 / 3),
  });

  const task = taskById("arch-pipeline")!;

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
            `const code = isLoop ? ${JSON.stringify(validArchPipeline)} : n === 1 ? ${JSON.stringify(validEasedArchPipeline)} : ${JSON.stringify(collidingArchPipeline)};`,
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
          budgetSeconds: 0.5,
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
        expect(baseSummary.oracleViolationsTotal).toBe(4);
        expect(loopSummary.runsPassed).toBe(3);
        expect(loopSummary.runsTotal).toBe(3);
        expect(loopSummary.oracleViolationsTotal).toBe(0);
        expect(baseSummary.tokens?.max).toBeGreaterThan(
          baseSummary.tokens?.min ?? 0,
        );

        const baseTaskStat = report.taskStats.find(
          (s) => s.taskId === "arch-pipeline" && s.condition === "baseline",
        )!;
        expect(baseTaskStat.runsPassed).toBe(1);
        expect(baseTaskStat.runsTotal).toBe(3);
        expect(baseTaskStat.oracleViolationsTotal).toBe(4);
        expect(baseTaskStat.oracleViolations.min).toBe(0);
        expect(baseTaskStat.oracleViolations.max).toBe(2);
        expect(baseTaskStat.checksPassed.min).toBe(18);
        expect(baseTaskStat.checksPassed.max).toBe(20);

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
        expect(md).toContain(
          "| Condition | Oracle Pass Rate | Real Bugs (Oracle) | Prover Verdicts (P/F/U) | Prover Unknowns | Duration | Tokens |",
        );
        expect(md).toContain("| baseline | 1/3 (33%) |");
        expect(md).toContain("| loop | 3/3 (100%) |");
        expect(md).toContain("## By Track");
        expect(md).toContain("`arch-pipeline`");

        const reportWithUnknown = {
          ...report,
          results: report.results.map((entry, idx) =>
            idx === 0
              ? {
                  ...entry,
                  passed: true,
                  proverUnknown: 1,
                  checks: entry.checks.map((chk, ci) =>
                    ci === entry.checks.length - 1
                      ? {
                          ...chk,
                          proverStatus: "unknown" as const,
                          proverMessage: "simulated unknown",
                        }
                      : chk,
                  ),
                }
              : entry,
          ),
        };
        expect(renderMarkdownSummary(reportWithUnknown)).toContain(
          "## Prover Unknowns on Oracle-Passing Runs",
        );
      }),
    ),
  );
}, 15_000);
