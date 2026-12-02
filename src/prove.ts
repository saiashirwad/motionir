import { curve, properties } from "./evaluate.ts";
import type { Event, Id, Subject, Trace } from "./model.ts";
import { boundsAt, intersects, opacityAt, type Box } from "./space.ts";
import { inputsOf } from "./tables.ts";
import type { Checked } from "./validate.ts";

export interface Interval {
  readonly from: number;
  readonly to: number;
}

export type Claim =
  | { readonly kind: "within"; readonly node: Id; readonly property: "opacity" | "rotate"; readonly min: number; readonly max: number }
  | { readonly kind: "apart"; readonly a: Id; readonly b: Id }
  | { readonly kind: "on-stage"; readonly node: Id };

export type Proof =
  | { readonly kind: "holds"; readonly exact: boolean }
  | { readonly kind: "fails"; readonly at: Subject; readonly trace: Trace; readonly during: ReadonlyArray<Interval>; readonly message: string };

const subdivisions = 8;
const precision = 1e-3;

export function scenarios(motion: Checked): ReadonlyArray<ReadonlyArray<Event>> {
  return Object.entries(inputsOf(motion)).reduce<ReadonlyArray<ReadonlyArray<Event>>>(
    (all, [input, found]) => {
      const options: ReadonlyArray<ReadonlyArray<Event>> =
        found.kind === "choice"
          ? [[], ...Object.keys(found.values).filter((v) => v !== found.initial).map((value): Event[] => [{ kind: "choose", at: 0, input, value }])]
          : [[], ...[found.min, found.max].map((value): Event[] => [{ kind: "set", at: 0, input, value }])];
      return all.flatMap((events) => options.map((more) => [...events, ...more]));
    },
    [[]],
  );
}

export function moments(motion: Checked): ReadonlyArray<number> {
  const end = motion.kind === "still" ? 0 : motion.duration;
  const marks = new Set([0, end]);
  for (const node of Object.keys(motion.nodes)) {
    for (const property of properties) {
      const found = curve(motion, node, property);
      if (found.kind === "track" && found.driver.kind === "time") for (const piece of found.pieces) marks.add(piece.from).add(piece.to);
    }
  }
  for (const input of Object.values(inputsOf(motion))) {
    if (input.kind === "choice") for (const choice of Object.values(input.values)) marks.add(Math.min(end, choice.transition));
  }
  const sorted = [...marks].filter((t) => t >= 0 && t <= end).sort((a, b) => a - b);
  return sorted.flatMap((t, i) => {
    const next = sorted[i + 1];
    return next === undefined ? [t] : Array.from({ length: subdivisions }, (_, k) => t + ((next - t) * k) / subdivisions);
  });
}

export function when(motion: Checked, holds: (trace: Trace) => boolean, events: ReadonlyArray<Event> = []): ReadonlyArray<Interval> {
  const at = (time: number) => holds({ time, events });
  const times = moments(motion);
  const edge = (a: number, b: number) => {
    const truth = at(a);
    while (b - a > precision) {
      const middle = (a + b) / 2;
      if (at(middle) === truth) a = middle;
      else b = middle;
    }
    return b;
  };
  const intervals: Interval[] = [];
  let open: number | undefined = at(times[0] ?? 0) ? (times[0] ?? 0) : undefined;
  for (const [i, t] of times.entries()) {
    const next = times[i + 1];
    if (next === undefined) break;
    if (at(t) === at(next)) continue;
    const change = edge(t, next);
    if (open === undefined) open = change;
    else {
      intervals.push({ from: open, to: change });
      open = undefined;
    }
  }
  if (open !== undefined) intervals.push({ from: open, to: times.at(-1) ?? 0 });
  return intervals;
}

export function visible(motion: Checked, node: Id, events: ReadonlyArray<Event> = []): ReadonlyArray<Interval> {
  const stage: Box = { min: [0, 0], max: motion.size };
  return when(
    motion,
    (trace) => {
      const box = boundsAt(motion, node, trace);
      return opacityAt(motion, node, trace) > 0 && box !== undefined && intersects(box, stage);
    },
    events,
  );
}

export function overlaps(motion: Checked, a: Id, b: Id, events: ReadonlyArray<Event> = []): ReadonlyArray<Interval> {
  return when(
    motion,
    (trace) => {
      const boxA = boundsAt(motion, a, trace);
      const boxB = boundsAt(motion, b, trace);
      return boxA !== undefined && boxB !== undefined && intersects(boxA, boxB) && opacityAt(motion, a, trace) > 0 && opacityAt(motion, b, trace) > 0;
    },
    events,
  );
}

export function prove(motion: Checked, claim: Claim): Proof {
  switch (claim.kind) {
    case "within":
      return within(motion, claim);
    case "apart":
      return everywhere(motion, { kind: "node", node: claim.a }, (events) => overlaps(motion, claim.a, claim.b, events), `${claim.a} overlaps ${claim.b}`);
    case "on-stage": {
      const stage: Box = { min: [0, 0], max: motion.size };
      const inside = (box: Box) => box.min[0] >= 0 && box.min[1] >= 0 && box.max[0] <= stage.max[0] && box.max[1] <= stage.max[1];
      return everywhere(
        motion,
        { kind: "node", node: claim.node },
        (events) =>
          when(
            motion,
            (trace) => {
              const box = boundsAt(motion, claim.node, trace);
              return box !== undefined && opacityAt(motion, claim.node, trace) > 0 && intersects(box, stage) && !inside(box);
            },
            events,
          ),
        `${claim.node} is cut off by the stage edge`,
      );
    }
  }
}

function everywhere(motion: Checked, at: Subject, failing: (events: ReadonlyArray<Event>) => ReadonlyArray<Interval>, message: string): Proof {
  for (const events of scenarios(motion)) {
    const during = failing(events);
    const first = during[0];
    if (first !== undefined) {
      return { kind: "fails", at, trace: { time: (first.from + first.to) / 2, events }, during, message };
    }
  }
  return { kind: "holds", exact: false };
}

function within(motion: Checked, claim: Extract<Claim, { kind: "within" }>): Proof {
  const found = curve(motion, claim.node, claim.property);
  const at: Subject = { kind: "property", node: claim.node, property: claim.property };
  const outside = (value: number) => value < claim.min || value > claim.max;
  const fail = (trace: Trace, value: number): Proof => ({
    kind: "fails",
    at,
    trace,
    during: trace.events.length === 0 ? [{ from: trace.time, to: trace.time }] : [],
    message: `${claim.node}.${claim.property} reaches ${Number(value.toFixed(3))}, outside ${claim.min}–${claim.max}`,
  });
  switch (found.kind) {
    case "rest":
      return outside(found.value) ? fail({ time: 0, events: [] }, found.value) : { kind: "holds", exact: true };
    case "choice": {
      const input = inputsOf(motion)[found.input];
      for (const [value, v] of Object.entries(found.values)) {
        if (!outside(v)) continue;
        const transition = input?.kind === "choice" ? (input.values[value]?.transition ?? 0) : 0;
        return fail({ time: transition, events: [{ kind: "choose", at: 0, input: found.input, value }] }, v);
      }
      return { kind: "holds", exact: true };
    }
    case "track": {
      for (const piece of found.pieces) {
        for (const [x, v] of [[piece.from, piece.start], [piece.to, piece.end]] as const) {
          if (!outside(v)) continue;
          return fail(
            found.driver.kind === "time" ? { time: x, events: [] } : { time: 0, events: [{ kind: "set", at: 0, input: found.driver.input, value: x }] },
            v,
          );
        }
      }
      return { kind: "holds", exact: found.exact };
    }
  }
}
