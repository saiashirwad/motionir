import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { sourceMapOf } from "../examples/playground/source-map.ts";

writeFileSync(
  join(import.meta.dir, "..", "examples", "playground", "sources.json"),
  `${JSON.stringify(sourceMapOf(), null, 2)}\n`,
);
