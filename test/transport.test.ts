import { expect, test } from "bun:test";
import { scene } from "motionir";
import { at } from "motionir/query";
import { step, timeOf, type TransportState } from "../workbench/transport.ts";

const initial: TransportState = {
  playing: false,
  at: 2,
  since: 0,
  params: {},
};

test("time advances only while playing", () => {
  expect(timeOf({ ...initial, playing: true, at: 1, since: 2 }, 4)).toBe(3);
  expect(timeOf({ ...initial, playing: false, at: 1, since: 2 }, 4)).toBe(1);
});

test("choosing updates params while paused and while playing", () => {
  const s = scene({ size: [200, 100], duration: 2 }, (b) => {
    const gear = b.choice("gear", ["a", "b"]);
    b.rect("box", {
      size: [40, 40],
      offset: gear.match({ a: [40, 50], b: [140, 50] }),
      fill: "#2563eb",
    });
    return { gear };
  });

  const paused = step(
    { ...initial, at: 0.5 },
    { kind: "choose", param: "gear", value: "b" },
    5,
  );
  expect(paused.params).toEqual({ gear: "b" });
  expect(
    at(s, { time: paused.at, params: paused.params }).layer("box").bounds,
  ).toEqual({
    min: [120, 30],
    max: [160, 70],
  });

  const playing = step(
    { ...initial, playing: true, at: 2.5, since: 5 },
    { kind: "choose", param: "gear", value: "a" },
    5,
  );
  expect(playing.params).toEqual({ gear: "a" });
});

test("setting a range updates params", () => {
  const state = step(
    { ...initial, params: { speed: 0.5 } },
    { kind: "set", param: "speed", value: 1.5 },
    9,
  );
  expect(state.params).toEqual({ speed: 1.5 });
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
  });
  const resumed = step(paused, { kind: "resume" }, 4);
  expect(resumed).toEqual({
    playing: true,
    at: 2.5,
    since: 4,
    params: {},
  });
  const busy = {
    ...paused,
    params: { gear: "b", speed: 1 },
  };
  const scrubbed = step(busy, { kind: "scrub", time: 0.75 }, 5);
  expect(scrubbed).toEqual({ ...busy, at: 0.75, since: 5 });
  expect(step(scrubbed, { kind: "restart" }, 6)).toEqual({
    playing: true,
    at: 0,
    since: 6,
    params: {},
  });
});

test("replay freezes at the trace time with its params", () => {
  const trace = {
    time: 0.4,
    params: { gear: "b" },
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
  });
});
