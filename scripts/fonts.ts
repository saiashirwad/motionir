import { readdirSync } from "node:fs";
import { join } from "node:path";
import { parseFace } from "motionir/fonts";

const motionir = join(import.meta.dir, "../packages/motionir");
const files = readdirSync(join(motionir, "fonts")).sort();

const generate = async (module: string, name: string, prefix: string) => {
  const faces = await Promise.all(
    files
      .filter((file) => file.startsWith(prefix) && file.endsWith(".ttf"))
      .map(async (file) =>
        parseFace(await Bun.file(join(motionir, "fonts", file)).bytes()),
      ),
  );
  const lines = faces.map((face) => `  ${JSON.stringify(face)},\n`).join("");
  await Bun.write(
    join(motionir, "src/fonts", `${module}.ts`),
    `import type { Face } from "../font.ts";\n\nexport const ${name}: ReadonlyArray<Face> = [\n${lines}];\n`,
  );
  return faces.map(({ family, weight }) => ({ family, weight }));
};

const catalog = [
  ...(await generate("inter", "inter", "Inter-")),
  ...(await generate("noto-sans-jp", "notoSansJP", "NotoSansJP-")),
];
const catalogLines = catalog
  .map((entry) => `  ${JSON.stringify(entry)},\n`)
  .join("");
await Bun.write(
  join(motionir, "src/fonts/catalog.ts"),
  `export interface FontSpec {\n  readonly family: string;\n  readonly weight: number;\n}\n\nexport const bundledFaces: ReadonlyArray<FontSpec> = [\n${catalogLines}];\n`,
);
