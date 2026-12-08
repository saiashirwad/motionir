import { BunServices } from "@effect/platform-bun";
import {
  cli,
  EmitOutput,
  FrameOutput,
  Git,
  ProveOutput,
  Renderer,
  type Sheet,
} from "@motionir/cli";
import { Prover, SceneLoader } from "@motionir/effect";
import { describe, expect, test } from "bun:test";
import {
  Console,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record,
  Ref,
  Runtime,
  Schema,
} from "effect";
import { Command } from "effect/cli";
import { TestConsole } from "effect/testing";

class Rendered extends Context.Service<
  Rendered,
  Ref.Ref<ReadonlyArray<Sheet>>
>()("@motionir/cli/test/Rendered") {
  static readonly layer = Layer.effect(
    Rendered,
    Ref.make<ReadonlyArray<Sheet>>([]),
  );
}

const png = new Uint8Array([137, 80, 78, 71]);

const RendererTest = Layer.effect(
  Renderer,
  Effect.gen(function* () {
    const rendered = yield* Rendered;
    return Renderer.of({
      render: (sheet) =>
        Effect.as(
          Ref.update(rendered, (sheets) => [...sheets, sheet]),
          png,
        ),
    });
  }),
).pipe(Layer.provideMerge(Rendered.layer));

const TestLayer = Layer.mergeAll(
  SceneLoader.layer,
  Prover.layer,
  RendererTest,
  Git.layer,
  TestConsole.layer,
).pipe(Layer.provideMerge(BunServices.layer));

const effect = <A, E>(
  name: string,
  body: Effect.Effect<A, E, Layer.Success<typeof TestLayer>>,
) => test(name, () => Effect.runPromise(Effect.provide(body, TestLayer)));

const run = Command.runWith(cli, { version: "0.0.0" });

const printed = <S extends Schema.Codec<any, any>>(schema: S) =>
  Effect.map(TestConsole.logLines, (lines) =>
    Schema.decodeUnknownSync(Schema.fromJsonString(schema))(lines.at(-1)),
  );

const toasts = "examples/bug-toast-overlap.ts";
const launch = "test/fixtures/launch.ts";
const springy = "packages/cli/test/fixtures/springy.ts";

