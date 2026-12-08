import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sourceMapOf } from "../examples/playground/source-map.ts";

test("the generated source map matches the demos", () => {
  const stored = JSON.parse(
    readFileSync(
      join(import.meta.dir, "..", "examples", "playground", "sources.json"),
      "utf8",
    ),
  );
  expect(stored).toEqual(sourceMapOf());
});
