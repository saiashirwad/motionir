import { BunServices } from "@effect/platform-bun";
import { Prover, SceneLoader } from "@motionir/effect";
import { sceneModule } from "@motionir/effect/schema";
import { describe, expect, test } from "bun:test";
import { Effect, FileSystem, Layer, Option, Path, Stream } from "effect";
import { TestClock } from "effect/testing";
import { launch, launchChecks } from "../../../test/fixtures/launch.ts";

const effect = <A, E>(
  name: string,
  body: Effect.Effect<
    A,
    E,
    SceneLoader | Prover | FileSystem.FileSystem | Path.Path
  >,
) =>
  test(name, () =>
    Effect.runPromise(
      Effect.provide(
        body,
        Layer.mergeAll(SceneLoader.layer, Prover.layer, TestClock.layer()).pipe(
          Layer.provideMerge(BunServices.layer),
        ),
      ),
    ),
  );

describe("Prover", () => {
  effect(
    "times each check and stops it at its deadline, both on the Clock",
    Effect.gen(function* () {
      const prover = yield* Prover;
      const proved = yield* Stream.runCollect(
        prover.outcomes(launch, launchChecks, "1 second"),
      );
      expect(proved.map(({ outcome, ms }) => [outcome.status, ms])).toEqual(
        launchChecks.map(() => ["pass", 0]),
      );
      const stopped = yield* Stream.runCollect(
        prover.outcomes(launch, launchChecks, 0),
      );
      for (const { outcome } of stopped)
        expect(outcome).toMatchObject({
          status: "unknown",
          reason: { limit: "stopped", regions: 0 },
        });
    }),
  );
});

describe("sceneModule", () => {
  test("finds every scene and every check among a module's exports", () => {
    const { scenes, checks } = sceneModule({
      launch,
      launchChecks,
      more: launchChecks.slice(0, 1),
      size: 3,
      empty: [],
    });
    expect(Object.keys(scenes)).toEqual(["launch"]);
    expect(checks).toEqual([...launchChecks, launchChecks[0]!]);
  });
});

describe("SceneLoader", () => {
  effect(
    "imports a module afresh when it changes",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const loader = yield* SceneLoader;
      const file = path.join(yield* fs.makeTempDirectoryScoped(), "scene.ts");
      const sceneOf = (duration: number) =>
        `export const card = ${JSON.stringify({
          ir: {
            size: [10, 10],
            duration,
            root: "root",
            layers: { root: { kind: "group", children: [] } },
            bindings: {},
            clocks: {},
            params: {},
          },
          refs: {},
          sources: {},
        })};\n`;
      yield* fs.writeFileString(file, "export const size = 3;\n");
      expect(
        yield* Effect.flip(loader.load(file, Option.none())),
      ).toMatchObject({
        _tag: "SceneLoadError",
        message: "exports no scene; export the result of scene()",
      });
      for (const duration of [1, 2]) {
        yield* fs.writeFileString(file, sceneOf(duration));
        yield* fs.utimes(file, duration, duration);
        const loaded = yield* loader.load(file, Option.none());
        expect([loaded.name, loaded.scene.ir.duration]).toEqual([
          "card",
          duration,
        ]);
      }
    }).pipe(Effect.scoped),
  );
});
