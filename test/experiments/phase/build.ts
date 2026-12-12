import { BunServices } from "@effect/platform-bun";
import { Effect, FileSystem } from "effect";

const built = await Bun.build({
  entrypoints: [new URL("./player.ts", import.meta.url).pathname],
  target: "browser",
  format: "iife",
  minify: true,
  define: { "import.meta.url": "document.baseURI" },
});
const script = await built.outputs[0]!.text();
await Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const html = yield* fs.readFileString("test/experiments/phase/index.html");
  const fonts = "packages/motionir/fonts";
  const license = yield* fs.readFileString(fonts + "/Inter-OFL.txt");
  const faces: string[] = [];
  for (const weight of [600, 700]) {
    const bytes = yield* fs.readFile(fonts + "/Inter-" + weight + ".ttf");
    faces.push(
      `@font-face{font-family:Inter;font-weight:${weight};src:url(data:font/ttf;base64,${bytes.toBase64()})}`,
    );
  }
  yield* fs.makeDirectory("out/phase", { recursive: true });
  yield* fs.writeFileString(
    "out/phase/Phase-Shift.html",
    html
      .replace(
        "<style>",
        () => `<template>${license}</template><style>${faces.join("")}`,
      )
      .replace(
        '<script type="module" src="./player.ts"></script>',
        () => "<script>" + script + "</script>",
      ),
  );
}).pipe(Effect.provide(BunServices.layer), Effect.runPromise);
