import { test } from "bun:test";
import { BunServices } from "@effect/platform-bun";
import { Effect, FileSystem, Schema } from "effect";
import { review } from "./lighting-run.ts";
test("show lighting feedback", async () => {
  const [mode, ...args] = (
    Bun.env.LIGHTING ?? "frames 2.15 4.55 .14 .24"
  ).split(" ");
  const edit = Schema.decodeUnknownSync(
    Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number]),
  )(args.map(Number));
  if (mode !== "frames" && mode !== "feedback")
    throw new Error("Choose frames or feedback");
  const times = [1.3, 4.5].flatMap((start) =>
    Array.from({ length: 12 }, (_, i) => start + i * 0.12),
  );
  const { png } = await review(edit, 480, times);
  await Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory("out/lighting", { recursive: true });
    yield* fs.writeFile("out/lighting/" + mode + ".png", png);
  }).pipe(Effect.provide(BunServices.layer), Effect.runPromise);
  if (mode === "feedback") {
    const { rows } = await review(
      edit,
      320,
      [1.25, 4.45].flatMap((start) =>
        Array.from({ length: 33 }, (_, i) => start + i * 0.05),
      ),
    );
    console.table(
      rows.map((r) => ({
        time: r.t.toFixed(2),
        weakPercent: (100 * r.fraction).toFixed(1),
      })),
    );
  }
}, 15000);
