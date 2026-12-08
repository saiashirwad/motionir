import { Context, Effect, Layer, Option, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { GitError } from "./errors.ts";

interface GitRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const makeGit = (cwd?: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    const run = Effect.fn("Git.run")(
      function* (args: ReadonlyArray<string>) {
        const handle = yield* spawner.spawn(
          ChildProcess.make("git", args, cwd === undefined ? {} : { cwd }),
        );
        const [stdout, stderr, exitCode] = yield* Effect.all(
          [
            handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
            handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
            handle.exitCode,
          ],
          { concurrency: "unbounded" },
        );
        return { stdout, stderr, exitCode: Number(exitCode) } satisfies GitRun;
      },
      Effect.scoped,
      Effect.mapError((cause) => new GitError({ message: cause.message })),
    );

    const isRef = Effect.fn("Git.isRef")(function* (ref: string) {
      const { exitCode } = yield* run([
        "rev-parse",
        "--verify",
        "--quiet",
        `${ref}^{commit}`,
      ]);
      return exitCode === 0;
    });

    const repoRoot = Effect.fn("Git.repoRoot")(function* () {
      const { stdout, stderr, exitCode } = yield* run([
        "rev-parse",
        "--show-toplevel",
      ]);
      if (exitCode !== 0) {
        return yield* new GitError({
          message: stderr.trim() || "not a git repository",
        });
      }
      return stdout.trim();
    });

    const changedFiles = Effect.fn("Git.changedFiles")(function* (
      base: string,
      head: string,
    ) {
      const { stdout, stderr, exitCode } = yield* run([
        "diff",
        "--name-only",
        base,
        head,
      ]);
      if (exitCode !== 0) {
        return yield* new GitError({
          message: stderr.trim() || `failed to diff ${base}..${head}`,
        });
      }
      return stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    });

    const show = Effect.fn("Git.show")(function* (ref: string, file: string) {
      const posix = file.replaceAll("\\", "/");
      const { stdout, stderr, exitCode } = yield* run([
        "show",
        `${ref}:${posix}`,
      ]);
      if (exitCode === 0) return Option.some(stdout);
      if (yield* isRef(ref)) return Option.none<string>();
      return yield* new GitError({
        message: stderr.trim() || `unknown revision ${ref}`,
      });
    });

    return Git.of({ repoRoot, isRef, changedFiles, show });
  });

export class Git extends Context.Service<
  Git,
  {
    readonly repoRoot: () => Effect.Effect<string, GitError>;
    readonly isRef: (ref: string) => Effect.Effect<boolean, GitError>;
    readonly changedFiles: (
      base: string,
      head: string,
    ) => Effect.Effect<ReadonlyArray<string>, GitError>;
    readonly show: (
      ref: string,
      file: string,
    ) => Effect.Effect<Option.Option<string>, GitError>;
  }
>()("@motionir/cli/Git") {
  static readonly layer: Layer.Layer<
    Git,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  > = Layer.effect(Git, makeGit());

  static readonly layerAt = (
    cwd: string,
  ): Layer.Layer<Git, never, ChildProcessSpawner.ChildProcessSpawner> =>
    Layer.effect(Git, makeGit(cwd));
}
