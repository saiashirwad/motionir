import {
  cubic,
  keyframes,
  path,
  scene,
  time,
  type SceneIR,
  type Scope,
  easing,
} from "motionir";
import { centerY } from "motionir/expr";
import { at, intervals, track } from "motionir/query";

const paper = "#fff1cf";
const night = "#150f21";
export const bridgeRange = { min: 224, max: 496 } as const;
const swing = cubic(0.3642, 0, 0.6358, 1);
const notes = [36, 43, 48, 50, 55, 57, 60, 62, 64, 67, 69, 72, 74, 76, 79, 84];

export const strings = notes.map((midi, i) => ({
  id: "voice" + i,
  midi,
  x: 100 + 72 * i,
  turns: 3 + i,
}));

function oscillators(s: Scope, duration: number) {
  strings.forEach(({ id, x, turns }) => {
    const period = duration / turns;
    const clock = s.loop(id + "Cycle", { period });
    s.ellipse(id, {
      size: [24, 24],
      offset: keyframes(
        clock,
        [0, [x, 138], swing],
        [period / 2, [x, 582], swing],
        [period, [x, 138]],
      ),
      fill: paper,
      stroke: { width: 4, color: night },
    });
  });
}

export function chordAt(ir: SceneIR, time: number) {
  const pose = at(ir, time);
  const heights = new Map<number, number>();
  for (const { id } of strings) {
    const box = pose.bounds(id)!;
    const center = (box.min[1] + box.max[1]) / 2;
    const y = Math.round(center * 1e6) / 1e6;
    if (y >= bridgeRange.min && y <= bridgeRange.max)
      heights.set(y, (heights.get(y) ?? 0) + 1);
  }
  const best = [...heights].sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < 2) return undefined;
  return { bridge: best[0], voices: best[1] };
}

export function score(ir: SceneIR) {
  return strings
    .flatMap(({ id }, voice) => {
      const { during } = intervals(ir, centerY(id).gt(centerY("bridge")));
      return during.flatMap(({ from, to }) =>
        [from, to]
          .filter((t) => t > 0 && t < ir.duration)
          .map((time) => ({ time, voice })),
      );
    })
    .sort((a, b) => a.time - b.time);
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}

function lineAt(s: Scope, bridge: number) {
  s.path("bridge", {
    points: [
      [58, bridge],
      [1222, bridge],
    ],
    stroke: { width: 1.5, color: "#ffedbd" },
  });
  for (const [name, x, sign] of [
    ["left", 52, 1],
    ["right", 1228, -1],
  ] as const) {
    s.path(name, {
      points: [
        [x, bridge],
        [x - sign * 12, bridge - 8],
        [x - sign * 12, bridge + 8],
      ],
      closed: true,
      fill: paper,
    });
  }
}
function weave(duration: number, bridge: number) {
  const voices = scene(
    { size: [1280, 720], duration },
    (s) => {
      lineAt(s, bridge);
      oscillators(s, duration);
    },
    [],
  );
  const tracks = strings.map(({ id }) => track(voices, id, "offset"));
  const steps = strings.at(-1)!.turns * 16;
  const ribbon = Array.from({ length: steps + 1 }, (_, j) => {
    const t = (j * duration) / steps;
    const ys = tracks.map((c) => round(c.at(t)[1]));
    let line = path().move([100, ys[0]!]);
    for (let i = 1; i < strings.length; i++) {
      const { x } = strings[i]!;
      const a = ys[i - 1]!;
      const b = ys[i]!;
      line = line.cubic(
        [x - 48, round(a + (b - (ys[i - 2] ?? a)) / 6)],
        [x - 24, round(b - ((ys[i + 1] ?? b) - a) / 6)],
        [x, b],
      );
    }
    return [t, line] as const;
  });
  return { events: score(voices.ir), ribbon };
}

