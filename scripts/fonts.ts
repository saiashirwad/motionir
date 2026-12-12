import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Effect, FileSystem, Path } from "effect";
import { parseFace } from "motionir/fonts";

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const motionir = path.join(import.meta.dir, "../packages/motionir");
  const files = (yield* fs.readDirectory(path.join(motionir, "fonts"))).sort();

  const generate = Effect.fn("generate")(function* (
    module: string,
    name: string,
    prefix: string,
  ) {
    const matched = files.filter(
      (file) => file.startsWith(prefix) && file.endsWith(".ttf"),
    );
    const faces = yield* Effect.forEach(matched, (file) =>
      fs
        .readFile(path.join(motionir, "fonts", file))
        .pipe(Effect.map(parseFace)),
    );
    const lines = faces.map((face) => `  ${JSON.stringify(face)},\n`).join("");
    yield* fs.writeFileString(
      path.join(motionir, "src/fonts", `${module}.ts`),
      `import type { Face } from "../font.ts";\n\nexport const ${name}: ReadonlyArray<Face> = [\n${lines}];\n`,
    );

    return faces.map(({ family, weight }) => ({ family, weight }));
  });

  const catalog = [
    ...(yield* generate("inter", "inter", "Inter-")),
    ...(yield* generate("noto-sans-jp", "notoSansJP", "NotoSansJP-")),
  ];
  const catalogLines = catalog
    .map((entry) => `  ${JSON.stringify(entry)},\n`)
    .join("");
  yield* fs.writeFileString(
    path.join(motionir, "src/fonts/catalog.ts"),
    `export interface FontSpec {\n  readonly family: string;\n  readonly weight: number;\n}\n\nexport const bundledFaces: ReadonlyArray<FontSpec> = [\n${catalogLines}];\n`,
  );
});

program.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain);
