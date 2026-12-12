import { expect, test } from "bun:test";
import { at } from "motionir/query";
import {
  chordAt,
  instrument,
  livePickup,
  phase,
  score,
  strings,
} from "../examples/phase.ts";

test("the central bridge sounds on odd quarter turns, including simultaneous notes", () => {
  expect(phase.refs).toHaveLength(336);
  for (const [voice, { turns }] of strings.entries()) {
    const strikes = phase.refs.filter((event) => event.voice === voice);
    expect(strikes).toHaveLength(2 * turns);
    for (const [i, event] of strikes.entries()) {
      expect(event.time).toBeCloseTo(
        ((2 * i + 1) * phase.ir.duration) / (4 * turns),
        6,
      );
    }
  }
});

function misses(piece: typeof phase, events: typeof phase.refs) {
  const line = at(piece, 0).bounds("bridge")!;
  const bridge = (line.min[1] + line.max[1]) / 2;
  return events.filter(({ time, voice }) => {
    const box = at(piece, time).bounds(strings[voice]!.id)!;
    return Math.abs((box.min[1] + box.max[1]) / 2 - bridge) > 0.01;
  });
}

test("a moved bridge rejects the stale score and the IR alone recovers the new one", () => {
  const moved = instrument({ bridge: 236 });
  expect(misses(moved, phase.refs)).toHaveLength(336);
  const recovered = score(moved.ir);
  expect(recovered).toEqual(moved.refs);
  expect(misses(moved, recovered)).toHaveLength(0);
  const faster = instrument({ bridge: 236, duration: 16 });
  expect(faster.refs).toHaveLength(recovered.length);
  for (const [i, event] of faster.refs.entries()) {
    expect(event.time).toBeCloseTo((recovered[i]!.time * 2) / 3, 6);
    expect(event.voice).toBe(recovered[i]!.voice);
  }
});

test("both ends of the bridge travel retain every attack and leave room for the final ring to fade", () => {
  for (const bridge of [224, 496]) {
    const piece = instrument({ bridge });
    expect(piece.refs).toHaveLength(336);
    expect(misses(piece, piece.refs)).toHaveLength(0);
    const final = at(piece, piece.ir.duration);
    for (const voice of strings.keys())
      expect(final.opacity("pulse" + voice)).toBe(0);
  }
});

test("a delayed swing moves only the affected notes", () => {
  const original = phase.ir.clocks.voice7Cycle!;
  if (original.kind !== "loop") throw new Error("Expected a loop");
  const edited = {
    ...phase,
    ir: {
      ...phase.ir,
      clocks: {
        ...phase.ir.clocks,
        voice7Cycle: { ...original, phase: -0.12 },
      },
    },
  };
  const stale = misses(edited, phase.refs);
  expect(stale).toEqual(phase.refs.filter((e) => e.voice === 7));
  const repaired = score(edited.ir);
  expect(misses(edited, repaired)).toHaveLength(0);
  expect(repaired.filter((e) => e.voice !== 7)).toEqual(
    phase.refs.filter((e) => e.voice !== 7),
  );
  const moved = repaired.filter((e) => e.voice === 7);
  expect(moved).toHaveLength(stale.length);
  for (const [i, event] of moved.entries())
    expect(event.time - stale[i]!.time).toBeCloseTo(0.12, 6);
});

test("the shot chooses a bridge that lands a chord on a requested frame", () => {
  for (const [time, count] of [
    [6, 8],
    [8, 10],
  ] as const) {
    const chord = chordAt(phase.ir, time)!;
    expect(chord.voices).toBe(count);
    const edit = instrument({ bridge: chord.bridge });
    expect(
      edit.refs.filter((e) => Math.abs(e.time - time) < 0.000001),
    ).toHaveLength(count);
    for (const { id } of strings)
      expect(edit.ir.bindings[id]).toEqual(phase.ir.bindings[id]);
  }
  expect(chordAt(phase.ir, 0)).toBeUndefined();
});

test("live playback keeps the exported score within a sample across the bridge", () => {
  for (const bridge of [224, 300, 360, chordAt(phase.ir, 8)!.bridge, 496]) {
    const live = livePickup(bridge);
    const reference = instrument({ bridge });
    for (const voice of strings.keys()) {
      const times = (piece: typeof phase) =>
        piece.refs
          .filter((note) => note.voice === voice)
          .map((note) => note.time);
      const actual = times(live),
        expected = times(reference);
      expect(actual).toHaveLength(expected.length);
      for (const [i, t] of expected.entries())
        expect(Math.abs(t - actual[i]!)).toBeLessThan(1 / 48000);
    }
  }
});
