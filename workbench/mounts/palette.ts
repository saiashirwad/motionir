import { colorsOf } from "../checks.ts";

export const palette = () =>
  colorsOf((name) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
  );
