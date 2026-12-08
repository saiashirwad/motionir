import {
  Prover,
  SceneLoader,
  type LoadedScene,
  type SceneLoadError,
} from "@motionir/effect";
import {
  Clock,
  Console,
  Duration,
  Effect,
  FileSystem,
  Option,
  Path,
  Record,
  Stream,
} from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { SceneIR } from "motionir";
import type { Counterexample, Outcome } from "motionir/prove";
import { ChecksFailed, FileError, GitError, InputError } from "./errors.ts";
import { Git } from "./Git.ts";
import { budget, json, scene } from "./input.ts";
import {
  DiffOutput,
  print,
  reporting,
  type CheckDiff,
  type DiffChange,
  type DiffSummary,
  type FileDiff,
} from "./output.ts";

const short = (value: number) => Number(value.toFixed(3));

const joinNatural = (parts: ReadonlyArray<string>): string => {
  if (parts.length <= 1) return parts[0] ?? "";
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
};

const formatIntervals = (
  during: ReadonlyArray<{ readonly from: number; readonly to: number }>,
): string =>
  during
    .map(({ from, to }) =>
      short(from) === short(to)
        ? `${short(from)}s`
        : `${short(from)}s to ${short(to)}s`,
    )
    .join(", ");

export function describeFailure(
  outcome: Extract<Outcome, { readonly status: "fail" }>,
  options: {
    readonly verb?: "now fails" | "fails" | "still fails" | undefined;
    readonly ir?: SceneIR | undefined;
  } = {},
): string {
  const verb = options.verb ?? "now fails";
  const { trace, during } = outcome.counterexample;
  const total = during.reduce(
    (sum, { from, to }) => sum + Math.max(0, to - from),
    0,
  );
  const windows = formatIntervals(during);
  const timing =
    during.length === 0
      ? `at ${short(trace.time)}s`
      : total < 0.0005
        ? `at ${windows}`
        : total < 1
          ? `for ${Math.round(total * 1000)} ms (${windows})`
          : `for ${short(total)}s (${windows})`;

  const eventParams = new Set(trace.events.map((event) => event.param));
  const eventParts = trace.events.map((event) => {
    if (event.kind === "set") {
      return `${event.param} is set to ${short(event.value)}`;
    }
    const start = trace.params[event.param];
    const initial = options.ir?.params[event.param]?.initial;
    if (start !== undefined && initial !== undefined && start !== initial) {
      return `${event.param} changes from ${start} to ${event.value}`;
    }
    return `${event.param} becomes ${event.value}`;
  });
  const paramParts = Object.entries(trace.params)
    .filter(([id]) => !eventParams.has(id))
    .map(
      ([id, value]) =>
        `${id} is ${typeof value === "number" ? short(value) : value}`,
    );

  const condition =
    eventParts.length > 0 && paramParts.length > 0
      ? ` when ${eventParts.join(" then ")} while ${joinNatural(paramParts)}`
      : eventParts.length > 0
        ? ` when ${eventParts.join(" then ")}`
        : paramParts.length > 0
          ? ` when ${joinNatural(paramParts)}`
          : "";

  return `${outcome.label}: ${verb} ${timing}${condition}`;
}

const sameCounterexample = (a: Counterexample, b: Counterexample): boolean => {
  if (short(a.trace.time) !== short(b.trace.time)) return false;
  if (a.during.length !== b.during.length) return false;
  for (let i = 0; i < a.during.length; i++) {
    if (
      short(a.during[i]!.from) !== short(b.during[i]!.from) ||
      short(a.during[i]!.to) !== short(b.during[i]!.to)
    ) {
      return false;
    }
  }
  const aParams = Object.entries(a.trace.params);
  const bParams = Object.entries(b.trace.params);
  if (aParams.length !== bParams.length) return false;
  for (const [key, value] of aParams) {
    const other = b.trace.params[key];
    if (typeof value === "number" && typeof other === "number") {
      if (short(value) !== short(other)) return false;
    } else if (value !== other) {
      return false;
    }
  }
  if (a.trace.events.length !== b.trace.events.length) return false;
  for (let i = 0; i < a.trace.events.length; i++) {
    const ea = a.trace.events[i]!;
    const eb = b.trace.events[i]!;
    if (
      ea.kind !== eb.kind ||
      ea.param !== eb.param ||
      short(ea.at) !== short(eb.at)
    ) {
      return false;
    }
    if (ea.kind === "set" && eb.kind === "set") {
      if (short(ea.value) !== short(eb.value)) return false;
    } else if (ea.value !== eb.value) {
      return false;
    }
  }
  return true;
};

