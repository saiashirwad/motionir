import { horizon, moments, type Base } from "./evaluate.ts";
import { frameOf } from "./frame.ts";
import type { Frame, Interval } from "./types.ts";
import type { SceneIR } from "./ir.ts";

const subdivisions = 8;
const precision = 1e-4;

export function sweep(ir: SceneIR, base: Base, holds: (frame: Frame) => boolean, until?: number): ReadonlyArray<Interval> {
  const end = until ?? horizon(ir, base.events);
  const marks = moments(ir, base, end);
  const times = marks.flatMap((mark, i) => {
    const next = marks[i + 1];
    return next === undefined ? [mark] : Array.from({ length: subdivisions }, (_, k) => mark + ((next - mark) * k) / subdivisions);
  });
  const at = (time: number) => holds(frameOf(ir, { ...base, time }));
  const truth = times.map(at);
  const edge = (from: number, to: number, before: boolean) => {
    let low = from;
    let high = to;
    while (high - low > precision) {
      const middle = (low + high) / 2;
      if (at(middle) === before) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  };
  const found: Interval[] = [];
  let open: number | undefined = truth[0] === true ? times[0] : undefined;
  for (const [i, time] of times.entries()) {
    const next = times[i + 1];
    if (next === undefined || truth[i] === truth[i + 1]) continue;
    const change = edge(time, next, truth[i] === true);
    if (open === undefined) open = change;
    else {
      found.push({ from: open, to: change });
      open = undefined;
    }
  }
  if (open !== undefined) found.push({ from: open, to: times.at(-1) ?? open });
  return found;
}
