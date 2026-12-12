import { expect, test } from "bun:test";
import { BunServices } from "@effect/platform-bun";
import { Effect, FileSystem, Schema } from "effect";
import { evalPlayer } from "../support/chrome.ts";

test("find off-subject motion during totality", async () => {
  const built = await Bun.build({
    entrypoints: [new URL("./competition.ts", import.meta.url).pathname],
    target: "browser",
    format: "iife",
    define: { "import.meta.url": JSON.stringify(import.meta.url) },
    minify: true,
  });
  const source = await built.outputs[0]!.text();
  const sample = Schema.Struct({
    t: Schema.Number,
    bird: Schema.Number,
    energy: Schema.Number,
    x: Schema.Int,
    y: Schema.Int,
  });
  const { rows, png, identical } = await evalPlayer(
    Schema.Struct({
      identical: Schema.Boolean,
      rows: Schema.Array(
        Schema.Struct({
          name: Schema.String,
          aligned: sample,
          shifted: sample,
        }),
      ),
      png: Schema.Uint8ArrayFromBase64,
    }),
    `${source}\nreturn window.competition`,
  );
  await Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory("out/critique", { recursive: true });
    yield* fs.writeFile("out/critique/competition.png", png);
  }).pipe(Effect.provide(BunServices.layer), Effect.runPromise);
  expect(identical).toBe(true);
  for (const phase of ["aligned", "shifted"] as const) {
    const peaks = rows.map((row) => ({ name: row.name, ...row[phase] }));
    console.log(phase);
    console.table(peaks);
    const [original, crossing, held] = peaks;
    expect(crossing!.energy).toBeGreaterThan(
      Math.max(original!.energy, held!.energy),
    );
    expect(crossing!.y).toBeLessThan(90);
    expect(crossing!.x).toBeGreaterThan(320);
    expect(Math.abs(crossing!.t - 6)).toBeLessThan(0.1);
  }
}, 30000);
