import { clockPieces, curve, properties } from "./evaluate.ts";
import type { Context, Finding, Rule } from "./lint.ts";
import type { Event, Id, InputId, Subject, Trace } from "./model.ts";
import { ancestors, boundsAt, intersects, opacityAt, type Box } from "./space.ts";
import { inputsOf, ownerOf } from "./tables.ts";
import type { Checked } from "./validate.ts";

export interface Interval {
  readonly from: number;
  readonly to: number;
}

const subdivisions = 8;
const precision = 1e-3;

export function influences(motion: Checked, nodes: ReadonlyArray<Id>): ReadonlySet<InputId> {
  const family = new Set<Id>();
  const down = (id: Id) => {
    family.add(id);
    const node = motion.nodes[id];
    if (node?.kind === "group") node.children.forEach(down);
  };
  for (const node of nodes) {
    down(node);
    for (const above of ancestors(motion, node)) family.add(above);
  }
  const inputs = new Set<InputId>();
  for (const id of family) {
    for (const property of properties) {
      const owner = ownerOf(motion, id, property);
      if (owner.kind === "choice") inputs.add(owner.input);
      if (owner.kind === "track") {
        const { driver } = clockPieces(motion, owner.track.clock);
        if (driver.kind === "range") inputs.add(driver.input);
      }
    }
  }
  return inputs;
}

export function scenarios(motion: Checked, relevant: ReadonlySet<InputId> = new Set(Object.keys(inputsOf(motion)))): ReadonlyArray<ReadonlyArray<Event>> {
  return Object.entries(inputsOf(motion)).filter(([input]) => relevant.has(input)).reduce<ReadonlyArray<ReadonlyArray<Event>>>(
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

const stage = (motion: Checked): Box => ({ min: [0, 0], max: motion.size });

export function visible(motion: Checked, node: Id, events: ReadonlyArray<Event> = []): ReadonlyArray<Interval> {
  return when(
    motion,
    (trace) => {
      const box = boundsAt(motion, node, trace);
      return opacityAt(motion, node, trace) > 0 && box !== undefined && intersects(box, stage(motion));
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

const contains = (outer: Box, inner: Box) =>
  inner.min[0] >= outer.min[0] - 1e-6 && inner.min[1] >= outer.min[1] - 1e-6 && inner.max[0] <= outer.max[0] + 1e-6 && inner.max[1] <= outer.max[1] + 1e-6;

function everywhere<Data>(
  context: Context,
  nodes: ReadonlyArray<Id>,
  failing: (events: ReadonlyArray<Event>) => ReadonlyArray<Interval>,
  finding: { readonly at: Subject; readonly related: ReadonlyArray<Subject>; readonly data: Data },
): ReadonlyArray<Finding<Data>> {
  for (const events of context.scenarios(nodes)) {
    const during = failing(events);
    const first = during[0];
    if (first !== undefined) return [{ ...finding, evidence: { kind: "counterexample", trace: { time: (first.from + first.to) / 2, events }, during } }];
  }
  return [];
}

export const apart: Rule<{ readonly a: Id; readonly b: Id }, { readonly a: Id; readonly b: Id }> = {
  name: "apart",
  defaults: {},
  check: (context, { a, b }) =>
    everywhere(context, [a, b], (events) => overlaps(context.motion, a, b, events), { at: { kind: "node", node: a }, related: [{ kind: "node", node: b }], data: { a, b } }),
  describe: ({ a, b }) => `${a} overlaps ${b}`,
};

export const inside: Rule<{ readonly node: Id; readonly container: Id }, { readonly node: Id; readonly container: Id }> = {
  name: "inside",
  defaults: {},
  check: (context, { node, container }) =>
    everywhere(
      context,
      [node, container],
      (events) =>
        when(
          context.motion,
          (trace) => {
            const inner = boundsAt(context.motion, node, trace);
            const outer = boundsAt(context.motion, container, trace);
            return inner !== undefined && outer !== undefined && opacityAt(context.motion, node, trace) > 0 && !contains(outer, inner);
          },
          events,
        ),
      { at: { kind: "node", node }, related: [{ kind: "node", node: container }], data: { node, container } },
    ),
  describe: ({ node, container }) => `${node} spills out of ${container}`,
};

export const onStage: Rule<{ readonly node: Id }, { readonly node: Id }> = {
  name: "on-stage",
  defaults: {},
  check: (context, { node }) =>
    everywhere(
      context,
      [node],
      (events) =>
        when(
          context.motion,
          (trace) => {
            const box = boundsAt(context.motion, node, trace);
            return box !== undefined && opacityAt(context.motion, node, trace) > 0 && intersects(box, stage(context.motion)) && !contains(stage(context.motion), box);
          },
          events,
        ),
      { at: { kind: "node", node }, related: [], data: { node } },
    ),
  describe: ({ node }) => `${node} is cut off by the stage edge`,
};

interface WithinOptions {
  readonly node: Id;
  readonly property: "opacity" | "rotate";
  readonly min: number;
  readonly max: number;
}

interface WithinData extends WithinOptions {
  readonly value: number;
}

export const within: Rule<WithinOptions, WithinData> = {
  name: "within",
  defaults: {},
  check: (context, options) => {
    const { node, property, min, max } = options;
    const found = context.curve(node, property);
    const fail = (trace: Trace, value: number, during: ReadonlyArray<Interval>): ReadonlyArray<Finding<WithinData>> => [
      { at: { kind: "property", node, property }, related: [], data: { ...options, value }, evidence: { kind: "counterexample", trace, during } },
    ];
    const outside = (value: number) => value < min || value > max;
    switch (found.kind) {
      case "rest":
        return outside(found.value) ? fail({ time: 0, events: [] }, found.value, []) : [];
      case "choice": {
        const input = inputsOf(context.motion)[found.input];
        for (const [value, v] of Object.entries(found.values)) {
          if (!outside(v)) continue;
          const transition = input?.kind === "choice" ? (input.values[value]?.transition ?? 0) : 0;
          return fail({ time: transition, events: [{ kind: "choose", at: 0, input: found.input, value }] }, v, []);
        }
        return [];
      }
      case "track": {
        for (const piece of found.pieces) {
          for (const [x, v] of [[piece.from, piece.start], [piece.to, piece.end]] as const) {
            if (!outside(v)) continue;
            return found.driver.kind === "time"
              ? fail({ time: x, events: [] }, v, [{ from: x, to: x }])
              : fail({ time: 0, events: [{ kind: "set", at: 0, input: found.driver.input, value: x }] }, v, []);
          }
        }
        return [];
      }
    }
  },
  describe: ({ node, property, value, min, max }) => `${node}.${property} reaches ${Number(value.toFixed(3))}, outside ${min}–${max}`,
};