function frame(s: Scope, duration: number) {
  s.rect("ground", { offset: [640, 360], size: [1280, 720], fill: night });
  for (const { id, x } of strings) {
    s.path(id + "Rail", {
      points: [
        [x, 104],
        [x, 616],
      ],
      stroke: { color: "#473345", width: 1 },
    });
    for (const y of [105, 615])
      s.ellipse(id + "Stop" + y, { offset: [x, y], size: [4, 4], fill: paper });
  }
  for (const y of [78, 642])
    s.path("line" + y, {
      points: [
        [58, y],
        [1222, y],
      ],
      stroke: { color: "#7b5864", width: 1 },
    });
  s.text("name", {
    content: "PHASE  /  SHIFT",
    anchor: "start",
    fontSize: 24,
    weight: 700,
    offset: [58, 44],
    fill: paper,
  });
  s.text("edition", {
    content: "16 STRINGS",
    fontSize: 19,
    weight: 600,
    anchor: "end",
    offset: [1222, 44],
    fill: paper,
  });
  s.text("bass", {
    content: "C2",
    anchor: "start",
    fontSize: 16,
    weight: 600,
    offset: [58, 674],
    fill: paper,
  });
  s.text("treble", {
    content: "C6",
    fontSize: 16,
    weight: 600,
    anchor: "end",
    offset: [1222, 674],
    fill: paper,
  });
  s.rect("progress", {
    offset: keyframes(time, [0, [101, 674]], [duration, [1179, 674]]),
    size: [3, 16],
    fill: paper,
  });
  for (let i = 0; i <= 96; i++) {
    s.rect("tick" + i, {
      size: [1, i % 4 === 0 ? 14 : 5],
      offset: [101 + (1078 * i) / 96, 674],
      fill: "#846373",
    });
  }
}

function resonator(
  s: Scope,
  duration: number,
  bridge: number,
  events: ReturnType<typeof score>,
) {
  lineAt(s, bridge);
  strings.forEach(({ x }, voice) => {
    const taps = events.filter((e) => e.voice === voice);
    const ripple = taps.flatMap(
      ({ time: t }) =>
        [
          [t, [24, 24], easing.out],
          [t + duration / 140, [68, 68], easing.step],
        ] as const,
    );
    const fade = taps.flatMap(
      ({ time: t }) =>
        [
          [t, 1, easing.out],
          [t + duration / 140, 0, easing.step],
        ] as const,
    );
    s.ellipse("pulse" + voice, {
      offset: [x, bridge],
      size: keyframes(time, ...ripple),
      opacity: keyframes(time, [0, 0, easing.step], ...fade),
      stroke: { width: 2, color: paper },
    });
  });
}

export function instrument({ duration = 24, bridge = 360 } = {}) {
  if (!Number.isFinite(duration) || duration <= 0)
    throw new RangeError("Expected a positive duration");

  if (!(bridge >= bridgeRange.min && bridge <= bridgeRange.max))
    throw new RangeError("Keep the bridge between 224 and 496");
  const { events, ribbon } = weave(duration, bridge);
  return scene(
    { size: [1280, 720], duration },
    (s) => {
      s.group("fabric", {}, (s) => {
        frame(s, duration);
        const colors = [
          "#fff0bd",
          "#ffc06b",
          "#ff8c43",
          "#ff632e",
          "#ff482a",
          "#fa3635",
          "#e72748",
          "#ce1c5a",
          "#b22468",
          "#8f286e",
          "#702968",
          "#58275c",
          "#47214e",
          "#371d40",
          "#2c1935",
          "#23162d",
        ] as const;
        for (let i = colors.length - 1; i >= 0; i--) {
          const clock = s.loop("wake" + i, {
            period: duration,
            phase: (-i * duration) / 540,
          });
          s.path("silk" + i, {
            segments: keyframes(clock, ...ribbon),
            stroke: { width: i === 0 ? 3 : 2, color: colors[i]!, cap: "round" },
          });
        }
      });
      resonator(s, duration, bridge, events);
      oscillators(s, duration);
      return events;
    },
    [],
  );
}

export const phase = instrument();

const swings = strings.map(({ id }) => track(phase, id, "offset"));

export function livePickup(bridge: number) {
  const { duration, size } = phase.ir;
  const first = swings[0]!;
  let low = 0,
    high = 1;
  for (let i = 0; i < 28; i++) {
    const middle = (low + high) / 2;
    if (first.at(middle * first.segments[0]!.to)[1] < bridge) low = middle;
    else high = middle;
  }
  const fraction = (low + high) / 2;
  const events = swings
    .flatMap((swing, voice) =>
      swing.segments.map(({ from, to, start, end }) => {
        const progress = start[1] < end[1] ? fraction : 1 - fraction;
        return { time: from + (to - from) * progress, voice };
      }),
    )
    .sort((a, b) => a.time - b.time);
  return scene(
    { size, duration },
    (s) => {
      resonator(s, duration, bridge, events);
      oscillators(s, duration);
      return events;
    },
    [],
  );
}
