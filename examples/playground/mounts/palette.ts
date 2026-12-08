import { colorsOf } from "../proofs.ts";

export const palette = () =>
  colorsOf((name) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
  );
