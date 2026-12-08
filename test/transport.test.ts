import { expect, test } from "bun:test";
import { scene } from "motionir";
import {
  step,
  timeOf,
  type TransportState,
} from "../examples/playground/transport.ts";

const fixture = scene({ size: [10, 10], duration: 1 }, (s) => {
  s.choice("gear", ["a", "b"], { transition: 0.5 });
  s.range("speed", { min: 0, max: 2, initial: 1 });
});

const initial: TransportState = {
  playing: false,
  at: 2,
  since: 0,
  params: {},
  events: [],
};

test("time advances only while playing", () => {
  expect(timeOf({ ...initial, playing: true, at: 1, since: 2 }, 4)).toBe(3);
  expect(timeOf({ ...initial, playing: false, at: 1, since: 2 }, 4)).toBe(1);
});

test("choosing while paused stamps the event before the transition", () => {
  const state = step(
    {
      ...initial,
      events: [{ kind: "choose", at: 0.2, param: "gear", value: "a" }],
    },
    { kind: "choose", param: "gear", value: "b" },
    5,
    fixture,
  );
  expect(state.events).toEqual([
    { kind: "choose", at: 0.2, param: "gear", value: "a" },
    { kind: "choose", at: 1.5, param: "gear", value: "b" },
  ]);
});

test("choosing before the first transition completes never stamps a negative time", () => {
  const state = step(
    { ...initial, at: 0.2 },
    { kind: "choose", param: "gear", value: "b" },
    5,
    fixture,
  );
  expect(state.events).toEqual([
    { kind: "choose", at: 0, param: "gear", value: "b" },
  ]);
});

test("choosing while playing stamps now and drops events from the future", () => {
  const state = step(
    {
      ...initial,
      playing: true,
      at: 2.5,
      since: 5,
      events: [
        { kind: "choose", at: 1, param: "gear", value: "a" },
        { kind: "choose", at: 3, param: "gear", value: "b" },
      ],
    },
    { kind: "choose", param: "gear", value: "a" },
    5,
    fixture,
  );
  expect(state.events).toEqual([
    { kind: "choose", at: 1, param: "gear", value: "a" },
    { kind: "choose", at: 2.5, param: "gear", value: "a" },
  ]);
});

test("setting a range replaces an event at the same instant while paused", () => {
  const state = step(
    {
      ...initial,
      events: [{ kind: "set", at: 2, param: "speed", value: 0.5 }],
    },
    { kind: "set", param: "speed", value: 1.5 },
    9,
    fixture,
  );
  expect(state.events).toEqual([
    { kind: "set", at: 2, param: "speed", value: 1.5 },
  ]);
});

test("pause freezes, resume continues, scrub pauses and restart clears", () => {
  const paused = step(
    { ...initial, playing: true, at: 0.5, since: 1 },
    { kind: "pause" },
    3,
    fixture,
  );
  expect(paused).toEqual({
    playing: false,
    at: 2.5,
    since: 3,
    params: {},
    events: [],
  });
  const resumed = step(paused, { kind: "resume" }, 4, fixture);
  expect(resumed).toEqual({
    playing: true,
    at: 2.5,
    since: 4,
    params: {},
    events: [],
  });
  const busy = {
    ...paused,
    params: { gear: "b" },
    events: [{ kind: "set" as const, at: 1, param: "speed", value: 1 }],
  };
  const scrubbed = step(busy, { kind: "scrub", time: 0.75 }, 5, fixture);
  expect(scrubbed).toEqual({ ...busy, at: 0.75, since: 5 });
  expect(step(scrubbed, { kind: "restart" }, 6, fixture)).toEqual({
    playing: true,
    at: 0,
    since: 6,
    params: {},
    events: [],
  });
});

test("replay freezes at the trace time with its settled params and events", () => {
  const trace = {
    time: 0.4,
    params: { gear: "b" },
    events: [{ kind: "choose" as const, at: 0, param: "gear", value: "a" }],
  };
  expect(
    step(
      { ...initial, playing: true, at: 1, since: 0 },
      { kind: "replay", trace },
      3,
      fixture,
    ),
  ).toEqual({
    playing: false,
    at: 0.4,
    since: 3,
    params: trace.params,
    events: trace.events,
  });
});
