import { conic, easing, keyframes, radial, scene } from "motionir";
import { onStage } from "motionir/expr";
import { check } from "motionir/prove";

const stars: ReadonlyArray<readonly [number, number, number, number]> = [
  [36, 42, 2.5, 1.4],
  [92, 28, 1.8, 2.1],
  [164, 52, 2.2, 1.7],
  [318, 34, 2.6, 2.3],
  [368, 76, 1.6, 1.5],
  [44, 268, 2.0, 1.9],
  [118, 294, 2.4, 1.3],
  [284, 288, 1.9, 2.2],
  [354, 252, 2.5, 1.6],
  [378, 174, 1.8, 2.0],
];

export const solar = scene({ size: [400, 320], duration: 8 }, (s) => {
  const innerOrbit = s.loop("inner-orbit", { period: 4 });
  const outerOrbit = s.loop("outer-orbit", { period: 8 });
  const moonOrbit = s.loop("moon-orbit", { period: 2 });
  const coronaSpin = s.loop("corona-spin", { period: 8 });
  const tilt = s.range("tilt", { min: 0.7, max: 1, initial: 0.85 });

  s.rect("space", {
    size: [400, 320],
    offset: [200, 160],
    fill: radial([0.5, 0.5], 0.75, [
      [0, "#0f172a"],
      [1, "#020617"],
    ]),
  });

  stars.forEach(([x, y, r, period], i) => {
    const twinkle = s.loop(`twinkle-${i}`, { period });
    s.ellipse(`star-${i}`, {
      size: [r, r],
      offset: [x, y],
      opacity: keyframes(
        twinkle,
        [0, 0.25, easing.inOut],
        [period / 2, 1, easing.inOut],
        [period, 0.25],
      ),
      fill: "#f8fafc",
    });
  });

  const system = s.group(
    "system",
    {
      offset: [200, 160],
      scale: keyframes(tilt, [0.7, [1, 0.7]], [1, [1, 1]]),
    },
    (g) => {
      g.ellipse("orbit-1", {
        size: [128, 128],
        stroke: { color: "#ffffff1f", width: 1 },
      });
      g.ellipse("orbit-2", {
        size: [220, 220],
        stroke: { color: "#ffffff1f", width: 1 },
      });

      g.ellipse("corona", {
        size: [72, 72],
        rotate: keyframes(coronaSpin, [0, 0], [8, 360]),
        opacity: 0.45,
        fill: conic([0.5, 0.5], 0, [
          [0, "#f59e0b"],
          [0.25, "#fde68a00"],
          [0.5, "#f97316"],
          [0.75, "#fde68a00"],
          [1, "#f59e0b"],
        ]),
      });

      const sun = g.ellipse("sun", {
        size: [44, 44],
        fill: radial([0.38, 0.38], 0.65, [
          [0, "#fef9c3"],
          [0.5, "#f59e0b"],
          [1, "#c2410c"],
        ]),
      });

      const inner = g.group(
        "inner-carrier",
        { rotate: keyframes(innerOrbit, [0, 0], [4, 360]) },
        (p) => {
          const mercury = p.ellipse("planet", {
            size: [14, 14],
            offset: [64, 0],
            fill: radial([0.3, 0.3], 0.7, [
              [0, "#fda4af"],
              [1, "#be123c"],
            ]),
          });
          return { mercury };
        },
      );

      const outer = g.group(
        "outer-carrier",
        { rotate: keyframes(outerOrbit, [0, 45], [8, 405]) },
        (p) => {
          const earthGroup = p.group(
            "earth-system",
            { offset: [110, 0] },
            (e) => {
              e.ellipse("moon-track", {
                size: [40, 40],
                stroke: { color: "#38bdf833", width: 1 },
              });
              const earth = e.ellipse("earth", {
                size: [20, 20],
                fill: radial([0.35, 0.35], 0.65, [
                  [0, "#7dd3fc"],
                  [0.6, "#0284c7"],
                  [1, "#1e3a8a"],
                ]),
              });
              const moonCarrier = e.group(
                "moon-carrier",
                { rotate: keyframes(moonOrbit, [0, 0], [2, 360]) },
                (m) => {
                  const moon = m.ellipse("moon", {
                    size: [7, 7],
                    offset: [20, 0],
                    fill: "#e2e8f0",
                  });
                  return { moon };
                },
              );
              return { earth, moonCarrier };
            },
          );
          return { earthGroup };
        },
      );

      return { sun, inner, outer };
    },
  );

  return { system, tilt };
});

export const solarChecks = [
  check("Sun stays on stage", onStage(solar.refs.system.sun)),
  check(
    "Outer planet stays on stage",
    onStage(solar.refs.system.outer.earthGroup.earth),
  ),
  check(
    "Moon stays on stage",
    onStage(solar.refs.system.outer.earthGroup.moonCarrier.moon),
  ),
];
