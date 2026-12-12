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

function aggregateGroup(group: ReadonlyArray<TaskRunResult>) {
  const runsPassed = group.filter((entry) => entry.passed).length;
  const checksPassed = group.reduce(
    (sum, entry) => sum + entry.checksPassed,
    0,
  );
  const checksTotal = group.reduce((sum, entry) => sum + entry.checksTotal, 0);
  const violations = group.map((entry) => entry.oracleViolations);
  const oracleViolationsTotal = violations.reduce(
    (sum, value) => sum + value,
    0,
  );
  const proverPassed = group.reduce(
    (sum, entry) => sum + entry.proverPassed,
    0,
  );
  const proverFailed = group.reduce(
    (sum, entry) => sum + entry.proverFailed,
    0,
  );
  const unknowns = group.map((entry) => entry.proverUnknown);
  const proverUnknownTotal = unknowns.reduce((sum, value) => sum + value, 0);
  const proverTotal = group.reduce((sum, entry) => sum + entry.proverTotal, 0);
  const durations = group.map((entry) => entry.durationMs);
  const tokens = group
    .map((entry) => entry.usage?.totalTokens)
    .filter((value): value is number => value !== undefined);
  const outputTokens = group
    .map((entry) => entry.usage?.outputTokens)
    .filter((value): value is number => value !== undefined);
  return {
    runsPassed,
    checksPassed,
    checksTotal,
    oracleViolationsTotal,
    oracleViolations: spreadOf(violations),
    proverPassed,
    proverFailed,
    proverUnknownTotal,
    proverUnknown: spreadOf(unknowns),
    proverTotal,
    durations,
    tokens,
    outputTokens,
  };
}

