import { not, type Predicate } from "./ast.ts";
import { isDiscrete, mix, normalize, type Base, type Mix } from "./evaluate.ts";
import type { Ease, Event, Property, PropertyMap } from "./ir.ts";
import { motionOf } from "./motion.ts";
import { lower, toBool } from "./rules.ts";
import { holdsAt, solve } from "./solve.ts";
import { locate, shapeAt, type Shape } from "./track.ts";
import {
  idOf,
  irOf,
  type ClockLike,
  type Curve,
  type Frame,
  type FrameInput,
  type Interval,
  type LayerLike,
  type SceneLike,
  type Segment,
} from "./types.ts";
import { traceView } from "./view.ts";

export type {
  Box,
  Curve,
  Frame,
  FrameInput,
  Interval,
  LayerState,
  Matrix,
  Segment,
} from "./types.ts";

export interface QueryOptions {
  readonly params?: Readonly<Record<string, string | number>>;
  readonly events?: ReadonlyArray<Event>;
  readonly until?: number;
}

const baseOf = (options: QueryOptions | undefined): Base => ({
  params: options?.params ?? {},
  events: options?.events ?? [],
});

const linearEase: Ease = { kind: "linear" };
const stepEase: Ease = { kind: "step" };

export function at(scene: SceneLike, input: FrameInput): Frame {
  const ir = irOf(scene);
  const trace = normalize(input);
  const base = motionOf(ir)
    .timeline({ params: trace.params, events: trace.events })
    .frame(trace.time);
  return {
    ...base,
    holds: (predicate: Predicate) =>
      lower(ir, predicate).every((obligation) =>
        holdsAt(base, obligation.holds),
      ),
  };
}

export interface Intervals {
  readonly during: ReadonlyArray<Interval>;
  readonly unknown: ReadonlyArray<Interval>;
  readonly precision: number;
  readonly complete: boolean;
}

export function intervals(
  scene: SceneLike,
  holds: Predicate,
  options?: QueryOptions & { readonly budget?: number },
): Intervals {
  const ir = irOf(scene);
  const timeline = motionOf(ir).timeline(baseOf(options), options?.until);
  const solved = solve(
    traceView(timeline),
    not(toBool(ir, holds)),
    0,
    timeline.until,
    options?.budget === undefined ? {} : { budget: options.budget },
  );
  return {
    during: solved.fails,
    unknown: solved.unknown,
    precision: solved.precision,
    complete: solved.complete,
  };
}

function segmentOf<T>(
  from: number,
  to: number,
  shape: Shape<T>,
  lerp: Mix<T>,
): Segment<T> {
  switch (shape.kind) {
    case "hold":
      return {
        from,
        to,
        start: shape.value,
        end: shape.value,
        ease: stepEase,
        exact: true,
      };
    case "ramp":
      return {
        from,
        to,
        start: shapeAt(shape, from, lerp),
        end: shapeAt(shape, to, lerp),
        ease: linearEase,
        exact: true,
      };
    case "ease": {
      const full =
        Math.abs(from - shape.t0) <= 1e-12 && Math.abs(to - shape.t1) <= 1e-12;
      return full
        ? {
            from,
            to,
            start: shape.from,
            end: shape.to,
            ease: shape.ease,
            exact: true,
          }
        : {
            from,
            to,
            start: shapeAt(shape, from, lerp),
            end: shapeAt(shape, to, lerp),
            ease: shape.ease,
            exact: false,
          };
    }
    case "blend": {
      const full =
        shape.to.kind === "hold" &&
        Math.abs(from - shape.t0) <= 1e-12 &&
        Math.abs(to - shape.t1) <= 1e-12;
      return full
        ? {
            from,
            to,
            start: shape.from,
            end: shape.to.value,
            ease: shape.ease,
            exact: true,
          }
        : {
            from,
            to,
            start: shapeAt(shape, from, lerp),
            end: shapeAt(shape, to, lerp),
            ease: shape.ease,
            exact: false,
          };
    }
  }
}

export function track<P extends Property>(
  scene: SceneLike,
  layer: LayerLike,
  property: P,
  options?: QueryOptions,
): Curve<PropertyMap[P]>;
export function track(
  scene: SceneLike,
  clock: ClockLike,
  options?: QueryOptions,
): Curve<number>;
export function track(
  scene: SceneLike,
  target: LayerLike | ClockLike,
  second?: Property | QueryOptions,
  third?: QueryOptions,
): Curve<unknown> {
  const ir = irOf(scene);
  if (typeof second !== "string") {
    const timeline = motionOf(ir).timeline(baseOf(second), second?.until);
    const timing = timeline.timing(idOf(target));
    const segments: ReadonlyArray<Segment<number>> = timing.pieces.map(
      (piece) => ({
        from: piece.from,
        to: piece.to,
        start: piece.start,
        end: piece.end,
        ease: piece.start === piece.end ? stepEase : linearEase,
        exact: true,
      }),
    );
    return { exact: true, segments, at: (t) => timing.at(t) };
  }
  const property = second;
  const options = third;
  const timeline = motionOf(ir).timeline(baseOf(options), options?.until);
  const found = timeline.track(idOf(target), property);
  const lerp = mix[property] as Mix<unknown>;
  const { until } = timeline;
  const { knots, shapes } = found;
  if (until <= 0) {
    const value = found.at(0);
    return {
      exact: true,
      segments: [
        {
          from: 0,
          to: 0,
          start: value,
          end: value,
          ease: stepEase,
          exact: true,
        },
      ],
      at: (t) => found.at(t),
    };
  }
  const first = locate(knots, 0);
  const last = locate(knots, until);
  const spans: Array<readonly [number, number, Shape<unknown>]> = [];
  for (let i = first; i <= last; i++) {
    const from = Math.max(0, knots[i]!);
    const to = Math.min(until, knots[i + 1] ?? Infinity);
    if (to > from) spans.push([from, to, shapes[i]!]);
  }
  if (isDiscrete(property)) {
    const segments: Array<Segment<unknown>> = [];
    for (const [from, to, shape] of spans) {
      const value = shapeAt(shape, (from + to) / 2, lerp);
      const prior = segments[segments.length - 1];
      if (prior !== undefined && prior.start === value)
        segments[segments.length - 1] = { ...prior, to };
      else
        segments.push({
          from,
          to,
          start: value,
          end: value,
          ease: stepEase,
          exact: true,
        });
    }
    return { exact: true, segments, at: (t) => found.at(t) };
  }
  const segments = spans.map(([from, to, shape]) =>
    segmentOf(from, to, shape, lerp),
  );
  return {
    exact: segments.every((segment) => segment.exact),
    segments,
    at: (t) => found.at(t),
  };
}
