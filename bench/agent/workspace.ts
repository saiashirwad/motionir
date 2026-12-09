import {
  Config,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Scope,
} from "effect";
import { WorkspaceError, type BenchmarkTask, type Condition } from "./types.ts";

export interface PreparedWorkspace {
  readonly dir: string;
  readonly sceneFile: string;
  readonly prompt: string;
  readonly env: Readonly<Record<string, string | undefined>>;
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

const packageJsonOf = (cliBin: string): string =>
  `${JSON.stringify(
    {
      name: "motionir-bench-workspace",
      private: true,
      type: "module",
      scripts: { motionir: `bun ${cliBin}` },
    },
    null,
    2,
  )}\n`;

const baselineSkippedSections = new Set(["`motionir/prove`"]);

export function baselineDocsFrom(llmsMarkdown: string): string {
  const out: string[] = [];
  let section = "";

  for (const rawLine of llmsMarkdown.split("\n")) {
    if (rawLine.startsWith("## ")) {
      section = rawLine.slice(3).trim();
      if (baselineSkippedSections.has(section)) continue;
      out.push(rawLine);
      continue;
    }
    if (baselineSkippedSections.has(section)) continue;

    if (section === "" && rawLine.startsWith("> ")) {
      out.push(
        rawLine.replace("prove properties over all time and inputs, ", ""),
      );
      continue;
    }

    if (section === "`@motionir/effect`" && rawLine.startsWith("- `Prover`:")) {
      continue;
    }

    if (section === "`@motionir/cli`") {
      if (
        rawLine.startsWith("- `motionir prove ") ||
        rawLine.startsWith("- `motionir diff ")
      ) {
        continue;
      }
      const cleaned = rawLine
        .replace(
          "`prove`, `frame`, `sheet`, `emit`, `diff`",
          "`frame`, `sheet`, `emit`",
        )
        .replace(", `Prover.layer`", "")
        .replace(" [--check <n>]", "")
        .replace(" [--budget <sec>]", "");
      out.push(cleaned);
      continue;
    }

    if (section === "Semantics & Gotchas" && rawLine.startsWith("- **Prover")) {
      continue;
    }

    out.push(rawLine);
  }
  return `${out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()}\n`;
}

const delimiterOf = (sep: string): string => (sep === "\\" ? ";" : ":");

export const sanitizePathForBaseline = Effect.fn("sanitizePathForBaseline")(
  function* (rawPath: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const delimiter = delimiterOf(path.sep);
    const entries = rawPath.split(delimiter).filter((p) => p.length > 0);
    const kept: string[] = [];
    for (const entry of entries) {
      const hasCli = yield* Effect.orElseSucceed(
        fs.exists(path.join(entry, "motionir")),
        () => false,
      );
      if (!hasCli) kept.push(entry);
    }
    return kept.join(delimiter);
  },
);

export const buildPrompt = (
  task: BenchmarkTask,
  condition: Condition,
): string => {
  if (task.track === "fix") {
    return condition === "baseline"
      ? [
          "An existing 2D motion scene is already in `scene.ts`. It may look fine in static states, but it has subtle animation, layout, range, or legibility bugs.",
          "Read `docs/llms.md` and `scene.ts`, then follow this workflow:",
          "1. Inspect `scene.ts` and test it across timestamps, parameter combinations, and transitions using `motionir/query` (`at`, `intervals`, `track`) and predicates from `motionir/expr`.",
          "2. Render frames with `bun run motionir frame scene.ts --at <sec> --param <k=v> --event <k=v@sec> --json` and a contact sheet with `bun run motionir sheet scene.ts --json`, and inspect the PNGs.",
          "3. Fix every bug in `scene.ts` while keeping the existing parameters and layers, and repeat until every requirement holds across all states/transitions and the visuals look right.",
          "Do not look outside this workspace directory.",
          "",
          "Task brief:",
          task.brief,
        ].join("\n")
      : [
          "An existing 2D motion scene is already in `scene.ts`. It may look fine in static states, but it has subtle animation, layout, range, or legibility bugs.",
          "First read `skills/motionir/SKILL.md`, `docs/llms.md`, and `scene.ts`, then follow the full feedback loop:",
          "1. Add an exported array of `check(...)` invariants to `scene.ts` covering every constraint in the brief.",
          "2. Run `bun run motionir prove scene.ts --json` (or `motionir prove scene.ts --json`) to find every counterexample.",
          "3. Render failing counterexamples with `bun run motionir frame scene.ts --check <index> --json` and inspect the PNG; also run `bun run motionir sheet scene.ts --json` and inspect the contact sheet PNG.",
          "4. Fix every bug in `scene.ts` and repeat until `prove --json` reports `ok: true` and `proved: true` and the visuals look right.",
          "Do not look outside this workspace directory.",
          "",
          "Task brief:",
          task.brief,
        ].join("\n");
  }
  return condition === "baseline"
    ? [
        "You are authoring a 2D motion scene with the `motionir` library in this workspace.",
        "Read `docs/llms.md` for the exact API reference and semantics, then follow this workflow:",
        "1. Write the scene to `scene.ts` exporting one `scene(...)`.",
        "2. Test `scene.ts` across timestamps, parameter combinations, and transitions using `motionir/query` (`at`, `intervals`, `track`) and predicates from `motionir/expr`.",
        "3. Render frames with `bun run motionir frame scene.ts --at <sec> --param <k=v> --event <k=v@sec> --json` and a contact sheet with `bun run motionir sheet scene.ts --json`, and inspect the PNGs.",
        "4. Fix any issues and repeat until every requirement holds across all states/transitions and the visuals look right.",
        "Do not look outside this workspace directory.",
        "",
        "Task brief:",
        task.brief,
      ].join("\n")
    : [
        "You are authoring a 2D motion scene with the `motionir` library in this workspace.",
        "First read `skills/motionir/SKILL.md` (and `docs/llms.md` as needed), then follow the full feedback loop:",
        "1. Write `scene.ts` exporting one `scene(...)` and an exported array of `check(...)` invariants covering every constraint in the brief.",
        "2. Run `bun run motionir prove scene.ts --json` (or `motionir prove scene.ts --json`).",
        "3. On any failing check, run `bun run motionir frame scene.ts --check <index> --json` and inspect the PNG; also run `bun run motionir sheet scene.ts --json` and inspect the contact sheet PNG.",
        "4. Fix any issues and repeat until `prove --json` reports `ok: true` and `proved: true` and the visuals look right.",
        "Do not look outside this workspace directory.",
        "",
        "Task brief:",
        task.brief,
      ].join("\n");
};

const baselineMotionirPackageJson = `${JSON.stringify(
  {
    name: "motionir",
    version: "0.1.0",
    private: true,
    type: "module",
    exports: {
      ".": "./index.ts",
      "./ir": "./ir.ts",
      "./expr": "./expr.ts",
      "./query": "./query.ts",
      "./fonts": "./fonts.ts",
      "./fonts/*.ttf": "./fonts/*.ttf",
      "./canvas": "./canvas.ts",
      "./target": "./target.ts",
    },
  },
  null,
  2,
)}\n`;

const baselineReexports: ReadonlyArray<readonly [string, string]> = [
  ["index.ts", "index.ts"],
  ["ir.ts", "data.ts"],
  ["expr.ts", "expr.ts"],
  ["query.ts", "query.ts"],
  ["fonts.ts", "fonts.ts"],
  ["canvas.ts", "canvas.ts"],
  ["target.ts", "target.ts"],
];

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
      const motionirPkg = path.join(root, "packages", "motionir");
      const loopCliBin = path.join(root, "packages", "cli", "src", "bin.ts");
      const baselineCliBin = path.join(
        root,
        "bench",
        "agent",
        "baseline-cli.ts",
      );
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
        const binDir = path.join(nodeModules, ".bin");
        const binPath = path.join(binDir, "motionir");
        yield* fs
          .makeDirectory(scopedDir, { recursive: true })
          .pipe(mapErr(scopedDir));
        yield* fs
          .makeDirectory(docsDir, { recursive: true })
          .pipe(mapErr(docsDir));
        yield* fs
          .makeDirectory(binDir, { recursive: true })
          .pipe(mapErr(binDir));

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

