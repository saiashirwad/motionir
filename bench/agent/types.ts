import { Runtime, Schema } from "effect";
import { CliError } from "effect/cli";
import type { Scene } from "motionir";
import type { Check } from "motionir/prove";

export const ConditionSchema = Schema.Literals(["baseline", "loop"]);
export type Condition = typeof ConditionSchema.Type;

export const TrackSchema = Schema.Literals(["author", "fix"]);
export type Track = typeof TrackSchema.Type;

export const CheckStatusSchema = Schema.Literals(["pass", "fail", "unknown"]);
export type CheckStatus = typeof CheckStatusSchema.Type;

export const CheckOutcomeSchema = Schema.Struct({
  label: Schema.String,
  kind: Schema.Literals(["shape", "prove"]),
  status: CheckStatusSchema,
  message: Schema.optionalKey(Schema.String),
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

export const TaskRunResultSchema = Schema.Struct({
  taskId: Schema.String,
  taskTitle: Schema.String,
  track: TrackSchema,
  condition: ConditionSchema,
  passed: Schema.Boolean,
  sceneLoaded: Schema.Boolean,
  loadError: Schema.optionalKey(Schema.String),
  checksPassed: Schema.Int,
  checksFailed: Schema.Int,
  checksUnknown: Schema.Int,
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
  tasksPassed: Schema.Int,
  checksPassed: Schema.Int,
  checksTotal: Schema.Int,
  totalDurationMs: Schema.Finite,
  totalTokens: Schema.optionalKey(Schema.Int),
});
export type ConditionSummary = typeof ConditionSummarySchema.Type;

export const BenchmarkReportSchema = Schema.Struct({
  generatedAt: Schema.String,
  agentCommand: Schema.String,
  budgetSeconds: Schema.Finite,
  conditions: Schema.Array(ConditionSchema),
  summaries: Schema.Array(ConditionSummarySchema),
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
