import { BunServices } from "@effect/platform-bun";
import {
  cli,
  describeFailure,
  DiffOutput,
  formatDiffHuman,
  formatDiffMarkdown,
  Git,
  Renderer,
} from "@motionir/cli";
import { Prover, SceneLoader, SceneLoadError } from "@motionir/effect";
import { describe, expect, test } from "bun:test";
import {
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Runtime,
  Schema,
  Stream,
} from "effect";
import { Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestConsole } from "effect/testing";
import { scene, type Scene } from "motionir";
import { apart } from "motionir/expr";
import {
  check,
  type Check,
  type Counterexample,
  type Outcome,
} from "motionir/prove";

const run = Command.runWith(cli, { version: "0.0.0" });

const unusedRenderer = Layer.succeed(Renderer, {
  render: () => Effect.die("renderer unused in diff tests"),
});

const printed = <S extends Schema.Codec<any, any>>(schema: S) =>
  Effect.map(TestConsole.logLines, (lines) =>
    Schema.decodeUnknownSync(Schema.fromJsonString(schema))(lines.at(-1)),
  );

const toastScene = scene({ size: [360, 300], duration: 12 }, (s) => {
  const upload = s.choice("upload", ["hidden", "uploading", "done"], {
    initial: "hidden",
    transition: 0.4,
  });
  const sync = s.choice("sync", ["hidden", "shown"], {
    initial: "hidden",
    transition: 0.4,
  });
  const theme = s.choice("theme", ["dark", "light"], { initial: "dark" });
  const a = s.rect("a", { size: [120, 40], offset: [180, 100] });
  const b = s.rect("b", { size: [120, 40], offset: [180, 200] });
  return { upload, sync, theme, a, b };
});

const dummyCheck = (
  label: string,
  severity: "error" | "warning" = "error",
): Check =>
  check(label, apart(toastScene.refs.a, toastScene.refs.b), {
    severity,
  });

const failOutcome = (
  label: string,
  counterexample: Counterexample,
  options: {
    readonly message?: string;
    readonly severity?: "error" | "warning";
  } = {},
): Extract<Outcome, { readonly status: "fail" }> => {
  const severity = options.severity ?? "error";
  return {
    label,
    kind: "apart",
    severity,
    layers: ["a", "b"],
    check: dummyCheck(label, severity),
    status: "fail",
    message: options.message ?? "a overlaps b",
    counterexample,
  };
};

const passOutcome = (
  label: string,
  severity: "error" | "warning" = "error",
): Outcome => ({
  label,
  kind: "apart",
  severity,
  layers: ["a", "b"],
  check: dummyCheck(label, severity),
  status: "pass",
});

const unknownOutcome = (
  label: string,
  message: string,
  severity: "error" | "warning" = "error",
): Outcome => ({
  label,
  kind: "apart",
  severity,
  layers: ["a", "b"],
  check: dummyCheck(label, severity),
  status: "unknown",
  message,
  reason: {
    limit: "overlap",
    obligation: "apart(a, b)",
    regions: 16,
    undecided: 4,
    replayed: 32,
    causes: [
      { kind: "property", layer: "a", property: "offset", param: "upload" },
    ],
  },
});

const stubSceneSource = `import { scene } from "motionir"; export const s = scene({ size: [100, 100], duration: 1 }, () => {});`;

const makeFakeLayer = (config: {
  readonly refs: ReadonlyArray<string>;
  readonly changed: ReadonlyArray<string>;
  readonly files: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly revisions: Readonly<
    Record<
      string,
      {
        readonly scene: Scene;
        readonly name?: string;
        readonly outcomes: ReadonlyArray<Outcome>;
      }
    >
  >;
}) => {
  const outcomesByIr = new Map<Scene["ir"], ReadonlyArray<Outcome>>();
  for (const rev of Object.values(config.revisions)) {
    outcomesByIr.set(rev.scene.ir, rev.outcomes);
  }

  const fakeGit = Layer.succeed(Git, {
    repoRoot: () => Effect.succeed("/fake/repo"),
    isRef: (ref) => Effect.succeed(config.refs.includes(ref)),
    changedFiles: () => Effect.succeed(config.changed),
    show: (ref, file) =>
      Effect.succeed(Option.fromUndefinedOr(config.files[ref]?.[file])),
  });

  const fakeLoader = Layer.succeed(SceneLoader, {
    load: (file) => {
      const match = Object.entries(config.revisions).find(([suffix]) =>
        file.endsWith(suffix),
      );
      if (match === undefined) {
        return Effect.fail(
          new SceneLoadError({ file, message: "no fixture configured" }),
        );
      }
      const [, rev] = match;
      return Effect.succeed({
        file,
        name: rev.name ?? "demo",
        scene: rev.scene,
        checks: rev.outcomes.map((outcome) => outcome.check),
      });
    },
  });

  const fakeProver = Layer.succeed(Prover, {
    outcomes: (target) =>
      Stream.fromIterable(
        (outcomesByIr.get(target.ir) ?? []).map((outcome) => ({
          outcome,
          ms: 1.5,
        })),
      ),
  });

  return Layer.mergeAll(
    fakeGit,
    fakeLoader,
    fakeProver,
    unusedRenderer,
    TestConsole.layer,
  ).pipe(Layer.provideMerge(BunServices.layer));
};