const statusWord = (status: Outcome["status"]): string =>
  status === "pass" ? "passing" : status === "fail" ? "failing" : "unknown";

const frameCommandOf = (
  file: string,
  index: number,
  sceneName: Option.Option<string>,
): string =>
  Option.match(sceneName, {
    onNone: () => `motionir frame ${file} --check ${index}`,
    onSome: (name) => `motionir frame ${file} --scene ${name} --check ${index}`,
  });

export function diffOutcomes(input: {
  readonly file: string;
  readonly scene: string;
  readonly status: "modified" | "added" | "removed";
  readonly before: ReadonlyArray<Outcome>;
  readonly after: ReadonlyArray<Outcome>;
  readonly headIr?: SceneIR | undefined;
  readonly sceneFlag?: Option.Option<string> | undefined;
}): FileDiff {
  const sceneFlag = input.sceneFlag ?? Option.none<string>();
  const queued = new Map<string, Outcome[]>();
  for (const outcome of input.before) {
    const list = queued.get(outcome.label);
    if (list === undefined) queued.set(outcome.label, [outcome]);
    else list.push(outcome);
  }

  const checks: CheckDiff[] = [];

  input.after.forEach((after, idx) => {
    const headIndex = idx + 1;
    const before = queued.get(after.label)?.shift();
    const frameCommand =
      after.status === "fail"
        ? frameCommandOf(input.file, headIndex, sceneFlag)
        : undefined;

    if (before === undefined) {
      const summary =
        after.status === "fail"
          ? describeFailure(after, { verb: "fails", ir: input.headIr })
          : after.status === "pass"
            ? `${after.label}: added (passing)`
            : `${after.label}: added (unknown): ${after.message}`;
      checks.push({
        label: after.label,
        change: "added",
        severity: after.severity,
        after,
        headIndex,
        summary,
        ...(frameCommand === undefined ? {} : { frameCommand }),
      });
      return;
    }

    let change: DiffChange;
    let summary: string;

    if (before.status !== "fail" && after.status === "fail") {
      change = "newlyFailing";
      summary = describeFailure(after, {
        verb: "now fails",
        ir: input.headIr,
      });
    } else if (before.status !== "pass" && after.status === "pass") {
      change = "newlyPassing";
      summary = `${after.label}: now passes (was ${statusWord(before.status)})`;
    } else if (before.status !== "unknown" && after.status === "unknown") {
      change = "newlyUnknown";
      summary = `${after.label}: now unknown (was ${statusWord(before.status)}): ${after.message}`;
    } else if (before.status === "fail" && after.status === "fail") {
      if (
        before.message !== after.message ||
        !sameCounterexample(before.counterexample, after.counterexample)
      ) {
        change = "changedCounterexample";
        summary = `${describeFailure(after, { verb: "still fails", ir: input.headIr })} (counterexample changed)`;
      } else {
        change = "unchanged";
        summary = `${after.label}: unchanged (failing)`;
      }
    } else {
      change = "unchanged";
      summary = `${after.label}: unchanged (${statusWord(after.status)})`;
    }

    checks.push({
      label: after.label,
      change,
      severity: after.severity,
      before,
      after,
      headIndex,
      summary,
      ...(frameCommand === undefined ? {} : { frameCommand }),
    });
  });

  for (const remaining of queued.values()) {
    for (const before of remaining) {
      checks.push({
        label: before.label,
        change: "removed",
        severity: before.severity,
        before,
        summary: `${before.label}: removed (was ${statusWord(before.status)})`,
      });
    }
  }

  return {
    file: input.file,
    scene: input.scene,
    status: input.status,
    checks,
  };
}

export const isNewErrorFailure = (check: CheckDiff): boolean =>
  check.after?.severity === "error" &&
  check.after.status === "fail" &&
  (check.change === "newlyFailing" || check.change === "added");

