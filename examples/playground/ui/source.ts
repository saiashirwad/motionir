import type { Location } from "motionir";

export const sourceText = (location: Location | undefined): string | null =>
  location === undefined || location.file === "unknown"
    ? null
    : `${location.file}:${location.line}:${location.column}`;

export const sourceLabel = (location: Location | undefined): string =>
  sourceText(location) ?? "no source location";