describe("describeFailure sentence rendering", () => {
  test("renders event + settled param failure as plain sentence", () => {
    const outcome = failOutcome("toasts never overlap", {
      trace: {
        time: 6.25,
        params: { sync: "shown", upload: "hidden" },
        events: [{ kind: "choose", at: 6, param: "upload", value: "done" }],
      },
      during: [{ from: 6.08, to: 6.29 }],
      precision: 0.001,
    });
    expect(describeFailure(outcome, { ir: toastScene.ir })).toBe(
      "toasts never overlap: now fails for 210 ms (6.08s to 6.29s) when upload becomes done while sync is shown",
    );
  });

  test("notes non-initial starting value on choice transitions and range sets", () => {
    const choiceShift = failOutcome("toasts never overlap", {
      trace: {
        time: 2.1,
        params: { upload: "uploading", sync: "shown" },
        events: [{ kind: "choose", at: 2, param: "upload", value: "done" }],
      },
      during: [{ from: 2.05, to: 2.25 }],
      precision: 0.001,
    });
    expect(describeFailure(choiceShift, { ir: toastScene.ir })).toBe(
      "toasts never overlap: now fails for 200 ms (2.05s to 2.25s) when upload changes from uploading to done while sync is shown",
    );

    const rangeEvent = failOutcome("glow stays on stage", {
      trace: {
        time: 0.3,
        params: { brightness: 100 },
        events: [{ kind: "set", at: 0.2, param: "brightness", value: 10 }],
      },
      during: [{ from: 0.2, to: 0.35 }],
      precision: 0.001,
    });
    expect(describeFailure(rangeEvent)).toBe(
      "glow stays on stage: now fails for 150 ms (0.2s to 0.35s) when brightness is set to 10",
    );
  });

  test("handles settled params without events, pure time windows, long durations, and point failures", () => {
    const settledOnly = failOutcome("label fits pill", {
      trace: {
        time: 1,
        params: { locale: "de", theme: "dark", layout: "compact" },
        events: [],
      },
      during: [{ from: 0, to: 2 }],
      precision: 0.001,
    });
    expect(describeFailure(settledOnly)).toBe(
      "label fits pill: now fails for 2s (0s to 2s) when locale is de, theme is dark and layout is compact",
    );

    const timeOnly = failOutcome("dot stays on stage", {
      trace: { time: 0.5, params: {}, events: [] },
      during: [{ from: 0.4, to: 0.65 }],
      precision: 0.001,
    });
    expect(describeFailure(timeOnly)).toBe(
      "dot stays on stage: now fails for 250 ms (0.4s to 0.65s)",
    );

    const instant = failOutcome("badge stays inside", {
      trace: { time: 1.5, params: {}, events: [] },
      during: [{ from: 1.5, to: 1.5 }],
      precision: 0.001,
    });
    expect(describeFailure(instant)).toBe(
      "badge stays inside: now fails at 1.5s",
    );
  });
});

