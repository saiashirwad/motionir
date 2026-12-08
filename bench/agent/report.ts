import { Effect, Schema } from "effect";
import {
  BenchmarkReportSchema,
  type BenchmarkReport,
  type Condition,
  type ConditionSummary,
  type TaskRunResult,
} from "./types.ts";

export function summarizeByCondition(
  conditions: ReadonlyArray<Condition>,
  results: ReadonlyArray<TaskRunResult>,
): ReadonlyArray<ConditionSummary> {
  return conditions.map((condition) => {
    const group = results.filter((entry) => entry.condition === condition);
    const tokens = group
      .map((entry) => entry.usage?.totalTokens)
      .filter((value): value is number => value !== undefined);
    return {
      condition,
      tasksTotal: group.length,
      tasksPassed: group.filter((entry) => entry.passed).length,
      checksPassed: group.reduce((sum, entry) => sum + entry.checksPassed, 0),
      checksTotal: group.reduce((sum, entry) => sum + entry.checksTotal, 0),
      totalDurationMs: group.reduce((sum, entry) => sum + entry.durationMs, 0),
      ...(tokens.length > 0
        ? { totalTokens: tokens.reduce((sum, value) => sum + value, 0) }
        : {}),
    };
  });
}

const formatSeconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

const formatTokens = (tokens: number | undefined): string =>
  tokens === undefined ? "—" : tokens.toLocaleString("en-US");

const formatCell = (entry: TaskRunResult | undefined): string => {
  if (entry === undefined) return "—";
  const status = entry.passed ? "PASS" : entry.sceneLoaded ? "FAIL" : "ERR";
  return `${status} (${entry.checksPassed}/${entry.checksTotal}, ${formatSeconds(entry.durationMs)}, ${formatTokens(entry.usage?.totalTokens)} tok)`;
};

export function renderMarkdownSummary(report: BenchmarkReport): string {
  const taskIds = [...new Set(report.results.map((entry) => entry.taskId))];
  const lookup = (taskId: string, condition: Condition) =>
    report.results.find(
      (entry) => entry.taskId === taskId && entry.condition === condition,
    );

  const lines: string[] = [
    "# motionir Agent Loop Benchmark",
    "",
    `- Generated: \`${report.generatedAt}\``,
    `- Agent: \`${report.agentCommand}\``,
    `- Check budget: ${report.budgetSeconds}s`,
    "",
    "## Summary",
    "",
    "| Condition | Tasks Passed | Checks Passed | Total Time | Total Tokens |",
    "| --- | --- | --- | --- | --- |",
    ...report.summaries.map(
      (summary) =>
        `| ${summary.condition} | ${summary.tasksPassed}/${summary.tasksTotal} | ${summary.checksPassed}/${summary.checksTotal} | ${formatSeconds(summary.totalDurationMs)} | ${formatTokens(summary.totalTokens)} |`,
    ),
    "",
    "## Per-Task Results",
    "",
    `| Task | ${report.conditions.join(" | ")} |`,
    `| --- | ${report.conditions.map(() => "---").join(" | ")} |`,
    ...taskIds.map((taskId) => {
      const cells = report.conditions.map((condition) =>
        formatCell(lookup(taskId, condition)),
      );
      return `| \`${taskId}\` | ${cells.join(" | ")} |`;
    }),
  ];

  const failures = report.results.filter((entry) => !entry.passed);
  if (failures.length > 0) {
    lines.push("", "## Failing Checks", "");
    for (const entry of failures) {
      const bad = entry.checks.filter((check) => check.status !== "pass");
      lines.push(`### \`${entry.taskId}\` (${entry.condition})`);
      if (entry.loadError !== undefined) {
        lines.push(`- Load error: ${entry.loadError}`);
      } else {
        for (const check of bad) {
          lines.push(
            `- [${check.status}] (${check.kind}) ${check.label}${check.message === undefined ? "" : `: ${check.message}`}`,
          );
        }
      }
      lines.push("");
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export const encodeReportJson = (report: BenchmarkReport) =>
  Effect.orDie(
    Schema.encodeEffect(
      Schema.fromJsonString(BenchmarkReportSchema, { space: 2 }),
    )(report),
  );
