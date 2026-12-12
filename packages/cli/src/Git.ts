import { Context, Effect, Layer, Option, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { GitError } from "./errors.ts";

export interface ChangedFile {
  readonly basePath: string | undefined;
  readonly headPath: string | undefined;
}

interface GitRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const parseNameStatusZ = (raw: string): ReadonlyArray<ChangedFile> => {
  const tokens = raw.split("\0");
  if (tokens.at(-1) === "") tokens.pop();
  const out: ChangedFile[] = [];
  let i = 0;
  while (i < tokens.length) {
    const status = tokens[i++]!;
    if (status.length === 0) continue;
    const code = status[0];
    if (code === "R" || code === "C") {
      const oldPath = tokens[i++];
      const newPath = tokens[i++];
      if (oldPath !== undefined && newPath !== undefined) {
        out.push({
          basePath: code === "R" ? oldPath : undefined,
          headPath: newPath,
        });
      }
    } else if (code === "A") {
      const file = tokens[i++];
      if (file !== undefined) out.push({ basePath: undefined, headPath: file });
    } else if (code === "D") {
      const file = tokens[i++];
      if (file !== undefined) out.push({ basePath: file, headPath: undefined });
    } else {
      const file = tokens[i++];
      if (file !== undefined) out.push({ basePath: file, headPath: file });
    }
  }
  return out;
};

const makeGit = (cwd?: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    const runBin = Effect.fn("Git.runBin")(
      function* (bin: string, args: ReadonlyArray<string>) {
        const handle = yield* spawner.spawn(
          ChildProcess.make(bin, args, cwd === undefined ? {} : { cwd }),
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

    const run = (args: ReadonlyArray<string>) => runBin("git", args);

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
      head: Option.Option<string>,
    ) {
      const args = Option.match(head, {
        onSome: (ref) => ["diff", "-M", "--name-status", "-z", base, ref],
        onNone: () => ["diff", "-M", "--name-status", "-z", base],
      });
      const { stdout, stderr, exitCode } = yield* run(args);
      if (exitCode !== 0) {
        const label = Option.getOrElse(head, () => "working-tree");
        return yield* new GitError({
          message: stderr.trim() || `failed to diff ${base}..${label}`,
        });
      }
      const entries = [...parseNameStatusZ(stdout)];
      if (Option.isNone(head)) {
        const untracked = yield* run([
          "ls-files",
          "--others",
          "--exclude-standard",
          "-z",
        ]);
        if (untracked.exitCode !== 0) {
          return yield* new GitError({
            message:
              untracked.stderr.trim() || "failed to list untracked files",
          });
        }
        const seen = new Set(
          entries
            .map((entry) => entry.headPath)
            .filter((p): p is string => p !== undefined),
        );
        for (const file of untracked.stdout.split("\0")) {
          if (file.length > 0 && !seen.has(file)) {
            entries.push({ basePath: undefined, headPath: file });
          }
        }
      }
      return entries;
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

    const extractTree = Effect.fn("Git.extractTree")(function* (
      ref: string,
      dest: string,
    ) {
      const tarPath = `${dest}.tar`;
      const archived = yield* run([
        "archive",
        "--format=tar",
        `--output=${tarPath}`,
        ref,
      ]);
      if (archived.exitCode !== 0) {
        return yield* new GitError({
          message: archived.stderr.trim() || `failed to archive ${ref}`,
        });
      }
      const extracted = yield* runBin("tar", ["-xf", tarPath, "-C", dest]);
      if (extracted.exitCode !== 0) {
        return yield* new GitError({
          message: extracted.stderr.trim() || `failed to extract ${ref}`,
        });
      }
    });

    return Git.of({ repoRoot, isRef, changedFiles, show, extractTree });
  });

export class Git extends Context.Service<
  Git,
  {
    readonly repoRoot: () => Effect.Effect<string, GitError>;
    readonly isRef: (ref: string) => Effect.Effect<boolean, GitError>;
    readonly changedFiles: (
      base: string,
      head: Option.Option<string>,
    ) => Effect.Effect<ReadonlyArray<ChangedFile>, GitError>;
    readonly show: (
      ref: string,
      file: string,
    ) => Effect.Effect<Option.Option<string>, GitError>;
    readonly extractTree: (
      ref: string,
      dest: string,
    ) => Effect.Effect<void, GitError>;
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
