import { Effect, Schema } from "effect";
import {
  BenchmarkReportSchema,
  type BenchmarkReport,
  type Condition,
  type ConditionSummary,
  type SpreadStats,
  type TaskConditionStats,
  type TaskRunResult,
  type Track,
  type TrackSummary,
} from "./types.ts";

export function spreadOf(values: ReadonlyArray<number>): SpreadStats {
  if (values.length === 0) return { mean: 0, min: 0, max: 0, std: 0 };
  const sum = values.reduce((acc, value) => acc + value, 0);
  const mean = sum / values.length;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const variance =
    values.reduce((acc, value) => acc + (value - mean) ** 2, 0) / values.length;
  return { mean, min, max, std: Math.sqrt(variance) };
}

export function summarizeByCondition(
  conditions: ReadonlyArray<Condition>,
  results: ReadonlyArray<TaskRunResult>,
): ReadonlyArray<ConditionSummary> {
  return conditions.map((condition) => {
    const group = results.filter((entry) => entry.condition === condition);
    const taskIds = new Set(group.map((entry) => entry.taskId));
    const runsPassed = group.filter((entry) => entry.passed).length;
    const checksPassed = group.reduce(
      (sum, entry) => sum + entry.checksPassed,
      0,
    );
    const checksTotal = group.reduce(
      (sum, entry) => sum + entry.checksTotal,
      0,
    );
    const durations = group.map((entry) => entry.durationMs);
    const tokens = group
      .map((entry) => entry.usage?.totalTokens)
      .filter((value): value is number => value !== undefined);
    const outputTokens = group
      .map((entry) => entry.usage?.outputTokens)
      .filter((value): value is number => value !== undefined);
    return {
      condition,
      tasksTotal: taskIds.size,
      runsTotal: group.length,
      runsPassed,
      passRate: group.length === 0 ? 0 : runsPassed / group.length,
      checksPassed,
      checksTotal,
      checkPassRate: checksTotal === 0 ? 0 : checksPassed / checksTotal,
      totalDurationMs: durations.reduce((sum, value) => sum + value, 0),
      durationMs: spreadOf(durations),
      ...(tokens.length > 0
        ? {
            totalTokens: tokens.reduce((sum, value) => sum + value, 0),
            tokens: spreadOf(tokens),
          }
        : {}),
      ...(outputTokens.length > 0
        ? { outputTokens: spreadOf(outputTokens) }
        : {}),
    };
  });
}

export function summarizeByTrack(
  conditions: ReadonlyArray<Condition>,
  results: ReadonlyArray<TaskRunResult>,
): ReadonlyArray<TrackSummary> {
  const tracks = [...new Set(results.map((entry) => entry.track))];
  const out: TrackSummary[] = [];
  for (const track of tracks) {
    for (const condition of conditions) {
      const group = results.filter(
        (entry) => entry.track === track && entry.condition === condition,
      );
      if (group.length === 0) continue;
      const runsPassed = group.filter((entry) => entry.passed).length;
      const checksPassed = group.reduce(
        (sum, entry) => sum + entry.checksPassed,
        0,
      );
      const checksTotal = group.reduce(
        (sum, entry) => sum + entry.checksTotal,
        0,
      );
      const tokens = group
        .map((entry) => entry.usage?.totalTokens)
        .filter((value): value is number => value !== undefined);
      out.push({
        track,
        condition,
        runsTotal: group.length,
        runsPassed,
        passRate: runsPassed / group.length,
        checksPassed,
        checksTotal,
        durationMs: spreadOf(group.map((entry) => entry.durationMs)),
        ...(tokens.length > 0 ? { tokens: spreadOf(tokens) } : {}),
      });
    }
  }
  return out;
}

export function summarizeByTask(
  conditions: ReadonlyArray<Condition>,
  results: ReadonlyArray<TaskRunResult>,
): ReadonlyArray<TaskConditionStats> {
  const seen: Array<readonly [string, Track]> = [];
  for (const entry of results) {
    if (!seen.some(([id]) => id === entry.taskId)) {
      seen.push([entry.taskId, entry.track]);
    }
  }
  const out: TaskConditionStats[] = [];
  for (const [taskId, track] of seen) {
    for (const condition of conditions) {
      const group = results.filter(
        (entry) => entry.taskId === taskId && entry.condition === condition,
      );
      if (group.length === 0) continue;
      const runsPassed = group.filter((entry) => entry.passed).length;
      const tokens = group
        .map((entry) => entry.usage?.totalTokens)
        .filter((value): value is number => value !== undefined);
      out.push({
        taskId,
        track,
        condition,
        runsTotal: group.length,
        runsPassed,
        passRate: runsPassed / group.length,
        checksTotalPerRun: group[0]!.checksTotal,
        checksPassed: spreadOf(group.map((entry) => entry.checksPassed)),
        durationMs: spreadOf(group.map((entry) => entry.durationMs)),
        ...(tokens.length > 0 ? { tokens: spreadOf(tokens) } : {}),
      });
    }
  }
  return out;
}

