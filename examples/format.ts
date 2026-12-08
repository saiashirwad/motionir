import type { Box, Interval } from "motionir/query";

const span = ({ from, to }: Interval): string =>
  `${from.toFixed(3)}–${to.toFixed(3)}`;

export const spans = (found: ReadonlyArray<Interval>): string =>
  found.length === 0 ? "never" : found.map(span).join(", ");

export const box = (found: Box | undefined): string =>
  found === undefined
    ? "none"
    : `[${found.min.map((n) => n.toFixed(1)).join(", ")}] to [${found.max.map((n) => n.toFixed(1)).join(", ")}]`;
