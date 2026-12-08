import { easing, keyframes, linear, path, radial, scene } from "motionir";
import { onStage, within } from "motionir/expr";
import { check } from "motionir/prove";

export const pendulum = scene({ size: [400, 320], duration: 4 }, (s) => {
  const swing = s.loop("swing", { period: 2 });
  const sub = s.loop("sub", { period: 1 });
  const weight = s.range("weight", { min: 0.6, max: 1.4, initial: 1 });

  s.rect("bg", {
    size: [400, 320],
    offset: [200, 160],
    fill: linear(
      [0, 0],
      [0, 1],
      [
        [0, "#111827"],
        [1, "#030712"],
      ],
    ),
  });

  s.path("arc-guide", {
    segments: path().arc([200, 64], 164, 55, 125),
    stroke: { color: "#ffffff22", width: 2 },
  });

  for (let i = -3; i <= 3; i++) {
    const rad = ((90 + i * 10) * Math.PI) / 180;
    s.ellipse(`tick-${i + 3}`, {
      size: i === 0 ? [6, 6] : [4, 4],
      offset: [200 + Math.cos(rad) * 164, 64 + Math.sin(rad) * 164],
      fill: i === 0 ? "#f59e0b" : "#64748b",
    });
  }

  s.rect("beam", {
    size: [180, 10],
    radius: 5,
    offset: [200, 56],
    fill: "#334155",
  });

  const arm = s.group(
    "arm",
    {
      offset: [200, 64],
      rotate: keyframes(
        swing,
        [0, -32, easing.inOut],
        [1, 32, easing.inOut],
        [2, -32],
      ),
    },
    (g) => {
      g.rect("rod", {
        size: [5, 148],
        radius: 2.5,
        offset: [0, 74],
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, "#cbd5e1"],
            [1, "#64748b"],
          ],
        ),
      });
      g.rect("counter", {
        size: [14, 24],
        radius: 4,
        offset: [0, -14],
        fill: "#475569",
      });
      g.ellipse("hinge", {
        size: [16, 16],
        fill: "#f59e0b",
        stroke: { color: "#0f172a", width: 3 },
      });

      const bob = g.group(
        "bob",
        {
          offset: [0, 152],
          scale: keyframes(weight, [0.6, [0.75, 0.75]], [1.4, [1.2, 1.2]]),
        },
        (b) => {
          b.ellipse("halo", {
            size: [68, 68],
            fill: radial([0.5, 0.5], 0.5, [
              [0, "#f59e0b55"],
              [1, "#f59e0b00"],
            ]),
          });
          const disc = b.ellipse("disc", {
            size: [38, 38],
            fill: radial([0.35, 0.35], 0.65, [
              [0, "#fde68a"],
              [0.55, "#f59e0b"],
              [1, "#92400e"],
            ]),
            stroke: { color: "#fef3c7", width: 1.5 },
          });
          const escapement = b.group(
            "escapement",
            {
              rotate: keyframes(
                sub,
                [0, -24, easing.inOut],
                [0.5, 24, easing.inOut],
                [1, -24],
              ),
            },
            (e) => {
              e.rect("tail", {
                size: [3, 34],
                radius: 1.5,
                offset: [0, 26],
                fill: "#e2e8f0",
              });
              e.ellipse("tip", {
                size: [10, 10],
                offset: [0, 44],
                fill: "#38bdf8",
              });
            },
          );
          return { disc, escapement };
        },
      );
      return { bob };
    },
  );

  s.text("caption", {
    content: "COUPLED PENDULUM",
    offset: [200, 294],
    fontSize: 11,
    weight: 600,
    fill: "#94a3b8",
  });

  return { arm, weight };
});

export const pendulumChecks = [
  check(
    "Arm swings within bounds",
    within(pendulum.refs.arm, "rotate", [-35, 35]),
  ),
  check("Bob stays on stage", onStage(pendulum.refs.arm.bob.disc)),
];
