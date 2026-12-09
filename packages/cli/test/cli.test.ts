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

const diagram = "examples/bug-diagram-overlap.ts";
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
      const error = yield* Effect.flip(run(["prove", diagram]));
      expect(error).toMatchObject({ _tag: "ChecksFailed", failed: 2 });
      expect(String((yield* TestConsole.logLines)[0]).split("\n")).toEqual([
        expect.stringMatching(
          /^✗ 1 BUG: packet badge never overlaps callout box  \(apart, [\d.]+ ms\)$/,
        ),
        "    at     examples/bug-diagram-overlap.ts:138:3",
        "    why    packet overlaps callout/box",
        "    layer  callout/box at examples/bug-diagram-overlap.ts:98:21",
        "    layer  packet at examples/bug-diagram-overlap.ts:113:22",
        "    when   --at 2",
        "    fails  1s to 3s",
        "    see    motionir frame examples/bug-diagram-overlap.ts --check 1",
      ]);
    }),
  );

  effect(
    "--json prints one document that decodes with ProveOutput",
    Effect.gen(function* () {
      yield* Effect.flip(run(["prove", diagram, "--json"]));
      expect(yield* TestConsole.logLines).toHaveLength(1);
      const report = yield* printed(ProveOutput);
      expect(report).toMatchObject({ ok: false, proved: false, file: diagram });
      expect(report.outcomes.map(({ outcome }) => outcome.status)).toEqual([
        "fail",
        "fail",
        "pass",
        "pass",
        "pass",
        "pass",
      ]);
      expect(report.outcomes[1]).toMatchObject({
        index: 2,
        outcome: {
          check: { source: { file: diagram, line: 142 } },
          counterexample: { trace: { params: { density: "verbose" } } },
        },
        sources: { "worker/label": { file: diagram } },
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
        diagram,
        "--at",
        "1",
        "--at",
        "2",
        "--param",
        "theme=light",
        "--event",
        "density=verbose@1",
        "--mark",
        "worker/box",
        "--out",
        out,
        "--json",
      ]);
      const [sheet] = yield* Ref.get(yield* Rendered);
      expect(sheet?.cells).toEqual([
        {
          label: "t=1s",
          trace: {
            time: 1,
            params: { theme: "light" },
            events: [
              { kind: "choose", at: 1, param: "density", value: "verbose" },
            ],
          },
          marks: ["worker/box"],
          box: [16, 16, 520, 260],
        },
        expect.objectContaining({ label: "t=2s", box: [552, 16, 520, 260] }),
      ]);
      expect(yield* fs.readFile(out)).toEqual(png);
      expect(yield* printed(FrameOutput)).toMatchObject({
        out,
        scale: 2,
        size: [1088, 316],
        cells: sheet?.cells,
      });
    }).pipe(Effect.scoped),
  );

  effect(
    "--check draws the counterexample of a failing check with its layers marked",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const out = `${yield* fs.makeTempDirectoryScoped()}/frame.png`;
      yield* run(["frame", diagram, "--check", "1", "--out", out]);
      const [sheet] = yield* Ref.get(yield* Rendered);
      expect(sheet).toMatchObject({
        size: [520, 260],
        cells: [
          {
            trace: { time: 2 },
            marks: ["packet", "callout/box"],
            box: [0, 0, 520, 260],
          },
        ],
      });
    }).pipe(Effect.scoped),
  );

  effect(
    "rejects values a param cannot take, naming what it can",
    Effect.gen(function* () {
      expect(
        yield* Effect.flip(run(["frame", diagram, "--param", "theme=maybe"])),
      ).toMatchObject({
        _tag: "InputError",
        message: "params.theme: maybe is not a value of theme (dark | light)",
        issues: [
          {
            path: "params.theme",
            message: "maybe is not a value of theme (dark | light)",
          },
        ],
      });
      expect(
        yield* Effect.flip(run(["frame", diagram, "--event", "volume=3@1"])),
      ).toMatchObject({
        _tag: "InputError",
        message:
          "events.0: unknown param volume; the params are theme, density",
      });
      expect(
        yield* Effect.flip(run(["frame", diagram, "--check", "4"])),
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
      yield* run(["sheet", diagram, "--moments", "2", "--out", out]);
      const [sheet] = yield* Ref.get(yield* Rendered);
      expect(sheet?.cells.map(({ label }) => label)).toEqual([
        "t=0s",
        "t=4s",
        "theme=light",
        "density=verbose",
        "✗ 1 BUG: packet badge never overlaps callout box",
        "✗ 2 BUG: worker label fits inside worker box",
      ]);
      expect(sheet?.size).toEqual([16 + 4 * 536, 16 + 2 * 300]);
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
