import { Schema } from "effect";
import { evalPlayer } from "../support/chrome.ts";
import type { Lighting } from "./lighting.ts";

export async function review(
  edit: Lighting,
  width: number,
  times: readonly number[],
) {
  const built = await Bun.build({
    entrypoints: [new URL("./lighting-browser.ts", import.meta.url).pathname],
    target: "browser",
    format: "iife",
    define: { "import.meta.url": JSON.stringify(import.meta.url) },
    minify: true,
  });
  const source = await built.outputs[0]!.text();
  return evalPlayer(
    Schema.Struct({
      rows: Schema.Array(
        Schema.Struct({ t: Schema.Number, fraction: Schema.Number }),
      ),
      png: Schema.Uint8ArrayFromBase64,
    }),
    source +
      "\nreturn window.lightingReview(" +
      JSON.stringify(edit) +
      "," +
      width +
      "," +
      JSON.stringify(times) +
      ")",
  );
}
