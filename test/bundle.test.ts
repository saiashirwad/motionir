import { expect, test } from "bun:test";
import { join } from "node:path";

test("the playground bundles for the browser", async () => {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, "../examples/playground/main.ts")],
    target: "browser",
    conditions: ["production"],
    minify: true,
  });
  const errors = result.logs.filter((log) => log.level === "error").map((log) => log.message);
  expect(errors).toEqual([]);
  expect(result.success).toBe(true);
  expect(result.outputs.length).toBe(1);
});
