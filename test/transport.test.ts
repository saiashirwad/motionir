import { expect, test } from "bun:test";
import { scene } from "motionir";
import { step, timeOf, type TransportState } from "../examples/playground/transport.ts";

const fixture = scene({ size: [10, 10], duration: 1 }, (s) => {
  s.choice("gear", ["a", "b"], { transition: 0.5 });
  s.range("speed", { min: 0, max: 2, initial: 1 });
});

const initial: TransportState = { playing: false, at: 2, since: 0, inputs: {}, events: [] };

test("time advances only while playing", () => {
  expect(timeOf({ ...initial, playing: true, at: 1, since: 2 }, 4)).toBe(3);
  expect(timeOf({ ...initial, playing: false, at: 1, since: 2 }, 4)).toBe(1);
});

test("choosing while paused stamps the event before the transition", () => {
  const state = step({ ...initial, events: [{ kind: "choose", at: 0.2, input: "gear", value: "a" }] }, { kind: "choose", input: "gear", value: "b" }, 5, fixture);
  expect(state.events).toEqual([
    { kind: "choose", at: 0.2, input: "gear", value: "a" },
    { kind: "choose", at: 1.5, input: "gear", value: "b" },
  ]);
});

test("choosing before the first transition completes never stamps a negative time", () => {
  const state = step({ ...initial, at: 0.2 }, { kind: "choose", input: "gear", value: "b" }, 5, fixture);
  expect(state.events).toEqual([{ kind: "choose", at: 0, input: "gear", value: "b" }]);
});

test("choosing while playing stamps now and drops events from the future", () => {
  const state = step(
    { ...initial, playing: true, at: 2.5, since: 5, events: [{ kind: "choose", at: 1, input: "gear", value: "a" }, { kind: "choose", at: 3, input: "gear", value: "b" }] },
    { kind: "choose", input: "gear", value: "a" },
    5,
    fixture,
  );
  expect(state.events).toEqual([
    { kind: "choose", at: 1, input: "gear", value: "a" },
    { kind: "choose", at: 2.5, input: "gear", value: "a" },
  ]);
});

test("setting a range replaces an event at the same instant while paused", () => {
  const state = step({ ...initial, events: [{ kind: "set", at: 2, input: "speed", value: 0.5 }] }, { kind: "set", input: "speed", value: 1.5 }, 9, fixture);
  expect(state.events).toEqual([{ kind: "set", at: 2, input: "speed", value: 1.5 }]);
});

test("pause freezes, resume continues, scrub pauses and restart clears", () => {
  const paused = step({ ...initial, playing: true, at: 0.5, since: 1 }, { kind: "pause" }, 3, fixture);
  expect(paused).toEqual({ playing: false, at: 2.5, since: 3, inputs: {}, events: [] });
  const resumed = step(paused, { kind: "resume" }, 4, fixture);
  expect(resumed).toEqual({ playing: true, at: 2.5, since: 4, inputs: {}, events: [] });
  const busy = { ...paused, inputs: { gear: "b" }, events: [{ kind: "set" as const, at: 1, input: "speed", value: 1 }] };
  const scrubbed = step(busy, { kind: "scrub", time: 0.75 }, 5, fixture);
  expect(scrubbed).toEqual({ ...busy, at: 0.75, since: 5 });
  expect(step(scrubbed, { kind: "restart" }, 6, fixture)).toEqual({ playing: true, at: 0, since: 6, inputs: {}, events: [] });
});

test("replay freezes at the trace time with its settled inputs and events", () => {
  const trace = { time: 0.4, inputs: { gear: "b" }, events: [{ kind: "choose" as const, at: 0, input: "gear", value: "a" }] };
  expect(step({ ...initial, playing: true, at: 1, since: 0 }, { kind: "replay", trace }, 3, fixture)).toEqual({
    playing: false,
    at: 0.4,
    since: 3,
    inputs: trace.inputs,
    events: trace.events,
  });
});