describe("prove", () => {
  effect(
    "prints each check and a summary, and succeeds when all pass",
    Effect.gen(function* () {
      yield* run(["prove", launch]);
      const lines = (yield* TestConsole.logLines).map(String);
      expect(lines[0]).toStartWith("✓ 1 Wordmark is legible  (legible,");
      expect(lines.at(-1)).toMatch(
        /^test\/fixtures\/launch\.ts launch: \d+ passed, 0 failed, 0 unknown in \d+ ms$/,
      );
    }),
  );

  effect(
    "fails with ChecksFailed and says where, why and when a check fails",
    Effect.gen(function* () {
      const error = yield* Effect.flip(run(["prove", toasts]));
      expect(error).toMatchObject({ _tag: "ChecksFailed", failed: 3 });
      expect(String((yield* TestConsole.logLines)[0]).split("\n")).toEqual([
        expect.stringMatching(
          /^✗ 1 BUG: the two toasts never overlap, even when one arrives mid-flight  \(apart, [\d.]+ ms\)$/,
        ),
        "    at     examples/bug-toast-overlap.ts:146:3",
        "    why    transfer/surface overlaps syncing/surface",
        "    layer  transfer/surface at examples/bug-toast-overlap.ts:53:27",
        "    layer  syncing/surface at examples/bug-toast-overlap.ts:87:27",
        "    when   --param sync=shown --param upload=hidden --event upload=done@6 --at 6.25",
        "    fails  6.08s to 6.29s",
        "    see    motionir frame examples/bug-toast-overlap.ts --check 1",
      ]);
    }),
  );

  effect(
    "--json prints one document that decodes with ProveOutput",
    Effect.gen(function* () {
      yield* Effect.flip(run(["prove", toasts, "--json"]));
      expect(yield* TestConsole.logLines).toHaveLength(1);
      const report = yield* printed(ProveOutput);
      expect(report).toMatchObject({ ok: false, proved: false, file: toasts });
      expect(report.outcomes.map(({ outcome }) => outcome.status)).toEqual([
        "fail",
        "fail",
        "fail",
        "pass",
        "pass",
        "pass",
        "pass",
        "pass",
        "pass",
      ]);
      expect(report.outcomes[1]).toMatchObject({
        index: 2,
        outcome: {
          check: { source: { file: toasts, line: 150 } },
          counterexample: { trace: { params: { upload: "uploading" } } },
        },
        sources: { "transfer/label": { file: toasts } },
      });
    }),
  );

  effect(
    "says which obligation, limit and layers leave a check unknown",
    Effect.gen(function* () {
      const error = yield* Effect.flip(run(["prove", springy]));
      expect(error).toMatchObject({ _tag: "ChecksFailed", unknown: 1 });
      expect(String((yield* TestConsole.logLines)[0]).split("\n")).toEqual([
        expect.stringMatching(
          /^\? 1 dot stays on stage  \(onStage, [\d.]+ ms\)$/,
        ),
        "    at     packages/cli/test/fixtures/springy.ts:16:24",
        "    why    onStage(dot): 8 regions undecided past 2 overlapping transitions; 32 concrete traces held; loosest: dot.offset driven by side",
        "    cause  dot.offset driven by side",
        "    layer  dot at packages/cli/test/fixtures/springy.ts:10:5",
      ]);
    }),
  );

  effect(
    "--json carries the reason of an unknown check",
    Effect.gen(function* () {
      yield* Effect.flip(run(["prove", springy, "--json"]));
      const report = yield* printed(ProveOutput);
      expect(report).toMatchObject({ ok: false, proved: false });
      expect(report.outcomes[0]!.outcome).toMatchObject({
        status: "unknown",
        reason: {
          limit: "overlap",
          obligation: "onStage(dot)",
          undecided: 8,
          causes: [{ layer: "dot", property: "offset", param: "side" }],
        },
      });
    }),
  );

  effect(
    "a spent budget leaves checks unknown, which fails",
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        run(["prove", launch, "--budget", "0", "--json"]),
      );
      const report = yield* printed(ProveOutput);
      expect(error).toMatchObject({
        _tag: "ChecksFailed",
        failed: 0,
        unknown: report.outcomes.length,
      });
    }),
  );

  effect(
    "a missing file is a SceneLoadError with exit code 2, as JSON too",
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        run(["prove", "examples/nowhere.ts", "--json"]),
      );
      expect(error).toMatchObject({
        _tag: "SceneLoadError",
        [Runtime.errorExitCode]: 2,
      });
      expect(JSON.parse(String((yield* TestConsole.logLines)[0]))).toEqual({
        ok: false,
        error: {
          _tag: "SceneLoadError",
          file: "examples/nowhere.ts",
          message: "no such file",
        },
      });
      expect(String((yield* TestConsole.errorLines).at(-1))).toContain(
        "examples/nowhere.ts: no such file",
      );
    }),
  );

  effect(
    "a scene that fails to build is located in its own source",
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        run(["prove", "packages/cli/test/fixtures/twice.ts"]),
      );
      expect(error).toMatchObject({
        _tag: "SceneLoadError",
        message: "layers.dot: dot is declared twice",
        location: { file: "packages/cli/test/fixtures/twice.ts", line: 5 },
      });
    }),
  );
});

describe("frame", () => {
  effect(
    "renders one cell per --at with params and events applied, and writes the PNG",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const out = path.join(yield* fs.makeTempDirectoryScoped(), "a/strip.png");
      yield* run([
        "frame",
        toasts,
        "--at",
        "6",
        "--at",
        "6.2",
        "--param",
        "sync=shown",
        "--event",
        "upload=done@6",
        "--mark",
        "transfer/surface",
        "--out",
        out,
        "--json",
      ]);
      const [sheet] = yield* Ref.get(yield* Rendered);
      expect(sheet?.cells).toEqual([
        {
          label: "t=6s",
          trace: {
            time: 6,
            params: { sync: "shown" },
            events: [{ kind: "choose", at: 6, param: "upload", value: "done" }],
          },
          marks: ["transfer/surface"],
          box: [16, 16, 360, 300],
        },
        expect.objectContaining({ label: "t=6.2s", box: [392, 16, 360, 300] }),
      ]);
      expect(yield* fs.readFile(out)).toEqual(png);
      expect(yield* printed(FrameOutput)).toMatchObject({
        out,
        scale: 2,
        size: [768, 356],
        cells: sheet?.cells,
      });
    }).pipe(Effect.scoped),
  );

  effect(
    "--check draws the counterexample of a failing check with its layers marked",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const out = `${yield* fs.makeTempDirectoryScoped()}/frame.png`;
      yield* run(["frame", toasts, "--check", "1", "--out", out]);
      const [sheet] = yield* Ref.get(yield* Rendered);
      expect(sheet).toMatchObject({
        size: [360, 300],
        cells: [
          {
            trace: { time: 6.25, params: { sync: "shown", upload: "hidden" } },
            marks: ["transfer/surface", "syncing/surface"],
            box: [0, 0, 360, 300],
          },
        ],
      });
    }).pipe(Effect.scoped),
  );

  effect(
    "rejects values a param cannot take, naming what it can",
    Effect.gen(function* () {
      expect(
        yield* Effect.flip(run(["frame", toasts, "--param", "sync=maybe"])),
      ).toMatchObject({
        _tag: "InputError",
        message: "params.sync: maybe is not a value of sync (hidden | shown)",
        issues: [
          {
            path: "params.sync",
            message: "maybe is not a value of sync (hidden | shown)",
          },
        ],
      });
      expect(
        yield* Effect.flip(run(["frame", toasts, "--event", "volume=3@1"])),
      ).toMatchObject({
        _tag: "InputError",
        message:
          "events.0: unknown param volume; the params are upload, sync, theme",
      });
      expect(
        yield* Effect.flip(run(["frame", toasts, "--check", "4"])),
      ).toMatchObject({
        _tag: "InputError",
        message: "check 4 is pass: it has no counterexample to draw",
      });
      expect(yield* Ref.get(yield* Rendered)).toEqual([]);
    }),
  );
});

