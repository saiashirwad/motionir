import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

const bundle = async (entry: string) => {
  const result = await Bun.build({
    entrypoints: [join(root, entry)],
    target: "browser",
    conditions: ["production"],
    minify: false,
  });
  const errors = result.logs
    .filter((log) => log.level === "error")
    .map((log) => log.message);
  expect(errors).toEqual([]);
  expect(result.success).toBe(true);
  expect(result.outputs.length).toBe(1);
  return result.outputs[0]!.text();
};

const coreEntries = [
  "packages/motionir/src/index.ts",
  "packages/motionir/src/data.ts",
  "packages/motionir/src/expr.ts",
  "packages/motionir/src/query.ts",
  "packages/motionir/src/check.ts",
  "packages/motionir/src/canvas.ts",
  "packages/motionir/src/target.ts",
  "packages/motionir/src/fonts.ts",
  "packages/svg/src/index.ts",
  "packages/lottie/src/index.ts",
  "packages/player/src/index.ts",
] as const;

describe("entrypoints bundle for the browser", () => {
  for (const entry of [
    ...coreEntries,
    "packages/effect/src/schema.ts",
    "workbench/main.ts",
  ]) {
    test(entry, async () => {
      expect((await bundle(entry)).length).toBeGreaterThan(0);
    });
  }
});

describe("effect stays out of the core and target bundles", () => {
  test("the schema bundle carries effect", async () => {
    const text = await bundle("packages/effect/src/schema.ts");
    expect(text).toContain("SchemaAST");
  });

  for (const entry of coreEntries) {
    test(entry, async () => {
      const text = await bundle(entry);
      expect(text).not.toContain("SchemaAST");
      expect(text).not.toContain("effect/");
    });
  }
});

describe("@motionir/player bundle size budget", () => {
  test("stays under 50 KB minified and 20 KB gzipped without effect or font metric tables", async () => {
    const result = await Bun.build({
      entrypoints: [join(root, "packages/player/src/index.ts")],
      target: "browser",
      conditions: ["production"],
      minify: true,
    });
    expect(result.success).toBe(true);
    const text = await result.outputs[0]!.text();
    const bytes = new TextEncoder().encode(text).byteLength;
    const gzipBytes = Bun.gzipSync(text).byteLength;
    expect(text).not.toContain("SchemaAST");
    expect(text).not.toContain("effect/");
    expect(bytes).toBeLessThan(50 * 1024);
    expect(gzipBytes).toBeLessThan(20 * 1024);
  });
});
