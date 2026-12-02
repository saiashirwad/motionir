import type { Location } from "../../../src/build.ts";

export const sourceText = (location: Location | undefined): string | null =>
  location === undefined || location.file === "unknown" ? null : `${location.file}:${location.line}:${location.column}`;

export const sourceLabel = (location: Location | undefined): string => {
  const text = sourceText(location);
  if (text === null) return "no source location";
  const marker = text.lastIndexOf("/examples/");
  return marker < 0 ? text : text.slice(marker + 1);
};
