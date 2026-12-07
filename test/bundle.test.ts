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
  const errors = result.logs.filter((log) => log.level === "error").map((log) => log.message);
  expect(errors).toEqual([]);
  expect(result.success).toBe(true);
  expect(result.outputs.length).toBe(1);
  return result.outputs[0]!.text();
};

describe("entrypoints bundle for the browser", () => {
  for (const entry of ["src/index.ts", "src/expr.ts", "src/query.ts", "src/prove.ts", "src/canvas.ts", "src/schema.ts", "examples/playground/main.ts"]) {
    test(entry, async () => {
      expect((await bundle(entry)).length).toBeGreaterThan(0);
    });
  }
});

describe("effect stays out of the core bundles", () => {
  test("the schema bundle carries effect", async () => {
    const text = await bundle("src/schema.ts");
    expect(text).toContain("SchemaAST");
  });

  for (const entry of ["src/index.ts", "src/expr.ts", "src/query.ts", "src/prove.ts", "src/canvas.ts"]) {
    test(entry, async () => {
      const text = await bundle(entry);
      expect(text).not.toContain("SchemaAST");
      expect(text).not.toContain("effect/");
    });
  }
});