describe("motionir diff with fake Git, SceneLoader and Prover", () => {
  const baseScene = scene({ size: [360, 300], duration: 12 }, (s) => {
    const upload = s.choice("upload", ["hidden", "uploading", "done"], {
      initial: "hidden",
      transition: 0.4,
    });
    const sync = s.choice("sync", ["hidden", "shown"], {
      initial: "hidden",
      transition: 0.4,
    });
    s.rect("a", { size: [120, 40], offset: [180, 100] });
    return { upload, sync };
  });
  const headScene = scene({ size: [360, 300], duration: 12 }, (s) => {
    const upload = s.choice("upload", ["hidden", "uploading", "done"], {
      initial: "hidden",
      transition: 0.4,
    });
    const sync = s.choice("sync", ["hidden", "shown"], {
      initial: "hidden",
      transition: 0.4,
    });
    s.rect("a", { size: [120, 40], offset: [180, 100] });
    return { upload, sync };
  });

  const beforeOutcomes: ReadonlyArray<Outcome> = [
    passOutcome("toasts never overlap"),
    failOutcome("old bug fixed", {
      trace: { time: 1, params: {}, events: [] },
      during: [{ from: 0.8, to: 1.2 }],
      precision: 0.001,
    }),
    passOutcome("spring settles cleanly"),
    failOutcome("counterexample shifts", {
      trace: { time: 0.5, params: {}, events: [] },
      during: [{ from: 0.4, to: 0.6 }],
      precision: 0.001,
    }),
    passOutcome("stays green"),
    passOutcome("dropped check"),
  ];

  const afterOutcomes: ReadonlyArray<Outcome> = [
    failOutcome("toasts never overlap", {
      trace: {
        time: 6.25,
        params: { sync: "shown", upload: "hidden" },
        events: [{ kind: "choose", at: 6, param: "upload", value: "done" }],
      },
      during: [{ from: 6.08, to: 6.29 }],
      precision: 0.001,
    }),
    passOutcome("old bug fixed"),
    unknownOutcome(
      "spring settles cleanly",
      "8 regions undecided past 2 overlapping transitions",
    ),
    failOutcome("counterexample shifts", {
      trace: { time: 0.9, params: {}, events: [] },
      during: [{ from: 0.8, to: 1.1 }],
      precision: 0.001,
    }),
    passOutcome("stays green"),
    passOutcome("brand new check"),
  ];

  const fullFixtureLayer = () =>
    makeFakeLayer({
      refs: ["main", "HEAD"],
      changed: [
        "examples/toasts.ts",
        "README.md",
        "packages/cli/src/helper.ts",
      ],
      files: {
        main: {
          "examples/toasts.ts": stubSceneSource,
          "packages/cli/src/helper.ts": "export const answer = 42;",
        },
        HEAD: {
          "examples/toasts.ts": stubSceneSource,
          "packages/cli/src/helper.ts": "export const answer = 43;",
        },
      },
      revisions: {
        "/base/examples/toasts.ts": {
          scene: baseScene,
          name: "toasts",
          outcomes: beforeOutcomes,
        },
        "/head/examples/toasts.ts": {
          scene: headScene,
          name: "toasts",
          outcomes: afterOutcomes,
        },
      },
    });

  test("classifies every diff category, skips non-scene files, and exits 1 on new error failure (--json)", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(run(["diff", "main", "HEAD", "--json"]));
      expect(error).toMatchObject({
        _tag: "ChecksFailed",
        failed: 1,
        unknown: 1,
      });

      const report = yield* printed(DiffOutput);
      expect(report.ok).toBe(false);
      expect(report.base).toBe("main");
      expect(report.head).toBe("HEAD");
      expect(report.summary).toEqual({
        files: 1,
        newlyFailing: 1,
        newlyPassing: 1,
        newlyUnknown: 1,
        added: 1,
        removed: 1,
        changedCounterexample: 1,
        unchanged: 1,
        newErrorFailures: 1,
      });

      const [file] = report.files;
      expect(file?.file).toBe("examples/toasts.ts");
      expect(file?.status).toBe("modified");
      const byLabel = Object.fromEntries(
        file!.checks.map((entry) => [entry.label, entry]),
      );
      expect(byLabel["toasts never overlap"]).toMatchObject({
        change: "newlyFailing",
        headIndex: 1,
        summary:
          "toasts never overlap: now fails for 210 ms (6.08s to 6.29s) when upload becomes done while sync is shown",
        frameCommand: "motionir frame examples/toasts.ts --check 1",
      });
      expect(byLabel["old bug fixed"]).toMatchObject({
        change: "newlyPassing",
        summary: "old bug fixed: now passes (was failing)",
      });
      expect(byLabel["spring settles cleanly"]).toMatchObject({
        change: "newlyUnknown",
      });
      expect(byLabel["counterexample shifts"]).toMatchObject({
        change: "changedCounterexample",
        headIndex: 4,
        frameCommand: "motionir frame examples/toasts.ts --check 4",
      });
      expect(byLabel["stays green"]).toMatchObject({ change: "unchanged" });
      expect(byLabel["brand new check"]).toMatchObject({
        change: "added",
        summary: "brand new check: added (passing)",
      });
      expect(byLabel["dropped check"]).toMatchObject({
        change: "removed",
        summary: "dropped check: removed (was passing)",
      });

      const human = formatDiffHuman(report);
      expect(human).toContain(
        "✗ toasts never overlap: now fails for 210 ms (6.08s to 6.29s) when upload becomes done while sync is shown",
      );
      expect(human).toContain(
        "see  motionir frame examples/toasts.ts --check 1",
      );
      expect(human).toContain("✓ old bug fixed: now passes (was failing)");
      expect(human).toContain("(1 unchanged)");

      const md = formatDiffMarkdown(report);
      expect(md).toStartWith("<!-- motionir-diff -->");
      expect(md).toContain("**1 new error-severity failure**");
      expect(md).toContain(
        "Inspect: `motionir frame examples/toasts.ts --check 1`",
      );
      expect(md).toContain("<details><summary>1 unchanged check</summary>");
    }).pipe(Effect.provide(fullFixtureLayer()), Effect.runPromise));

  test("renders --markdown directly from the CLI command", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        run(["diff", "main", "HEAD", "--markdown"]),
      );
      expect(error).toMatchObject({ _tag: "ChecksFailed", failed: 1 });
      const output = String((yield* TestConsole.logLines)[0]);
      expect(output).toStartWith("<!-- motionir-diff -->");
      expect(output).toContain(
        "toasts never overlap: now fails for 210 ms (6.08s to 6.29s) when upload becomes done while sync is shown",
      );
      expect(output).toContain("motionir frame examples/toasts.ts --check 1");
    }).pipe(Effect.provide(fullFixtureLayer()), Effect.runPromise));

  test("exits 0 when only warning-severity failures or improvements occur", () => {
    const layer = makeFakeLayer({
      refs: ["main", "HEAD"],
      changed: ["examples/toasts.ts"],
      files: {
        main: { "examples/toasts.ts": stubSceneSource },
        HEAD: { "examples/toasts.ts": stubSceneSource },
      },
      revisions: {
        "/base/examples/toasts.ts": {
          scene: baseScene,
          outcomes: [
            passOutcome("soft warning", "warning"),
            failOutcome("fixed check", {
              trace: { time: 0.5, params: {}, events: [] },
              during: [{ from: 0.4, to: 0.6 }],
              precision: 0.001,
            }),
          ],
        },
        "/head/examples/toasts.ts": {
          scene: headScene,
          outcomes: [
            failOutcome(
              "soft warning",
              {
                trace: { time: 0.5, params: {}, events: [] },
                during: [{ from: 0.4, to: 0.6 }],
                precision: 0.001,
              },
              { severity: "warning" },
            ),
            passOutcome("fixed check"),
          ],
        },
      },
    });
    return Effect.gen(function* () {
      yield* run(["diff", "main", "--json"]);
      const report = yield* printed(DiffOutput);
      expect(report.ok).toBe(true);
      expect(report.summary.newlyFailing).toBe(1);
      expect(report.summary.newlyPassing).toBe(1);
      expect(report.summary.newErrorFailures).toBe(0);
    }).pipe(Effect.provide(layer), Effect.runPromise);
  });

  test("rejects unknown git refs with GitError (exit code 2) and conflicting format flags with InputError", () => {
    const layer = makeFakeLayer({
      refs: ["main"],
      changed: [],
      files: {},
      revisions: {},
    });
    return Effect.gen(function* () {
      const badRef = yield* Effect.flip(run(["diff", "no-such-ref", "--json"]));
      expect(badRef).toMatchObject({
        _tag: "GitError",
        [Runtime.errorExitCode]: 2,
      });

      const conflict = yield* Effect.flip(
        run(["diff", "main", "--json", "--markdown"]),
      );
      expect(conflict).toMatchObject({
        _tag: "InputError",
        [Runtime.errorExitCode]: 2,
      });
    }).pipe(Effect.provide(layer), Effect.runPromise);
  });
});

