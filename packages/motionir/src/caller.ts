import type { Location } from "./ir.ts";

const srcDir = new URL(".", import.meta.url).pathname;

export function caller(): Location {
  const frames = (new Error().stack ?? "").split("\n").slice(1);
  const found = frames
    .map((line) => line.match(/\(?([^()\s]+):(\d+):(\d+)\)?$/))
    .find(
      (match) =>
        match !== null &&
        match[1]!.includes("/") &&
        !match[1]!.includes(srcDir),
    );
  return found === null || found === undefined
    ? { file: "unknown", line: 0, column: 0 }
    : {
        file: found[1]!.replace(/^file:\/\//, ""),
        line: Number(found[2]),
        column: Number(found[3]),
      };
}
