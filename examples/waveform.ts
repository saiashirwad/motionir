import { easing, keyframes, linear, radial, scene } from "motionir";
import { onStage } from "motionir/expr";
import { check } from "motionir/prove";

const peaks = [28, 56, 84, 62, 96, 70, 88, 50, 74, 42, 64, 30] as const;

export const waveform = scene({ size: [440, 240], duration: 4 }, (s) => {
  const mode = s.choice("mode", ["idle", "listening", "speaking"], {
    transition: 0.35,
    ease: easing.inOut,
  });
  const pulse = s.loop("pulse", { period: 1.6 });

  s.rect("bg", {
    size: [440, 240],
    offset: [220, 120],
    fill: linear(
      [0, 0],
      [1, 1],
      [
        [0, "#09090b"],
        [1, "#1e1b4b"],
      ],
    ),
  });

  const orb = s.group("orb", { offset: [96, 120] }, (g) => {
    g.ellipse("ring-outer", {
      size: [110, 110],
      scale: keyframes(
        pulse,
        [0, [0.85, 0.85], easing.out],
        [1.6, [1.22, 1.22]],
      ),
      opacity: keyframes(pulse, [0, 0.45, easing.out], [1.6, 0]),
      stroke: {
        width: 2,
        color: mode.match({
          idle: "#64748b",
          listening: "#38bdf8",
          speaking: "#a855f7",
        }),
      },
    });
    g.ellipse("aura", {
      size: [92, 92],
      scale: keyframes(
        pulse,
        [0, [0.92, 0.92], easing.inOut],
        [0.8, [1.08, 1.08], easing.inOut],
        [1.6, [0.92, 0.92]],
      ),
      fill: mode.match({
        idle: radial([0.5, 0.5], 0.5, [
          [0, "#64748b66"],
          [1, "#64748b00"],
        ]),
        listening: radial([0.5, 0.5], 0.5, [
          [0, "#38bdf888"],
          [1, "#38bdf800"],
        ]),
        speaking: radial([0.5, 0.5], 0.5, [
          [0, "#c084fc99"],
          [1, "#a855f700"],
        ]),
      }),
    });
    const core = g.ellipse("core", {
      size: [48, 48],
      fill: mode.match({
        idle: radial([0.35, 0.35], 0.65, [
          [0, "#94a3b8"],
          [1, "#334155"],
        ]),
        listening: radial([0.35, 0.35], 0.65, [
          [0, "#7dd3fc"],
          [1, "#0284c7"],
        ]),
        speaking: radial([0.35, 0.35], 0.65, [
          [0, "#e9d5ff"],
          [1, "#7e22ce"],
        ]),
      }),
    });
    return { core };
  });

  const bars = s.group("bars", { offset: [292, 166] }, (g) => {
    const list = peaks.map((peak, i) => {
      const period = 0.65 + (i % 4) * 0.17;
      const beat = s.loop(`beat-${i}`, { period });
      const x = -110 + i * 20;
      const low = 10 + (i % 3) * 4;
      const midH = Math.round(peak * 0.55);
      return g.rect(`bar-${i}`, {
        radius: 5,
        size: mode.match({
          idle: [10, low],
          listening: keyframes(
            beat,
            [0, [10, low], easing.inOut],
            [period / 2, [10, midH], easing.inOut],
            [period, [10, low]],
          ),
          speaking: keyframes(
            beat,
            [0, [10, low], easing.inOut],
            [period / 2, [10, peak], easing.inOut],
            [period, [10, low]],
          ),
        }),
        offset: mode.match({
          idle: [x, -low / 2],
          listening: keyframes(
            beat,
            [0, [x, -low / 2], easing.inOut],
            [period / 2, [x, -midH / 2], easing.inOut],
            [period, [x, -low / 2]],
          ),
          speaking: keyframes(
            beat,
            [0, [x, -low / 2], easing.inOut],
            [period / 2, [x, -peak / 2], easing.inOut],
            [period, [x, -low / 2]],
          ),
        }),
        fill: mode.match({
          idle: "#475569",
          listening: linear(
            [0, 1],
            [0, 0],
            [
              [0, "#0284c7"],
              [1, "#38bdf8"],
            ],
          ),
          speaking: linear(
            [0, 1],
            [0, 0],
            [
              [0, "#7c3aed"],
              [1, "#f472b6"],
            ],
          ),
        }),
      });
    });
    return { list };
  });

  s.text("state-label", {
    content: mode.match({
      idle: "STANDBY",
      listening: "LISTENING...",
      speaking: "SPEAKING",
    }),
    offset: [292, 198],
    fontSize: 12,
    weight: 600,
    fill: "#e2e8f0",
  });

  return { orb, bars, mode };
});

export const waveformChecks = [
  check("Orb core stays on stage", onStage(waveform.refs.orb.core)),
  check("All bars stay on stage", onStage(waveform.refs.bars)),
];
