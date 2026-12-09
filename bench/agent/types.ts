import { Runtime, Schema } from "effect";
import { CliError } from "effect/cli";
import type { Scene } from "motionir";
import type { Check } from "motionir/prove";

export const ConditionSchema = Schema.Literals(["baseline", "loop"]);
export type Condition = typeof ConditionSchema.Type;

export const TrackSchema = Schema.Literals(["author", "fix"]);
export type Track = typeof TrackSchema.Type;

export const OracleStatusSchema = Schema.Literals(["pass", "fail"]);
export type OracleStatus = typeof OracleStatusSchema.Type;

export const ProverStatusSchema = Schema.Literals(["pass", "fail", "unknown"]);
export type ProverStatus = typeof ProverStatusSchema.Type;

export const CheckOutcomeSchema = Schema.Struct({
  label: Schema.String,
  kind: Schema.Literals(["shape", "behavior"]),
  status: OracleStatusSchema,
  message: Schema.optionalKey(Schema.String),
  proverStatus: Schema.optionalKey(ProverStatusSchema),
  proverMessage: Schema.optionalKey(Schema.String),
  checkedTraces: Schema.optionalKey(Schema.Int),
});
export type CheckOutcome = typeof CheckOutcomeSchema.Type;

export const TokenUsageSchema = Schema.Struct({
  inputTokens: Schema.Int,
  outputTokens: Schema.Int,
  thinkingTokens: Schema.optionalKey(Schema.Int),
  cacheReadTokens: Schema.optionalKey(Schema.Int),
  totalTokens: Schema.Int,
});
export type TokenUsage = typeof TokenUsageSchema.Type;

export const SpreadStatsSchema = Schema.Struct({
  mean: Schema.Finite,
  min: Schema.Finite,
  max: Schema.Finite,
  std: Schema.Finite,
});
export type SpreadStats = typeof SpreadStatsSchema.Type;

export const TaskRunResultSchema = Schema.Struct({
  taskId: Schema.String,
  taskTitle: Schema.String,
  track: TrackSchema,
  condition: ConditionSchema,
  repeat: Schema.Int,
  passed: Schema.Boolean,
  sceneLoaded: Schema.Boolean,
  loadError: Schema.optionalKey(Schema.String),
  shapePassed: Schema.Int,
  shapeFailed: Schema.Int,
  shapeTotal: Schema.Int,
  oraclePassed: Schema.Int,
  oracleViolations: Schema.Int,
  oracleTotal: Schema.Int,
  proverPassed: Schema.Int,
  proverFailed: Schema.Int,
  proverUnknown: Schema.Int,
  proverTotal: Schema.Int,
  checksPassed: Schema.Int,
  checksFailed: Schema.Int,
  checksTotal: Schema.Int,
  durationMs: Schema.Finite,
  gradeMs: Schema.Finite,
  agentExitCode: Schema.Int,
  numTurns: Schema.optionalKey(Schema.Int),
  usage: Schema.optionalKey(TokenUsageSchema),
  checks: Schema.Array(CheckOutcomeSchema),
});
export type TaskRunResult = typeof TaskRunResultSchema.Type;

export const ConditionSummarySchema = Schema.Struct({
  condition: ConditionSchema,
  tasksTotal: Schema.Int,
  runsTotal: Schema.Int,
  runsPassed: Schema.Int,
  passRate: Schema.Finite,
  checksPassed: Schema.Int,
  checksTotal: Schema.Int,
  checkPassRate: Schema.Finite,
  oracleViolationsTotal: Schema.Int,
  oracleViolations: SpreadStatsSchema,
  proverPassed: Schema.Int,
  proverFailed: Schema.Int,
  proverUnknownTotal: Schema.Int,
  proverUnknown: SpreadStatsSchema,
  proverTotal: Schema.Int,
  totalDurationMs: Schema.Finite,
  durationMs: SpreadStatsSchema,
  totalTokens: Schema.optionalKey(Schema.Int),
  tokens: Schema.optionalKey(SpreadStatsSchema),
  outputTokens: Schema.optionalKey(SpreadStatsSchema),
});
export type ConditionSummary = typeof ConditionSummarySchema.Type;