        const rawLlms = yield* fs
          .readFileString(llmsSource)
          .pipe(mapErr(llmsSource));
        yield* fs
          .writeFileString(
            path.join(docsDir, "llms.md"),
            condition === "baseline" ? baselineDocsFrom(rawLlms) : rawLlms,
          )
          .pipe(mapErr(path.join(docsDir, "llms.md")));

        const cliBin = condition === "baseline" ? baselineCliBin : loopCliBin;
        yield* fs
          .writeFileString(
            path.join(dir, "package.json"),
            packageJsonOf(cliBin),
          )
          .pipe(mapErr(path.join(dir, "package.json")));
        yield* fs
          .writeFileString(path.join(dir, "tsconfig.json"), tsconfigJson)
          .pipe(mapErr(path.join(dir, "tsconfig.json")));
        yield* fs
          .writeFileString(binPath, `#!/bin/sh\nexec bun "${cliBin}" "$@"\n`)
          .pipe(mapErr(binPath));
        yield* fs.chmod(binPath, 0o755).pipe(mapErr(binPath));

        const hostPath = Option.getOrElse(
          yield* Effect.orElseSucceed(
            Config.option(Config.String("PATH")),
            () => Option.none<string>(),
          ),
          () => "",
        );
        const delimiter = delimiterOf(path.sep);

