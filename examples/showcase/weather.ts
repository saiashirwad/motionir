import { easing, keyframes, linear, radial, scene } from "motionir";
import { inside, legible, onStage } from "motionir/expr";
import { check } from "motionir/prove";

const drops: ReadonlyArray<readonly [number, number, number]> = [
  [-58, 0.0, 0.9],
  [-32, 0.35, 0.85],
  [-8, 0.15, 0.95],
  [18, 0.5, 0.8],
  [44, 0.25, 0.9],
  [64, 0.6, 0.85],
];

export const weather = scene({ size: [360, 260], duration: 4 }, (s) => {
  const drift = s.loop("drift", { period: 4 });
  const raySpin = s.loop("ray-spin", { period: 8 });
  const temp = s.range("temp", { min: 0, max: 1, initial: 0.35 });

  s.rect("bg", { size: [360, 260], offset: [180, 130], fill: "#09090b" });

  const card = s.clip(
    "card",
    { offset: [180, 130], size: [312, 212], radius: 24 },
    (g) => {
      const sky = g.rect("sky", {
        size: [312, 212],
        radius: 24,
        fill: keyframes(
          temp,
          [
            0,
            linear(
              [0, 0],
              [0, 1],
              [
                [0, "#0c4a6e"],
                [1, "#1e3a8a"],
              ],
            ),
          ],
          [
            1,
            linear(
              [0, 0],
              [0, 1],
              [
                [0, "#9a3412"],
                [1, "#7c2d12"],
              ],
            ),
          ],
        ),
      });

      g.group(
        "sun",
        {
          offset: keyframes(temp, [0, [82, -46]], [1, [82, -52]]),
          scale: keyframes(temp, [0, [0.75, 0.75]], [1, [1.15, 1.15]]),
        },
        (sun) => {
          sun.ellipse("halo", {
            size: [110, 110],
            fill: radial([0.5, 0.5], 0.5, [
              [0, "#fde04788"],
              [1, "#fde04700"],
            ]),
          });
          sun.group(
            "rays",
            { rotate: keyframes(raySpin, [0, 0], [8, 360]) },
            (r) => {
              for (let i = 0; i < 8; i++) {
                r.group(`ray-${i}`, { rotate: i * 45 }, (k) => {
                  k.rect("spoke", {
                    size: [3.5, 12],
                    radius: 1.75,
                    offset: [0, -34],
                    fill: "#fef08a",
                  });
                });
              }
            },
          );
          sun.ellipse("disc", {
            size: [44, 44],
            fill: radial([0.35, 0.35], 0.65, [
              [0, "#fef9c3"],
              [1, "#f59e0b"],
            ]),
          });
        },
      );

      g.clip(
        "rain-zone",
        { shape: "ellipse", offset: [-40, 16], size: [180, 140] },
        (rz) => {
          drops.forEach(([x, delay, period], i) => {
            const fall = s.loop(`drop-${i}`, { period });
            rz.rect(`streak-${i}`, {
              size: [2.5, 16],
              radius: 1.25,
              offset: keyframes(
                fall,
                [0, [x + delay * 6, -68]],
                [period, [x - 16 + delay * 6, 72]],
              ),
              rotate: 14,
              opacity: keyframes(temp, [0, 0.85], [0.65, 0], [1, 0]),
              fill: "#bae6fd",
            });
          });
        },
      );

      g.group(
        "cloud",
        {
          offset: keyframes(
            drift,
            [0, [-52, -32], easing.inOut],
            [2, [-26, -32], easing.inOut],
            [4, [-52, -32]],
          ),
        },
        (c) => {
          c.ellipse("puff-a", {
            size: [54, 54],
            offset: [-26, 2],
            fill: "#f1f5f9",
          });
          c.ellipse("puff-b", {
            size: [68, 68],
            offset: [2, -10],
            fill: "#ffffff",
          });
          c.ellipse("puff-c", {
            size: [50, 50],
            offset: [32, 4],
            fill: "#e2e8f0",
          });
          c.rect("base", {
            size: [96, 32],
            radius: 16,
            offset: [2, 14],
            fill: "#f8fafc",
          });
        },
      );

      const footer = g.rect("footer", {
        size: [312, 68],
        offset: [0, 72],
        fill: "#02061799",
      });

      const city = g.text("city", {
        content: "SAN FRANCISCO",
        offset: [-74, 62],
        fontSize: 12,
        weight: 700,
        fill: "#f8fafc",
      });

      const summary = g.text("summary", {
        content: "Coastal breeze · 68% RH",
        offset: [-54, 82],
        fontSize: 11,
        weight: 500,
        fill: "#cbd5e1",
      });

      const degrees = g.text("degrees", {
        content: "19°",
        offset: [112, 72],
        fontSize: 30,
        weight: 700,
        fill: "#ffffff",
      });

      return { sky, footer, city, summary, degrees };
    },
  );

  return { card, temp };
});

export const weatherChecks = [
  check("Sky card stays on stage", onStage(weather.refs.card.sky)),
  check(
    "City fits inside card",
    inside(weather.refs.card.city, weather.refs.card.sky),
  ),
  check(
    "Degrees fits inside card",
    inside(weather.refs.card.degrees, weather.refs.card.sky),
  ),
  check(
    "Footer text is legible across all temperatures",
    legible({
      layers: [weather.refs.card.city, weather.refs.card.degrees],
      background: weather.refs.card.sky,
    }),
  ),
];
