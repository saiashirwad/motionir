import { expect, test } from "bun:test";
import { Schema } from "effect";
import { evalPlayer } from "../support/chrome.ts";

test("rank poses by low foreground separation", async () => {
  const built = await Bun.build({
    entrypoints: [new URL("./silhouette.ts", import.meta.url).pathname],
    target: "browser",
    format: "iife",
    define: { "import.meta.url": JSON.stringify(import.meta.url) },
    minify: true,
  });
  const source = await built.outputs[0]!.text();
  const review = Schema.Struct({
    selected: Schema.Array(
      Schema.Struct({ time: Schema.Number, fraction: Schema.Number }),
    ),
    median: Schema.Number,
  });
  const result = await evalPlayer(
    Schema.Struct({ fade: review, sweep: review, directed: review }),
    `${source}
return window.silhouetteReview`,
  );
  for (const [version, { selected, median }] of Object.entries(result)) {
    console.log(version, "median", median);
    console.table(selected);
    expect(selected).toHaveLength(5);
  }
  expect(result.sweep.selected[0]!.fraction).toBeLessThan(
    result.fade.selected[0]!.fraction,
  );
}, 30000);