        let envPath = hostPath;
        if (condition === "baseline") {
          const proxyDir = path.join(nodeModules, "motionir");
          yield* fs
            .makeDirectory(proxyDir, { recursive: true })
            .pipe(mapErr(proxyDir));
          yield* fs
            .writeFileString(
              path.join(proxyDir, "package.json"),
              baselineMotionirPackageJson,
            )
            .pipe(mapErr(path.join(proxyDir, "package.json")));
          for (const [proxyFile, srcFile] of baselineReexports) {
            yield* fs
              .writeFileString(
                path.join(proxyDir, proxyFile),
                `export * from ${JSON.stringify(path.join(motionirPkg, "src", srcFile))};\n`,
              )
              .pipe(mapErr(path.join(proxyDir, proxyFile)));
          }
          yield* fs
            .symlink(
              path.join(motionirPkg, "fonts"),
              path.join(proxyDir, "fonts"),
            )
            .pipe(mapErr(path.join(proxyDir, "fonts")));
          const sanitized = yield* sanitizePathForBaseline(hostPath).pipe(
            Effect.provideService(FileSystem.FileSystem, fs),
            Effect.provideService(Path.Path, path),
          );
          envPath =
            sanitized.length > 0 ? `${binDir}${delimiter}${sanitized}` : binDir;
        } else {
          yield* fs
            .symlink(motionirPkg, path.join(nodeModules, "motionir"))
            .pipe(mapErr(path.join(nodeModules, "motionir")));
          const skillDir = path.join(dir, "skills", "motionir");
          yield* fs
            .makeDirectory(skillDir, { recursive: true })
            .pipe(mapErr(skillDir));
          yield* fs
            .copyFile(skillSource, path.join(skillDir, "SKILL.md"))
            .pipe(mapErr(skillSource));
          envPath =
            hostPath.length > 0 ? `${binDir}${delimiter}${hostPath}` : binDir;
        }

        const sceneFile = path.join(dir, "scene.ts");
        if (task.initialScene !== undefined) {
          yield* fs
            .writeFileString(sceneFile, task.initialScene)
            .pipe(mapErr(sceneFile));
        }

        return {
          dir,
          sceneFile,
          prompt: buildPrompt(task, condition),
          env: { PATH: envPath },
        };
      });

      return WorkspaceManager.of({ prepare });
    }),
  );
}