export function summarizeByCondition(
  conditions: ReadonlyArray<Condition>,
  results: ReadonlyArray<TaskRunResult>,
): ReadonlyArray<ConditionSummary> {
  return conditions.map((condition) => {
    const group = results.filter((entry) => entry.condition === condition);
    const taskIds = new Set(group.map((entry) => entry.taskId));
    const agg = aggregateGroup(group);
    return {
      condition,
      tasksTotal: taskIds.size,
      runsTotal: group.length,
      runsPassed: agg.runsPassed,
      passRate: group.length === 0 ? 0 : agg.runsPassed / group.length,
      checksPassed: agg.checksPassed,
      checksTotal: agg.checksTotal,
      checkPassRate:
        agg.checksTotal === 0 ? 0 : agg.checksPassed / agg.checksTotal,
      oracleViolationsTotal: agg.oracleViolationsTotal,
      oracleViolations: agg.oracleViolations,
      proverPassed: agg.proverPassed,
      proverFailed: agg.proverFailed,
      proverUnknownTotal: agg.proverUnknownTotal,
      proverUnknown: agg.proverUnknown,
      proverTotal: agg.proverTotal,
      totalDurationMs: agg.durations.reduce((sum, value) => sum + value, 0),
      durationMs: spreadOf(agg.durations),
      ...(agg.tokens.length > 0
        ? {
            totalTokens: agg.tokens.reduce((sum, value) => sum + value, 0),
            tokens: spreadOf(agg.tokens),
          }
        : {}),
      ...(agg.outputTokens.length > 0
        ? { outputTokens: spreadOf(agg.outputTokens) }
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
      const agg = aggregateGroup(group);
      out.push({
        track,
        condition,
        runsTotal: group.length,
        runsPassed: agg.runsPassed,
        passRate: agg.runsPassed / group.length,
        checksPassed: agg.checksPassed,
        checksTotal: agg.checksTotal,
        oracleViolationsTotal: agg.oracleViolationsTotal,
        oracleViolations: agg.oracleViolations,
        proverPassed: agg.proverPassed,
        proverFailed: agg.proverFailed,
        proverUnknownTotal: agg.proverUnknownTotal,
        proverUnknown: agg.proverUnknown,
        proverTotal: agg.proverTotal,
        durationMs: spreadOf(agg.durations),
        ...(agg.tokens.length > 0 ? { tokens: spreadOf(agg.tokens) } : {}),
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
      const agg = aggregateGroup(group);
      out.push({
        taskId,
        track,
        condition,
        runsTotal: group.length,
        runsPassed: agg.runsPassed,
        passRate: agg.runsPassed / group.length,
        checksTotalPerRun: group[0]!.checksTotal,
        checksPassed: spreadOf(group.map((entry) => entry.checksPassed)),
        oracleViolationsTotal: agg.oracleViolationsTotal,
        oracleViolations: agg.oracleViolations,
        proverPassed: agg.proverPassed,
        proverFailed: agg.proverFailed,
        proverUnknownTotal: agg.proverUnknownTotal,
        proverUnknown: agg.proverUnknown,
        proverTotal: agg.proverTotal,
        durationMs: spreadOf(agg.durations),
        ...(agg.tokens.length > 0 ? { tokens: spreadOf(agg.tokens) } : {}),
      });
    }
  }
  return out;
}

const pct = (rate: number): string => `${Math.round(rate * 100)}%`;

const sec = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

const tok = (value: number): string =>
  Math.round(value).toLocaleString("en-US");

const formatCountSpread = (
  total: number,
  stats: SpreadStats,
  multi: boolean,
): string =>
  multi
    ? `${total} (${stats.mean.toFixed(1)} ± ${stats.std.toFixed(1)}, ${stats.min}–${stats.max})`
    : `${total}`;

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
  let rate: string;
  if (multi)
    rate = `${stats.runsPassed}/${stats.runsTotal} (${pct(stats.passRate)})`;
  else if (stats.runsPassed === stats.runsTotal) rate = "PASS";
  else rate = "FAIL";
  const bugs = multi
    ? `${stats.oracleViolationsTotal} bugs (${stats.oracleViolations.min}–${stats.oracleViolations.max})`
    : `${stats.oracleViolationsTotal} bugs`;
  const unk = multi
    ? `${stats.proverUnknownTotal} unk (${stats.proverUnknown.min}–${stats.proverUnknown.max})`
    : `${stats.proverUnknownTotal} unk`;
  const time = multi
    ? `${sec(stats.durationMs.mean)} (${sec(stats.durationMs.min)}–${sec(stats.durationMs.max)})`
    : sec(stats.durationMs.mean);
  const tokens =
    stats.tokens === undefined ? "—" : `${tok(stats.tokens.mean)} tok`;
  return `${rate} · ${bugs} · ${unk} · ${time} · ${tokens}`;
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
    "| Condition | Oracle Pass Rate | Real Bugs (Oracle) | Prover Verdicts (P/F/U) | Prover Unknowns | Duration | Tokens |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...report.summaries.map(
      (summary) =>
        `| ${summary.condition} | ${summary.runsPassed}/${summary.runsTotal} (${pct(summary.passRate)}) | ${formatCountSpread(summary.oracleViolationsTotal, summary.oracleViolations, multi)} | ${summary.proverPassed}/${summary.proverFailed}/${summary.proverUnknownTotal} | ${formatCountSpread(summary.proverUnknownTotal, summary.proverUnknown, multi)} | ${formatDurationSpread(summary.durationMs, multi)} | ${formatTokenSpread(summary.tokens, multi)} |`,
    ),
  ];

  if (report.trackSummaries.length > 0) {
    lines.push(
      "",
      "## By Track",
      "",
      "| Track | Condition | Oracle Pass Rate | Real Bugs (Oracle) | Prover (P/F/U) | Duration | Tokens |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      ...report.trackSummaries.map(
        (summary) =>
          `| ${summary.track} | ${summary.condition} | ${summary.runsPassed}/${summary.runsTotal} (${pct(summary.passRate)}) | ${formatCountSpread(summary.oracleViolationsTotal, summary.oracleViolations, multi)} | ${summary.proverPassed}/${summary.proverFailed}/${summary.proverUnknownTotal} | ${formatDurationSpread(summary.durationMs, multi)} | ${formatTokenSpread(summary.tokens, multi)} |`,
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
    lines.push("", "## Failing Checks (Oracle & Shape)", "");
    for (const entry of failures) {
      const bad = entry.checks.filter((check) => check.status !== "pass");
      const repeatTag = multi ? ` r${entry.repeat}/${report.repeats}` : "";
      lines.push(`### \`${entry.taskId}\` (${entry.condition}${repeatTag})`);
      if (entry.loadError !== undefined) {
        lines.push(`- Load error: ${entry.loadError}`);
      } else {
        for (const check of bad) {
          const proverTag =
            check.proverStatus === undefined
              ? ""
              : ` [prover: ${check.proverStatus}]`;
          lines.push(
            `- [${check.status}] (${check.kind})${proverTag} ${check.label}${check.message === undefined ? "" : `: ${check.message}`}`,
          );
        }
      }
      lines.push("");
    }
  }

  const passingWithUnknowns = report.results.filter(
    (entry) => entry.passed && entry.proverUnknown > 0,
  );
  if (passingWithUnknowns.length > 0) {
    lines.push("", "## Prover Unknowns on Oracle-Passing Runs", "");
    for (const entry of passingWithUnknowns) {
      const unknowns = entry.checks.filter(
        (check) => check.proverStatus === "unknown",
      );
      const repeatTag = multi ? ` r${entry.repeat}/${report.repeats}` : "";
      lines.push(`### \`${entry.taskId}\` (${entry.condition}${repeatTag})`);
      for (const check of unknowns) {
        lines.push(
          `- [prover: unknown] ${check.label}${check.proverMessage === undefined ? "" : `: ${check.proverMessage}`}`,
        );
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
