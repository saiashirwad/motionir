import { expect, test } from "bun:test";
import { BunServices } from "@effect/platform-bun";
import { Effect, FileSystem, Schema } from "effect";
import { evalPlayer } from "../support/chrome.ts";

test("inspect the swallow's eye during the light wipe", async () => {
  const built = await Bun.build({
    entrypoints: [new URL("./detail.ts", import.meta.url).pathname],
    target: "browser",
    format: "iife",
    define: { "import.meta.url": JSON.stringify(import.meta.url) },
    minify: true,
  });
  const source = await built.outputs[0]!.text();
  const { rows, png } = await evalPlayer(
    Schema.Struct({
      rows: Schema.Array(
        Schema.Struct({
          duration: Schema.Number,
          phase: Schema.Number,
          scale: Schema.Number,
          start: Schema.Number,
          end: Schema.Number,
          t: Schema.Number,
          original: Schema.Number,
          edited: Schema.Number,
          late: Schema.Number,
        }),
      ),
      png: Schema.Uint8ArrayFromBase64,
    }),
    `${source}\nreturn window.detail`,
  );
  await Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory("out/critique", { recursive: true });
    yield* fs.writeFile("out/critique/detail.png", png);
  }).pipe(Effect.provide(BunServices.layer), Effect.runPromise);
  console.table(rows);
  expect(rows).toHaveLength(8);
  for (const row of rows) {
    expect(row.late).toBeLessThan(5);
    expect(Math.abs(row.t - row.start)).toBeLessThan(0.06);
    expect(row.original).toBeGreaterThan(row.late);
    expect(row.edited).toBeGreaterThan(row.original * 2);
  }
}, 30000);