export function summarizeDiff(files: ReadonlyArray<FileDiff>): DiffSummary {
  const all = files.flatMap((file) => file.checks);
  const count = (change: DiffChange) =>
    all.filter((check) => check.change === change).length;
  return {
    files: files.length,
    newlyFailing: count("newlyFailing"),
    newlyPassing: count("newlyPassing"),
    newlyUnknown: count("newlyUnknown"),
    added: count("added"),
    removed: count("removed"),
    changedCounterexample: count("changedCounterexample"),
    unchanged: count("unchanged"),
    newErrorFailures: all.filter(isNewErrorFailure).length,
  };
}

const displayOrder = (check: CheckDiff): number => {
  if (check.change === "newlyFailing") return 0;
  if (check.change === "added" && check.after?.status === "fail") return 1;
  if (check.change === "newlyUnknown") return 2;
  if (check.change === "added" && check.after?.status === "unknown") return 3;
  if (check.change === "changedCounterexample") return 4;
  if (check.change === "newlyPassing") return 5;
  if (check.change === "added") return 6;
  if (check.change === "removed") return 7;
  return 8;
};

const glyphOf = (check: CheckDiff): string => {
  switch (check.change) {
    case "newlyFailing":
      return "✗";
    case "newlyPassing":
      return "✓";
    case "newlyUnknown":
      return "?";
    case "changedCounterexample":
      return "~";
    case "removed":
      return "-";
    case "added":
      return check.after?.status === "fail"
        ? "✗"
        : check.after?.status === "unknown"
          ? "?"
          : "+";
    case "unchanged":
      return "·";
  }
};

export function formatDiffHuman(report: DiffOutput): string {
  if (report.files.length === 0) {
    return `No scene files changed between ${report.base} and ${report.head}.`;
  }
  const blocks: string[] = [];
  for (const file of report.files) {
    const header = `${file.file} (${file.scene})${file.status === "modified" ? "" : ` [${file.status}]`}`;
    const changed = file.checks
      .filter((check) => check.change !== "unchanged")
      .toSorted((a, b) => displayOrder(a) - displayOrder(b));
    const unchanged = file.checks.length - changed.length;
    if (changed.length === 0) {
      blocks.push(`${header}\n  no behaviour changes (${unchanged} unchanged)`);
      continue;
    }
    const lines = [header];
    for (const check of changed) {
      const warn = check.severity === "warning" ? " [warning]" : "";
      lines.push(`  ${glyphOf(check)} ${check.summary}${warn}`);
      if (check.after?.status === "fail") {
        lines.push(`      why  ${check.after.message}`);
      }
      if (check.frameCommand !== undefined) {
        lines.push(`      see  ${check.frameCommand}`);
      }
    }
    if (unchanged > 0) lines.push(`  (${unchanged} unchanged)`);
    blocks.push(lines.join("\n"));
  }
  const s = report.summary;
  blocks.push(
    `diff ${report.base}..${report.head}: ${s.files} file${s.files === 1 ? "" : "s"}, ${s.newlyFailing} newly failing, ${s.newlyPassing} newly passing, ${s.newlyUnknown} newly unknown, ${s.added} added, ${s.removed} removed, ${s.changedCounterexample} changed, ${s.unchanged} unchanged in ${report.ms} ms`,
  );
  return blocks.join("\n\n");
}

const markdownIcon = (check: CheckDiff): string => {
  switch (check.change) {
    case "newlyFailing":
      return "✗";
    case "newlyPassing":
      return "✓";
    case "newlyUnknown":
      return "?";
    case "changedCounterexample":
      return "~";
    case "removed":
      return "-";
    case "added":
      return check.after?.status === "fail"
        ? "✗"
        : check.after?.status === "unknown"
          ? "?"
          : "+";
    case "unchanged":
      return "·";
  }
};

