import { Runtime, Schema } from "effect";
import { CliError } from "effect/cli";
import { LocationSchema } from "@motionir/effect/schema";

export class SceneLoadError extends Schema.TaggedError<SceneLoadError>()(
  "SceneLoadError",
  {
    file: Schema.String,
    message: Schema.String,
    location: Schema.optional(LocationSchema),
  },
) {
  override readonly [Runtime.errorExitCode] = 2;
  override get [CliError.userMessage]() {
    const { file, line, column } = this.location ?? { file: this.file };
    return line === undefined
      ? `${file}: ${this.message}`
      : `${file}:${line}:${column}: ${this.message}`;
  }
}

export class InputError extends Schema.TaggedError<InputError>()("InputError", {
  message: Schema.String,
}) {
  override readonly [Runtime.errorExitCode] = 2;
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class RenderError extends Schema.TaggedError<RenderError>()(
  "RenderError",
  { message: Schema.String },
) {
  override readonly [Runtime.errorExitCode] = 2;
  override get [CliError.userMessage]() {
    return `could not render: ${this.message}`;
  }
}

export class FileError extends Schema.TaggedError<FileError>()("FileError", {
  path: Schema.String,
  message: Schema.String,
}) {
  override readonly [Runtime.errorExitCode] = 2;
  override get [CliError.userMessage]() {
    return `${this.path}: ${this.message}`;
  }
}

export class EmitError extends Schema.TaggedError<EmitError>()("EmitError", {
  target: Schema.String,
  message: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class ChecksFailed extends Schema.TaggedError<ChecksFailed>()(
  "ChecksFailed",
  { failed: Schema.Int, unknown: Schema.Int },
) {
  override readonly [Runtime.errorReported] = false;
}

export const Failure = Schema.Union([
  SceneLoadError,
  InputError,
  RenderError,
  FileError,
  EmitError,
]);
