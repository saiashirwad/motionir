import { expect, test } from "bun:test";
import type { Motion } from "../src/model.ts";
import { validate } from "../src/validate.ts";
import { step, timeOf, type TransportState } from "../examples/playground/transport.ts";

const source: Motion = {
  kind: "interactive",
  size: [10, 10],
  root: "root",
  nodes: { root: { kind: "hole" } },
  rest: {},
  duration: 1,
  clocks: {},
  tracks: {},
  inputs: {
    gear: {
      kind: "choice",
      initial: "a",
      values: {
        a: { transition: 0.5, set: {} },
        b: { transition: 0.2, set: {} },
      },
    },
    speed: { kind: "range", initial: 1, min: 0, max: 2 },
  },
};

const validated = validate(source);
if (validated.kind === "invalid") throw new Error("scene is invalid");
const scene = validated.motion;

const initial: TransportState = { playing: false, at: 2, since: 0, events: [] };

test("time advances only while playing", () => {
  expect(timeOf({ playing: true, at: 1, since: 2, events: [] }, 4)).toBe(3);
  expect(timeOf({ playing: false, at: 1, since: 2, events: [] }, 4)).toBe(1);
});

test("choosing while paused stamps the event before the transition", () => {
  const state = step({ ...initial, events: [{ kind: "choose", at: 0.2, input: "gear", value: "a" }] }, { kind: "choose", input: "gear", value: "b" }, 5, scene);
  expect(state.events).toEqual([
    { kind: "choose", at: 0.2, input: "gear", value: "a" },
    { kind: "choose", at: 1.8, input: "gear", value: "b" },
  ]);
});

test("choosing while playing stamps now and drops events from the future", () => {
  const state = step(
    { ...initial, playing: true, at: 2.5, since: 5, events: [{ kind: "choose", at: 1, input: "gear", value: "a" }, { kind: "choose", at: 3, input: "gear", value: "b" }] },
    { kind: "choose", input: "gear", value: "a" },
    5,
    scene,
  );
  expect(state.events).toEqual([
    { kind: "choose", at: 1, input: "gear", value: "a" },
    { kind: "choose", at: 2.5, input: "gear", value: "a" },
  ]);
});

test("setting a range replaces an event at the same instant while paused", () => {
  const state = step({ ...initial, events: [{ kind: "set", at: 2, input: "speed", value: 0.5 }] }, { kind: "set", input: "speed", value: 1.5 }, 9, scene);
  expect(state.events).toEqual([{ kind: "set", at: 2, input: "speed", value: 1.5 }]);
});

test("pause freezes, resume continues, scrub pauses and restart clears", () => {
  const paused = step({ playing: true, at: 0.5, since: 1, events: [] }, { kind: "pause" }, 3, scene);
  expect(paused).toEqual({ playing: false, at: 2.5, since: 3, events: [] });
  const resumed = step(paused, { kind: "resume" }, 4, scene);
  expect(resumed).toEqual({ playing: true, at: 2.5, since: 4, events: [] });
  const scrubbed = step({ ...paused, events: [{ kind: "set", at: 1, input: "speed", value: 1 }] }, { kind: "scrub", time: 0.75 }, 5, scene);
  expect(scrubbed).toEqual({ playing: false, at: 0.75, since: 5, events: [{ kind: "set", at: 1, input: "speed", value: 1 }] });
  expect(step(scrubbed, { kind: "restart" }, 6, scene)).toEqual({ playing: true, at: 0, since: 6, events: [] });
});

test("replay freezes at the trace time with its events", () => {
  const trace = { time: 0.4, events: [{ kind: "choose" as const, at: 0, input: "gear", value: "a" }] };
  expect(step({ playing: true, at: 1, since: 0, events: [] }, { kind: "replay", trace }, 3, scene)).toEqual({
    playing: false,
    at: 0.4,
    since: 3,
    events: trace.events,
  });
});