export function formatDiffMarkdown(report: DiffOutput): string {
  const s = report.summary;
  const lines: string[] = [
    "<!-- motionir-diff -->",
    `## MotionIR Behaviour Diff (\`${report.base}\` → \`${report.head}\`)`,
    "",
  ];
  if (s.files === 0) {
    lines.push(
      `No scene files changed between \`${report.base}\` and \`${report.head}\`.`,
    );
    return lines.join("\n");
  }
  if (s.newErrorFailures > 0) {
    lines.push(
      `**${s.newErrorFailures} new error-severity failure${s.newErrorFailures === 1 ? "" : "s"}** across ${s.files} scene file${s.files === 1 ? "" : "s"}.`,
    );
  } else {
    lines.push(
      `No new error-severity failures across ${s.files} scene file${s.files === 1 ? "" : "s"}.`,
    );
  }
  lines.push(
    "",
    "| Newly failing | Newly passing | Newly unknown | Added | Removed | Changed counterexamples | Unchanged |",
    "| ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    `| ${s.newlyFailing} | ${s.newlyPassing} | ${s.newlyUnknown} | ${s.added} | ${s.removed} | ${s.changedCounterexample} | ${s.unchanged} |`,
  );

  for (const file of report.files) {
    const tag = file.status === "modified" ? "" : ` _(${file.status})_`;
    lines.push("", `### \`${file.file}\` (\`${file.scene}\`)${tag}`, "");
    const changed = file.checks
      .filter((check) => check.change !== "unchanged")
      .toSorted((a, b) => displayOrder(a) - displayOrder(b));
    const unchanged = file.checks.filter(
      (check) => check.change === "unchanged",
    );

    if (changed.length === 0) {
      lines.push(
        `No behaviour changes (${unchanged.length} check${unchanged.length === 1 ? "" : "s"} unchanged).`,
      );
      continue;
    }

    for (const check of changed) {
      const warn = check.severity === "warning" ? " _(warning)_" : "";
      const bold = isNewErrorFailure(check);
      const body = bold ? `**${check.summary}**` : check.summary;
      lines.push(`- \`${markdownIcon(check)}\` ${body}${warn}`);
      if (check.after?.status === "fail") {
        lines.push(`  - Reason: ${check.after.message}`);
      }
      if (check.frameCommand !== undefined) {
        lines.push(`  - Inspect: \`${check.frameCommand}\``);
      }
    }

    if (unchanged.length > 0) {
      lines.push(
        "",
        `<details><summary>${unchanged.length} unchanged check${unchanged.length === 1 ? "" : "s"}</summary>`,
        "",
        ...unchanged.map((check) => `- ${check.summary}`),
        "",
        "</details>",
      );
    }
  }

  return lines.join("\n");
}

const isCandidatePath = (file: string): boolean =>
  (file.endsWith(".ts") || file.endsWith(".tsx") || file.endsWith(".mts")) &&
  !file.endsWith(".d.ts") &&
  !file.endsWith(".test.ts");