describe("motionir diff integration against a real temp git repo", () => {
  const execGit = Effect.fn("execGit")(function* (
    cwd: string,
    args: ReadonlyArray<string>,
  ) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const code = yield* spawner.exitCode(
      ChildProcess.make("git", args, { cwd }),
    );
    expect(Number(code)).toBe(0);
  });

  const sceneV1 = `import { scene } from "motionir";
import { fits, onStage } from "motionir/expr";
import { check } from "motionir/prove";

export const card = scene({ size: [200, 80], duration: 1 }, (s) => {
  const mode = s.choice("mode", ["idle", "active"], { transition: 0.3 });
  const box = s.rect("box", { size: [120, 40], offset: [100, 40], fill: "#1e293b" });
  const label = s.text("label", {
    content: mode.match({ idle: "Save", active: "Saved" }),
    offset: [100, 40],
    fontSize: 14,
    fill: "#ffffff",
  });
  return { mode, box, label };
});

export const checks = [
  check("label fits box", fits(card.refs.label, card.refs.box, { padding: 8 })),
  check("box stays on stage", onStage(card.refs.box)),
];
`;

  const sceneV2 = `import { scene } from "motionir";
import { fits, legible, onStage } from "motionir/expr";
import { check } from "motionir/prove";

export const card = scene({ size: [200, 80], duration: 1 }, (s) => {
  const mode = s.choice("mode", ["idle", "active"], { transition: 0.3 });
  const box = s.rect("box", { size: [120, 40], offset: [100, 40], fill: "#1e293b" });
  const label = s.text("label", {
    content: mode.match({ idle: "Save", active: "Save all workspace preferences now" }),
    offset: [100, 40],
    fontSize: 14,
    fill: "#ffffff",
  });
  return { mode, box, label };
});

export const checks = [
  check("label fits box", fits(card.refs.label, card.refs.box, { padding: 8 })),
  check("box stays on stage", onStage(card.refs.box)),
  check("label is legible", legible({ layers: [card.refs.label], background: card.refs.box })),
];
`;

  test("diffs two commits via git show into a scoped temp dir without worktrees", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repo = yield* fs.makeTempDirectoryScoped({
          prefix: "motionir-diff-repo-",
        });
        const cardPath = path.join(repo, "card.ts");

        yield* execGit(repo, ["init"]);
        yield* execGit(repo, ["config", "user.name", "MotionIR Test"]);
        yield* execGit(repo, ["config", "user.email", "test@motionir.dev"]);

        yield* fs.writeFileString(cardPath, sceneV1);
        yield* execGit(repo, ["add", "card.ts"]);
        yield* execGit(repo, ["commit", "-m", "Add passing card scene"]);

        yield* fs.writeFileString(cardPath, sceneV2);
        yield* execGit(repo, ["add", "card.ts"]);
        yield* execGit(repo, ["commit", "-m", "Widen active label text"]);

        const repoLayer = Layer.mergeAll(
          SceneLoader.layer,
          Prover.layer,
          unusedRenderer,
          Git.layerAt(repo),
          TestConsole.layer,
        ).pipe(Layer.provideMerge(BunServices.layer));

        const forward = yield* Effect.gen(function* () {
          const error = yield* Effect.flip(
            run(["diff", "HEAD~1", "HEAD", "--json"]),
          );
          const report = yield* printed(DiffOutput);
          return { error, report };
        }).pipe(Effect.provide(repoLayer));

        expect(forward.error).toMatchObject({
          _tag: "ChecksFailed",
          failed: 1,
        });
        expect(forward.report.ok).toBe(false);
        expect(forward.report.summary).toEqual({
          files: 1,
          newlyFailing: 1,
          newlyPassing: 0,
          newlyUnknown: 0,
          added: 1,
          removed: 0,
          changedCounterexample: 0,
          unchanged: 1,
          newErrorFailures: 1,
        });
        const failing = forward.report.files[0]!.checks.find(
          (entry) => entry.label === "label fits box",
        );
        expect(failing).toMatchObject({
          change: "newlyFailing",
          headIndex: 1,
          frameCommand: "motionir frame card.ts --check 1",
          after: {
            check: { source: { file: "card.ts" } },
          },
        });
        expect(failing!.summary).toContain("label fits box: now fails");
        expect(failing!.summary).toContain("active");

        const reverse = yield* Effect.gen(function* () {
          yield* run(["diff", "HEAD", "HEAD~1", "--json"]);
          return yield* printed(DiffOutput);
        }).pipe(Effect.provide(repoLayer));

        expect(reverse.ok).toBe(true);
        expect(reverse.summary).toMatchObject({
          newlyFailing: 0,
          newlyPassing: 1,
          removed: 1,
          unchanged: 1,
          newErrorFailures: 0,
        });
      }),
    ).pipe(Effect.provide(BunServices.layer), Effect.runPromise));
});