const pct = (rate: number): string => `${Math.round(rate * 100)}%`;

const sec = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

const tok = (value: number): string =>
  Math.round(value).toLocaleString("en-US");

const formatDurationSpread = (stats: SpreadStats, multi: boolean): string =>
  multi
    ? `${sec(stats.mean)} ± ${sec(stats.std)} (${sec(stats.min)}–${sec(stats.max)})`
    : sec(stats.mean);

const formatTokenSpread = (
  stats: SpreadStats | undefined,
  multi: boolean,
): string => {
  if (stats === undefined) return "—";
  return multi
    ? `${tok(stats.mean)} ± ${tok(stats.std)} (${tok(stats.min)}–${tok(stats.max)})`
    : tok(stats.mean);
};

const formatTaskCell = (
  stats: TaskConditionStats | undefined,
  multi: boolean,
): string => {
  if (stats === undefined) return "—";
  const rate = multi
    ? `${stats.runsPassed}/${stats.runsTotal} (${pct(stats.passRate)})`
    : stats.runsPassed === stats.runsTotal
      ? "PASS"
      : "FAIL";
  const checks = multi
    ? `${stats.checksPassed.mean.toFixed(1)}/${stats.checksTotalPerRun} (${stats.checksPassed.min}–${stats.checksPassed.max})`
    : `${stats.checksPassed.mean}/${stats.checksTotalPerRun}`;
  const time = multi
    ? `${sec(stats.durationMs.mean)} (${sec(stats.durationMs.min)}–${sec(stats.durationMs.max)})`
    : sec(stats.durationMs.mean);
  const tokens =
    stats.tokens === undefined ? "—" : `${tok(stats.tokens.mean)} tok`;
  return `${rate} · ${checks} · ${time} · ${tokens}`;
};

export function renderMarkdownSummary(report: BenchmarkReport): string {
  const multi = report.repeats > 1;
  const taskRows: Array<readonly [string, Track]> = [];
  for (const entry of report.taskStats) {
    if (!taskRows.some(([id]) => id === entry.taskId)) {
      taskRows.push([entry.taskId, entry.track]);
    }
  }
  const lookup = (taskId: string, condition: Condition) =>
    report.taskStats.find(
      (entry) => entry.taskId === taskId && entry.condition === condition,
    );

  const lines: string[] = [
    "# motionir Agent Loop Benchmark",
    "",
    `- Generated: \`${report.generatedAt}\``,
    `- Agent: \`${report.agentCommand}\``,
    `- Repeats: ${report.repeats}`,
    `- Check budget: ${report.budgetSeconds}s`,
    "",
    "## Summary",
    "",
    "| Condition | Pass Rate | Checks Passed | Duration | Tokens | Output Tokens (mean) |",
    "| --- | --- | --- | --- | --- | --- |",
    ...report.summaries.map(
      (summary) =>
        `| ${summary.condition} | ${summary.runsPassed}/${summary.runsTotal} (${pct(summary.passRate)}) | ${summary.checksPassed}/${summary.checksTotal} (${pct(summary.checkPassRate)}) | ${formatDurationSpread(summary.durationMs, multi)} | ${formatTokenSpread(summary.tokens, multi)} | ${summary.outputTokens === undefined ? "—" : tok(summary.outputTokens.mean)} |`,
    ),
  ];

  if (report.trackSummaries.length > 0) {
    lines.push(
      "",
      "## By Track",
      "",
      "| Track | Condition | Pass Rate | Checks Passed | Duration | Tokens |",
      "| --- | --- | --- | --- | --- | --- |",
      ...report.trackSummaries.map(
        (summary) =>
          `| ${summary.track} | ${summary.condition} | ${summary.runsPassed}/${summary.runsTotal} (${pct(summary.passRate)}) | ${summary.checksPassed}/${summary.checksTotal} | ${formatDurationSpread(summary.durationMs, multi)} | ${formatTokenSpread(summary.tokens, multi)} |`,
      ),
    );
  }

  lines.push(
    "",
    "## Per-Task Results",
    "",
    `| Task | Track | ${report.conditions.join(" | ")} |`,
    `| --- | --- | ${report.conditions.map(() => "---").join(" | ")} |`,
    ...taskRows.map(([taskId, track]) => {
      const cells = report.conditions.map((condition) =>
        formatTaskCell(lookup(taskId, condition), multi),
      );
      return `| \`${taskId}\` | ${track} | ${cells.join(" | ")} |`;
    }),
  );

  const failures = report.results.filter((entry) => !entry.passed);
  if (failures.length > 0) {
    lines.push("", "## Failing Checks", "");
    for (const entry of failures) {
      const bad = entry.checks.filter((check) => check.status !== "pass");
      const repeatTag = multi ? ` r${entry.repeat}/${report.repeats}` : "";
      lines.push(`### \`${entry.taskId}\` (${entry.condition}${repeatTag})`);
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