const looksLikeSceneSource = (source: string): boolean =>
  /from\s+["']motionir["']/.test(source) &&
  /\bscene\s*\(/.test(source) &&
  /\bexport\b/.test(source);

const findNodeModules = Effect.fn("findNodeModules")(function* (
  starts: ReadonlyArray<string>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const start of starts) {
    let dir = path.resolve(start);
    while (true) {
      const candidate = path.join(dir, "node_modules");
      if (yield* Effect.orElseSucceed(fs.exists(candidate), () => false)) {
        return Option.some(candidate);
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return Option.none<string>();
});

const materialize = Effect.fn("materialize")(function* (
  dir: string,
  slot: "base" | "head",
  file: string,
  source: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(dir, slot, file);
  yield* fs.makeDirectory(path.dirname(target), { recursive: true }).pipe(
    Effect.andThen(fs.writeFileString(target, source)),
    Effect.mapError(({ message }) => new FileError({ path: target, message })),
  );
  return target;
});

const rebaseLoaded = (
  loaded: LoadedScene,
  written: string,
  repoFile: string,
  path: Path.Path,
): LoadedScene => {
  const relWritten = path.relative(path.resolve(), written);
  const needsRebase = (file: string) => file === relWritten || file === written;
  const fix = (location: {
    readonly file: string;
    readonly line: number;
    readonly column: number;
  }) =>
    needsRebase(location.file) ? { ...location, file: repoFile } : location;
  const rebasedSources = Object.values(loaded.scene.sources).some((loc) =>
    needsRebase(loc.file),
  )
    ? { ...loaded.scene, sources: Record.map(loaded.scene.sources, fix) }
    : loaded.scene;
  return {
    ...loaded,
    file: repoFile,
    scene: rebasedSources,
    checks: loaded.checks.map((entry) =>
      entry.source === undefined
        ? entry
        : { ...entry, source: fix(entry.source) },
    ),
  };
};

const loadOptional = (
  loader: SceneLoader["Service"],
  target: string,
  repoFile: string,
  wanted: Option.Option<string>,
  strict: boolean,
  path: Path.Path,
): Effect.Effect<Option.Option<LoadedScene>, SceneLoadError> =>
  loader.load(target, wanted).pipe(
    Effect.map((loaded) =>
      Option.some(rebaseLoaded(loaded, target, repoFile, path)),
    ),
    Effect.catchIf(
      (error) => !strict && error.message.startsWith("exports no scene"),
      () => Effect.succeed(Option.none<LoadedScene>()),
    ),
  );

export const diff = Command.make(
  "diff",
  {
    base: Argument.String("base-ref").pipe(
      Argument.withDescription("Base git revision to compare against"),
    ),
    rest: Argument.String("head-ref-or-files").pipe(
      Argument.withDescription(
        "Optional head git revision (defaults to HEAD) followed by optional scene files",
      ),
      Argument.atLeast(0),
    ),
    scene,
    json,
    markdown: Flag.Boolean("markdown").pipe(
      Flag.withDescription("Print a PR-ready Markdown report"),
      Flag.withDefault(false),
    ),
    budget,
  },
  Effect.fn(
    function* (input) {
      if (input.json && input.markdown) {
        return yield* new InputError({
          message: "--json and --markdown cannot be used together",
        });
      }

      const git = yield* Git;
      const loader = yield* SceneLoader;
      const prover = yield* Prover;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      if (!(yield* git.isRef(input.base))) {
        return yield* new GitError({
          message: `unknown revision: ${input.base}`,
        });
      }

      const root = yield* git.repoRoot();

      let headRef = "HEAD";
      let explicitFiles: ReadonlyArray<string> = [];
      if (input.rest.length > 0) {
        const first = input.rest[0]!;
        if (yield* git.isRef(first)) {
          headRef = first;
          explicitFiles = input.rest.slice(1);
        } else if (
          first.endsWith(".ts") ||
          first.endsWith(".tsx") ||
          first.endsWith(".mts") ||
          (yield* Effect.orElseSucceed(
            fs.exists(path.resolve(root, first)),
            () => false,
          ))
        ) {
          explicitFiles = input.rest;
        } else {
          return yield* new GitError({
            message: `unknown revision: ${first}`,
          });
        }
      }

      if (!(yield* git.isRef(headRef))) {
        return yield* new GitError({
          message: `unknown revision: ${headRef}`,
        });
      }

      const normalizeFile = (raw: string): string => {
        const absolute = path.isAbsolute(raw) ? raw : path.resolve(raw);
        const rel = path.relative(root, absolute);
        if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
          return rel.replaceAll("\\", "/");
        }
        return raw.replaceAll("\\", "/").replace(/^\.\//, "");
      };

      const explicit = explicitFiles.length > 0;
      const candidates = explicit
        ? explicitFiles.map(normalizeFile)
        : (yield* git.changedFiles(input.base, headRef)).filter(
            isCandidatePath,
          );

      const started = yield* Clock.currentTimeMillis;

      const fileDiffs = yield* Effect.scoped(
        Effect.gen(function* () {
          const tmp = yield* fs
            .makeTempDirectoryScoped({ prefix: "motionir-diff-" })
            .pipe(
              Effect.mapError(
                ({ message }) => new FileError({ path: "tmp", message }),
              ),
            );
          const nodeModules = yield* findNodeModules([root, path.resolve()]);
          if (Option.isSome(nodeModules)) {
            yield* fs
              .symlink(nodeModules.value, path.join(tmp, "node_modules"))
              .pipe(
                Effect.mapError(
                  ({ message }) =>
                    new FileError({
                      path: path.join(tmp, "node_modules"),
                      message,
                    }),
                ),
              );
          }

          const results: FileDiff[] = [];
          const perCheckBudget = Duration.seconds(input.budget);

          for (const file of candidates) {
            const [baseSource, headSource] = yield* Effect.all([
              git.show(input.base, file),
              git.show(headRef, file),
            ]);
            if (Option.isNone(baseSource) && Option.isNone(headSource)) {
              if (explicit) {
                return yield* new InputError({
                  message: `${file}: not found at ${input.base} or ${headRef}`,
                });
              }
              continue;
            }
            if (
              !explicit &&
              !(
                (Option.isSome(baseSource) &&
                  looksLikeSceneSource(baseSource.value)) ||
                (Option.isSome(headSource) &&
                  looksLikeSceneSource(headSource.value))
              )
            ) {
              continue;
            }

            const baseLoaded = yield* Option.match(baseSource, {
              onNone: () => Effect.succeed(Option.none<LoadedScene>()),
              onSome: (source) =>
                Effect.flatMap(
                  materialize(tmp, "base", file, source),
                  (written) =>
                    loadOptional(
                      loader,
                      written,
                      file,
                      input.scene,
                      explicit,
                      path,
                    ),
                ),
            });

            const headLoaded = yield* Option.match(headSource, {
              onNone: () => Effect.succeed(Option.none<LoadedScene>()),
              onSome: (source) =>
                Effect.flatMap(
                  materialize(tmp, "head", file, source),
                  (written) =>
                    loadOptional(
                      loader,
                      written,
                      file,
                      input.scene,
                      explicit,
                      path,
                    ),
                ),
            });

            if (Option.isNone(baseLoaded) && Option.isNone(headLoaded)) {
              continue;
            }

            const proveLoaded = (loaded: Option.Option<LoadedScene>) =>
              Option.match(loaded, {
                onNone: () => Effect.succeed<ReadonlyArray<Outcome>>([]),
                onSome: (each) =>
                  prover.outcomes(each.scene, each.checks, perCheckBudget).pipe(
                    Stream.map(({ outcome }) => outcome),
                    Stream.runCollect,
                  ),
              });

            const [beforeOutcomes, afterOutcomes] = yield* Effect.all([
              proveLoaded(baseLoaded),
              proveLoaded(headLoaded),
            ]);

            const status =
              Option.isSome(baseLoaded) && Option.isSome(headLoaded)
                ? "modified"
                : Option.isSome(headLoaded)
                  ? "added"
                  : "removed";

            const sceneName = Option.isSome(headLoaded)
              ? headLoaded.value.name
              : Option.getOrThrow(baseLoaded).name;

            results.push(
              diffOutcomes({
                file,
                scene: sceneName,
                status,
                before: beforeOutcomes,
                after: afterOutcomes,
                headIr: Option.isSome(headLoaded)
                  ? headLoaded.value.scene.ir
                  : undefined,
                sceneFlag: input.scene,
              }),
            );
          }

          return results;
        }),
      );

      const ms = (yield* Clock.currentTimeMillis) - started;
      const summary = summarizeDiff(fileDiffs);
      const report: DiffOutput = {
        ok: summary.newErrorFailures === 0,
        base: input.base,
        head: headRef,
        ms,
        summary,
        files: fileDiffs,
      };

      yield* input.json
        ? print(DiffOutput)(report)
        : Console.log(
            input.markdown
              ? formatDiffMarkdown(report)
              : formatDiffHuman(report),
          );

      if (!report.ok) {
        return yield* new ChecksFailed({
          failed: summary.newErrorFailures,
          unknown: summary.newlyUnknown,
        });
      }
    },
    (effect, input) => reporting(input.json)(effect),
  ),
).pipe(
  Command.withShortDescription(
    "Diff proved behaviour between two git revisions",
  ),
  Command.withDescription(
    "Prove changed scene files at two git revisions and report newly failing, newly passing, newly unknown, added, removed and changed counterexamples. Exits 1 when new error-severity failures appear.",
  ),
  Command.withExamples([
    {
      command: "motionir diff origin/main HEAD",
      description: "Compare changed scene files on this branch against main",
    },
    {
      command: "motionir diff origin/main HEAD --markdown",
      description: "Render a sticky PR comment in Markdown",
    },
    {
      command: "motionir diff main HEAD examples/submit-button.ts --json",
      description: "Diff one scene file as JSON",
    },
  ]),
);