export const TrackSummarySchema = Schema.Struct({
  track: TrackSchema,
  condition: ConditionSchema,
  runsTotal: Schema.Int,
  runsPassed: Schema.Int,
  passRate: Schema.Finite,
  checksPassed: Schema.Int,
  checksTotal: Schema.Int,
  oracleViolationsTotal: Schema.Int,
  oracleViolations: SpreadStatsSchema,
  proverPassed: Schema.Int,
  proverFailed: Schema.Int,
  proverUnknownTotal: Schema.Int,
  proverUnknown: SpreadStatsSchema,
  proverTotal: Schema.Int,
  durationMs: SpreadStatsSchema,
  tokens: Schema.optionalKey(SpreadStatsSchema),
});
export type TrackSummary = typeof TrackSummarySchema.Type;

export const TaskConditionStatsSchema = Schema.Struct({
  taskId: Schema.String,
  track: TrackSchema,
  condition: ConditionSchema,
  runsTotal: Schema.Int,
  runsPassed: Schema.Int,
  passRate: Schema.Finite,
  checksTotalPerRun: Schema.Int,
  checksPassed: SpreadStatsSchema,
  oracleViolationsTotal: Schema.Int,
  oracleViolations: SpreadStatsSchema,
  proverPassed: Schema.Int,
  proverFailed: Schema.Int,
  proverUnknownTotal: Schema.Int,
  proverUnknown: SpreadStatsSchema,
  proverTotal: Schema.Int,
  durationMs: SpreadStatsSchema,
  tokens: Schema.optionalKey(SpreadStatsSchema),
});
export type TaskConditionStats = typeof TaskConditionStatsSchema.Type;

export const BenchmarkReportSchema = Schema.Struct({
  generatedAt: Schema.String,
  agentCommand: Schema.String,
  budgetSeconds: Schema.Finite,
  repeats: Schema.Int,
  conditions: Schema.Array(ConditionSchema),
  summaries: Schema.Array(ConditionSummarySchema),
  trackSummaries: Schema.Array(TrackSummarySchema),
  taskStats: Schema.Array(TaskConditionStatsSchema),
  results: Schema.Array(TaskRunResultSchema),
});
export type BenchmarkReport = typeof BenchmarkReportSchema.Type;

export class WorkspaceError extends Schema.TaggedError<WorkspaceError>()(
  "WorkspaceError",
  { path: Schema.String, message: Schema.String },
) {
  override readonly [Runtime.errorExitCode] = 2;
  override get [CliError.userMessage]() {
    return `${this.path}: ${this.message}`;
  }
}

export class AgentError extends Schema.TaggedError<AgentError>()("AgentError", {
  command: Schema.String,
  message: Schema.String,
}) {
  override readonly [Runtime.errorExitCode] = 2;
  override get [CliError.userMessage]() {
    return `agent (${this.command}): ${this.message}`;
  }
}

export class BenchmarkError extends Schema.TaggedError<BenchmarkError>()(
  "BenchmarkError",
  { message: Schema.String },
) {
  override readonly [Runtime.errorExitCode] = 1;
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export interface ShapeCheck {
  readonly label: string;
  readonly pass: boolean;
  readonly message?: string;
}

export type PlannedProveCheck =
  | { readonly kind: "check"; readonly check: Check }
  | {
      readonly kind: "missing";
      readonly label: string;
      readonly message: string;
    };

export interface HiddenPlan {
  readonly shapeChecks: ReadonlyArray<ShapeCheck>;
  readonly proveChecks: ReadonlyArray<PlannedProveCheck>;
}

export interface BenchmarkTask {
  readonly id: string;
  readonly title: string;
  readonly track: Track;
  readonly category: string;
  readonly brief: string;
  readonly initialScene?: string;
  readonly grade: (scene: Scene) => HiddenPlan;
}