describe("sheet", () => {
  effect(
    "lays out moments, every other param value and each counterexample",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const out = `${yield* fs.makeTempDirectoryScoped()}/sheet.png`;
      yield* run(["sheet", toasts, "--moments", "2", "--out", out]);
      const [sheet] = yield* Ref.get(yield* Rendered);
      expect(sheet?.cells.map(({ label }) => label)).toEqual([
        "t=0s",
        "t=12s",
        "upload=uploading",
        "upload=done",
        "sync=shown",
        "theme=light",
        "✗ 1 BUG: the two toasts never overlap, even when one arrives mid-flight",
        "✗ 2 BUG: upload label stays inside its toast while the toast resizes",
        "✗ 3 BUG: the two spinner dots never run into each other while the toast is up",
      ]);
      expect(sheet?.size).toEqual([16 + 4 * 376, 16 + 3 * 340]);
    }).pipe(Effect.scoped),
  );
});

describe("emit", () => {
  effect(
    "writes each target and reports how features were handled",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const out = yield* fs.makeTempDirectoryScoped();
      yield* run(["emit", launch, "--out", out, "--preview", "--json"]);
      const report = yield* printed(EmitOutput);
      expect(report.ok).toBe(true);
      expect(report.outputs.map((each) => each.path)).toEqual([
        path.join(out, "launch.svg"),
        path.join(out, "launch.json"),
      ]);
      expect(
        yield* fs.readFileString(path.join(out, "launch.svg")),
      ).toStartWith("<svg");
      expect(
        JSON.parse(yield* fs.readFileString(path.join(out, "launch.json"))),
      ).toMatchObject({ nm: "launch", fr: 60 });
      expect(yield* fs.readFileString(path.join(out, "index.html"))).toContain(
        '<img src="./launch.svg" />',
      );
    }).pipe(Effect.scoped),
  );

  effect(
    "--strict fails with EmitError when a target drops a feature",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const out = yield* fs.makeTempDirectoryScoped();
      const slot = "packages/cli/test/fixtures/slot.ts";
      yield* run(["emit", slot, "--target", "svg", "--out", out]);
      expect(String((yield* TestConsole.logLines).at(-1))).toContain(
        "dropped  avatar layer.hole",
      );
      expect(
        yield* Effect.flip(
          run(["emit", slot, "--target", "svg", "--out", out, "--strict"]),
        ),
      ).toMatchObject({ _tag: "EmitError", target: "svg" });
    }).pipe(Effect.scoped),
  );
});

test("frames draw text with the bundled faces, not a fallback", () =>
  Effect.gen(function* () {
    const renderer = yield* Renderer;
    const { scene } = yield* (yield* SceneLoader).load(launch, Option.none());
    const shot = (ir: Sheet["ir"]) =>
      renderer.render({
        ir,
        scale: 1,
        size: ir.size,
        cells: [
          {
            label: "",
            trace: { time: 0, params: {}, events: [] },
            marks: [],
            box: [0, 0, ...ir.size],
          },
        ],
      });
    const unbundled = Record.map(scene.ir.layers, (layer) =>
      layer.kind === "text" ? { ...layer, font: "Unbundled" } : layer,
    );
    expect(yield* shot(scene.ir)).not.toEqual(
      yield* shot({ ...scene.ir, layers: unbundled }),
    );
  }).pipe(
    Effect.catchIf(
      ({ message }) => message.startsWith("no Chrome"),
      ({ message }) => Console.warn(message),
    ),
    Effect.provide(
      Layer.mergeAll(SceneLoader.layer, Renderer.layerChrome).pipe(
        Layer.provideMerge(BunServices.layer),
      ),
    ),
    Effect.runPromise,
  ));
