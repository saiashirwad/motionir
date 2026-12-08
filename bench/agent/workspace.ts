import { Context, Effect, FileSystem, Layer, Path, Scope } from "effect";
import { WorkspaceError, type BenchmarkTask, type Condition } from "./types.ts";

export interface PreparedWorkspace {
  readonly dir: string;
  readonly sceneFile: string;
  readonly prompt: string;
}

const repoRoot = new URL("../..", import.meta.url).pathname;

const tsconfigJson = `${JSON.stringify(
  {
    compilerOptions: {
      target: "ESNext",
      module: "ESNext",
      moduleResolution: "bundler",
      allowImportingTsExtensions: true,
      verbatimModuleSyntax: true,
      strict: true,
      noEmit: true,
    },
    include: ["*.ts"],
  },
  null,
  2,
)}\n`;

const packageJsonOf = (condition: Condition, cliBin: string): string =>
  `${JSON.stringify(
    {
      name: "motionir-bench-workspace",
      private: true,
      type: "module",
      ...(condition === "loop"
        ? { scripts: { motionir: `bun ${cliBin}` } }
        : {}),
    },
    null,
    2,
  )}\n`;

export const buildPrompt = (
  task: BenchmarkTask,
  condition: Condition,
): string =>
  condition === "baseline"
    ? [
        "You are authoring a 2D motion scene with the `motionir` library in this workspace.",
        "Read `docs/llms.md` for the exact API reference and semantics.",
        "Write the finished scene to `scene.ts` exporting one `scene(...)`.",
        "Do not look outside this workspace directory.",
        "",
        "Task brief:",
        task.brief,
      ].join("\n")
    : [
        "You are authoring a 2D motion scene with the `motionir` library in this workspace.",
        "First read `skills/motionir/SKILL.md` (and `docs/llms.md` as needed), then follow the full feedback loop:",
        "1. Write `scene.ts` exporting one `scene(...)` and an exported array of `check(...)` invariants covering every constraint in the brief.",
        "2. Run `bun run motionir prove scene.ts --json`.",
        "3. On any failing check, run `bun run motionir frame scene.ts --check <index> --json` and inspect the PNG; also run `bun run motionir sheet scene.ts --json` and inspect the contact sheet PNG.",
        "4. Fix any issues and repeat until `prove --json` reports `ok: true` and `proved: true` and the visuals look right.",
        "Do not look outside this workspace directory.",
        "",
        "Task brief:",
        task.brief,
      ].join("\n");

export class WorkspaceManager extends Context.Service<
  WorkspaceManager,
  {
    prepare(
      task: BenchmarkTask,
      condition: Condition,
      options?: { readonly keep?: boolean },
    ): Effect.Effect<PreparedWorkspace, WorkspaceError, Scope.Scope>;
  }
>()("@motionir/bench/WorkspaceManager") {
  static readonly layer = Layer.effect(
    WorkspaceManager,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = path.resolve(repoRoot);
      const cliBin = path.join(root, "packages", "cli", "src", "bin.ts");
      const llmsSource = path.join(root, "docs", "llms.md");
      const skillSource = path.join(root, "skills", "motionir", "SKILL.md");

      const prepare = Effect.fn("WorkspaceManager.prepare")(function* (
        task: BenchmarkTask,
        condition: Condition,
        options?: { readonly keep?: boolean },
      ) {
        const keep = options?.keep ?? false;
        const mapErr = (target: string) =>
          Effect.mapError(
            (cause: { readonly message: string }) =>
              new WorkspaceError({ path: target, message: cause.message }),
          );

        const dir = yield* Effect.acquireRelease(
          fs
            .makeTempDirectory({
              prefix: `motionir-bench-${task.id}-${condition}-`,
            })
            .pipe(mapErr("temp-dir")),
          (created) =>
            keep
              ? Effect.void
              : Effect.ignore(fs.remove(created, { recursive: true })),
        );

        const nodeModules = path.join(dir, "node_modules");
        const scopedDir = path.join(nodeModules, "@motionir");
        const docsDir = path.join(dir, "docs");
        yield* fs
          .makeDirectory(scopedDir, { recursive: true })
          .pipe(mapErr(scopedDir));
        yield* fs
          .makeDirectory(docsDir, { recursive: true })
          .pipe(mapErr(docsDir));

        yield* fs
          .symlink(
            path.join(root, "packages", "motionir"),
            path.join(nodeModules, "motionir"),
          )
          .pipe(mapErr(path.join(nodeModules, "motionir")));
        yield* fs
          .symlink(
            path.join(root, "packages", "svg"),
            path.join(scopedDir, "svg"),
          )
          .pipe(mapErr(path.join(scopedDir, "svg")));
        yield* fs
          .symlink(
            path.join(root, "packages", "lottie"),
            path.join(scopedDir, "lottie"),
          )
          .pipe(mapErr(path.join(scopedDir, "lottie")));

        yield* fs
          .copyFile(llmsSource, path.join(docsDir, "llms.md"))
          .pipe(mapErr(llmsSource));
        yield* fs
          .writeFileString(
            path.join(dir, "package.json"),
            packageJsonOf(condition, cliBin),
          )
          .pipe(mapErr(path.join(dir, "package.json")));
        yield* fs
          .writeFileString(path.join(dir, "tsconfig.json"), tsconfigJson)
          .pipe(mapErr(path.join(dir, "tsconfig.json")));

        if (condition === "loop") {
          const skillDir = path.join(dir, "skills", "motionir");
          const binDir = path.join(nodeModules, ".bin");
          const binPath = path.join(binDir, "motionir");
          yield* fs
            .makeDirectory(skillDir, { recursive: true })
            .pipe(mapErr(skillDir));
          yield* fs
            .makeDirectory(binDir, { recursive: true })
            .pipe(mapErr(binDir));
          yield* fs
            .copyFile(skillSource, path.join(skillDir, "SKILL.md"))
            .pipe(mapErr(skillSource));
          yield* fs
            .writeFileString(binPath, `#!/bin/sh\nexec bun "${cliBin}" "$@"\n`)
            .pipe(mapErr(binPath));
          yield* fs.chmod(binPath, 0o755).pipe(mapErr(binPath));
        }

        return {
          dir,
          sceneFile: path.join(dir, "scene.ts"),
          prompt: buildPrompt(task, condition),
        };
      });

      return WorkspaceManager.of({ prepare });
    }),
  );
}
