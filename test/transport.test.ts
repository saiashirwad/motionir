import { expect, test } from "bun:test";
import { keyframes, scene } from "motionir";
import { at } from "motionir/query";
import { step, timeOf, type TransportState } from "../workbench/transport.ts";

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

test("choosing while paused settles the param and drops prior events for that param", () => {
  const state = step(
    {
      ...initial,
      events: [
        { kind: "choose", at: 0.2, param: "gear", value: "a" },
        { kind: "set", at: 0.5, param: "speed", value: 2 },
        { kind: "set", at: 3, param: "speed", value: 4 },
      ],
    },
    { kind: "choose", param: "gear", value: "b", transition: 0.5 },
    5,
  );
  expect(state.params).toEqual({ gear: "b" });
  expect(state.events).toEqual([
    { kind: "set", at: 0.5, param: "speed", value: 2 },
  ]);
});

test("choosing while paused shows the chosen state and keeps since triggers settled before and after transition", () => {
  const s = scene({ size: [200, 100], duration: 2 }, (b) => {
    const gear = b.choice("gear", ["a", "b"], { transition: 0.4 });
    const pulse = b.since("pulse", gear, {
      edge: "enter",
      value: "b",
      duration: 0.8,
    });
    b.rect("box", {
      size: [40, 40],
      offset: gear.match({ a: [40, 50], b: [140, 50] }),
      opacity: keyframes(pulse, [0, 0.2], [0.4, 0.5], [0.8, 1]),
      fill: "#2563eb",
    });
    return { gear, pulse };
  });

  for (const pauseAt of [0, 0.2, 1.5]) {
    const state = step(
      { ...initial, at: pauseAt },
      { kind: "choose", param: "gear", value: "b", transition: 0.4 },
      5,
    );
    expect(state.params).toEqual({ gear: "b" });
    expect(state.events).toEqual([]);
    const view = at(s, {
      time: pauseAt,
      params: state.params,
      events: state.events,
    });
    expect(view.layer("box").bounds).toEqual({
      min: [120, 30],
      max: [160, 70],
    });
    expect(view.layer("box").opacity).toBe(1);
  }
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
    { kind: "choose", param: "gear", value: "a", transition: 0.5 },
    5,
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
  );
  expect(paused).toEqual({
    playing: false,
    at: 2.5,
    since: 3,
    params: {},
    events: [],
  });
  const resumed = step(paused, { kind: "resume" }, 4);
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
  const scrubbed = step(busy, { kind: "scrub", time: 0.75 }, 5);
  expect(scrubbed).toEqual({ ...busy, at: 0.75, since: 5 });
  expect(step(scrubbed, { kind: "restart" }, 6)).toEqual({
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
    ),
  ).toEqual({
    playing: false,
    at: 0.4,
    since: 3,
    params: trace.params,
    events: trace.events,
  });
});
