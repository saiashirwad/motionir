import {
  Clock,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
  Stream,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { AgentError, type TokenUsage } from "./types.ts";

export const defaultAgentCommand =
  "agy -p --model gemini-4-neon-medium --dangerously-skip-permissions";

export interface AgentInvocation {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly timedOut: boolean;
  readonly numTurns?: number;
  readonly usage?: TokenUsage;
}

const SnakeUsageSchema = Schema.Struct({
  input_tokens: Schema.Int,
  output_tokens: Schema.Int,
  thinking_tokens: Schema.optionalKey(Schema.Int),
  cache_read_tokens: Schema.optionalKey(Schema.Int),
  total_tokens: Schema.optionalKey(Schema.Int),
});

const CamelUsageSchema = Schema.Struct({
  inputTokens: Schema.Int,
  outputTokens: Schema.Int,
  thinkingTokens: Schema.optionalKey(Schema.Int),
  cacheReadTokens: Schema.optionalKey(Schema.Int),
  totalTokens: Schema.optionalKey(Schema.Int),
});

const SnakeTelemetrySchema = Schema.fromJsonString(
  Schema.Struct({
    num_turns: Schema.optionalKey(Schema.Int),
    usage: Schema.optionalKey(SnakeUsageSchema),
  }),
);

const CamelTelemetrySchema = Schema.fromJsonString(
  Schema.Struct({
    numTurns: Schema.optionalKey(Schema.Int),
    usage: Schema.optionalKey(CamelUsageSchema),
  }),
);

export function splitCommand(command: string): ReadonlyArray<string> {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  let escaping = false;

  for (const ch of command) {
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote !== undefined) {
      if (ch === quote) quote = undefined;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

const promptFlags = new Set(["-p", "--print", "--prompt"]);

export function buildArgv(
  command: string,
  prompt: string,
): { readonly bin: string; readonly args: ReadonlyArray<string> } {
  const tokens = splitCommand(command);
  const [bin, ...rest] = tokens;
  if (bin === undefined) {
    return { bin: "", args: [] };
  }

  let args: string[];
  if (rest.some((token) => token.includes("{prompt}"))) {
    args = rest.map((token) => token.replaceAll("{prompt}", prompt));
  } else {
    const flagIndex = rest.findIndex(
      (token, index) =>
        promptFlags.has(token) &&
        (index === rest.length - 1 || rest[index + 1]!.startsWith("-")),
    );
    if (flagIndex >= 0) {
      args = [
        ...rest.slice(0, flagIndex + 1),
        prompt,
        ...rest.slice(flagIndex + 1),
      ];
    } else {
      args = [...rest, prompt];
    }
  }

  const isAgy = bin === "agy" || bin.endsWith("/agy");
  const hasOutputFormat = args.some(
    (token) =>
      token === "--output-format" || token.startsWith("--output-format="),
  );
  if (isAgy && !hasOutputFormat) {
    args = [...args, "--output-format", "json"];
  }

  return { bin, args };
}

export function parseAgentTelemetry(stdout: string): {
  readonly numTurns?: number;
  readonly usage?: TokenUsage;
} {
  const lines = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("{") && line.endsWith("}"))
    .toReversed();

  for (const line of lines) {
    const snake = Schema.decodeUnknownOption(SnakeTelemetrySchema)(line);
    if (Option.isSome(snake)) {
      const { num_turns, usage } = snake.value;
      if (usage !== undefined || num_turns !== undefined) {
        return {
          ...(num_turns === undefined ? {} : { numTurns: num_turns }),
          ...(usage === undefined
            ? {}
            : {
                usage: {
                  inputTokens: usage.input_tokens,
                  outputTokens: usage.output_tokens,
                  ...(usage.thinking_tokens === undefined
                    ? {}
                    : { thinkingTokens: usage.thinking_tokens }),
                  ...(usage.cache_read_tokens === undefined
                    ? {}
                    : { cacheReadTokens: usage.cache_read_tokens }),
                  totalTokens:
                    usage.total_tokens ??
                    usage.input_tokens + usage.output_tokens,
                },
              }),
        };
      }
    }
    const camel = Schema.decodeUnknownOption(CamelTelemetrySchema)(line);
    if (Option.isSome(camel)) {
      const { numTurns, usage } = camel.value;
      if (usage !== undefined || numTurns !== undefined) {
        return {
          ...(numTurns === undefined ? {} : { numTurns }),
          ...(usage === undefined
            ? {}
            : {
                usage: {
                  inputTokens: usage.inputTokens,
                  outputTokens: usage.outputTokens,
                  ...(usage.thinkingTokens === undefined
                    ? {}
                    : { thinkingTokens: usage.thinkingTokens }),
                  ...(usage.cacheReadTokens === undefined
                    ? {}
                    : { cacheReadTokens: usage.cacheReadTokens }),
                  totalTokens:
                    usage.totalTokens ?? usage.inputTokens + usage.outputTokens,
                },
              }),
        };
      }
    }
  }
  return {};
}

export class AgentRunner extends Context.Service<
  AgentRunner,
  {
    run(options: {
      readonly command: string;
      readonly prompt: string;
      readonly cwd: string;
      readonly timeout: Duration.Input;
      readonly env?: Readonly<Record<string, string | undefined>>;
    }): Effect.Effect<AgentInvocation, AgentError>;
  }
>()("@motionir/bench/AgentRunner") {
  static readonly layer = Layer.effect(
    AgentRunner,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

      const run = Effect.fn("AgentRunner.run")(function* (options: {
        readonly command: string;
        readonly prompt: string;
        readonly cwd: string;
        readonly timeout: Duration.Input;
        readonly env?: Readonly<Record<string, string | undefined>>;
      }) {
        const { bin, args } = buildArgv(options.command, options.prompt);
        if (bin === "") {
          return yield* new AgentError({
            command: options.command,
            message: "agent command is empty",
          });
        }
        const started = yield* Clock.currentTimeMillis;
        const execution = Effect.scoped(
          Effect.gen(function* () {
            const handle = yield* spawner.spawn(
              ChildProcess.make(bin, args, {
                cwd: options.cwd,
                ...(options.env === undefined
                  ? {}
                  : { env: options.env, extendEnv: true }),
              }),
            );
            const [stdout, stderr, exitCode] = yield* Effect.all(
              [
                Stream.mkString(Stream.decodeText(handle.stdout)),
                Stream.mkString(Stream.decodeText(handle.stderr)),
                handle.exitCode,
              ],
              { concurrency: "unbounded" },
            );

            return { stdout, stderr, exitCode: Number(exitCode) };
          }),
        ).pipe(
          Effect.mapError(
            (cause) =>
              new AgentError({
                command: options.command,
                message: cause.message,
              }),
          ),
          Effect.timeoutOption(options.timeout),
        );

        const finished = yield* execution;
        const ended = yield* Clock.currentTimeMillis;
        const durationMs = ended - started;

        if (Option.isNone(finished)) {
          return {
            exitCode: 124,
            stdout: "",
            stderr: `timed out after ${Duration.toMillis(options.timeout)} ms`,
            durationMs,
            timedOut: true,
          };
        }

        const { stdout, stderr, exitCode } = finished.value;
        const telemetry = parseAgentTelemetry(stdout);
        return {
          exitCode,
          stdout,
          stderr,
          durationMs,
          timedOut: false,
          ...telemetry,
        };
      });

      return AgentRunner.of({ run });
    }),
  );
}
