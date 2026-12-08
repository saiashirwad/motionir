import {
  cubic,
  easing,
  keyframes,
  path,
  scene,
  time,
  type Vec,
} from "motionir";
import {
  and,
  inside,
  legible,
  not,
  onStage,
  readableSize,
  settled,
  shown,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const ICON_X = -46;
const COUNT_X = 36;
const ROLL = 34;
const NEUTRAL = "#8b8b96";
const tones = {
  rose: "#f43f5e",
  amber: "#f59e0b",
  violet: "#8b5cf6",
  sky: "#0ea5e9",
} as const;
const sparkTones = {
  rose: "#fda4af",
  amber: "#fde68a",
  violet: "#c4b5fd",
  sky: "#7dd3fc",
} as const;

const polygon = (points: ReadonlyArray<Vec>) =>
  points
    .reduce((p, point, i) => (i === 0 ? p.move(point) : p.line(point)), path())
    .close();

const star = Array.from({ length: 10 }, (_, i): Vec => {
  const radius = i % 2 === 0 ? 14 : 6;
  const angle = (i * Math.PI) / 5 - Math.PI / 2;
  return [radius * Math.cos(angle), radius * Math.sin(angle) + 1];
});

const icons = {
  heart: path()
    .move([0, 11.5])
    .cubic([-4, 8], [-13.5, 2], [-13.5, -4.5])
    .cubic([-13.5, -9], [-10, -12], [-6.2, -12])
    .cubic([-3.6, -12], [-1.3, -10.6], [0, -8.2])
    .cubic([1.3, -10.6], [3.6, -12], [6.2, -12])
    .cubic([10, -12], [13.5, -9], [13.5, -4.5])
    .cubic([13.5, 2], [4, 8], [0, 11.5])
    .close(),
  star: polygon(star),
  bolt: polygon([
    [3, -14],
    [-9, 2],
    [-1, 2],
    [-3, 14],
    [9, -2],
    [1, -2],
  ]),
};

const sparks = Array.from({ length: 8 }, (_, i) => ({
  angle: (i * Math.PI) / 4 + Math.PI / 8,
  size: i % 2 === 0 ? 9 : 6,
  reach: i % 2 === 0 ? 52 : 42,
}));

export const likeButton = scene({ size: [360, 260], duration: 3 }, (s) => {
  const state = s.choice("state", ["off", "on"], {
    transition: 0.6,
    ease: cubic(0.25, 0.1, 0.25, 1),
  });
  const reaction = s.choice("reaction", ["heart", "star", "bolt"], {
    transition: 0.3,
    ease: easing.inOut,
  });
  const tone = s.choice("tone", ["rose", "amber", "violet", "sky"], {
    transition: 0.3,
  });
  const theme = s.choice("theme", ["dark", "light"]);
  const energy = s.range("energy", { min: 0.5, max: 1.5, initial: 1 });
  const nudge = s.loop("nudge", { period: 3 });
  const pop = s.since("pop", state, {
    edge: "enter",
    value: "on",
    duration: 0.6,
  });

  s.rect("backdrop", {
    size: [360, 260],
    offset: [180, 130],
    fill: theme.match({ dark: "#09090b", light: "#f1f2f5" }),
  });

  const button = s.group(
    "button",
    {
      offset: [180, 130],
      scale: keyframes(time, [0, [0.8, 0.8], easing.out], [0.4, [1, 1]]),
    },
    (g) => {
      const pill = g.rect("pill", {
        size: [208, 76],
        radius: 38,
        fill: theme.match({ dark: "#1b1b21", light: "#ffffff" }),
        stroke: {
          width: 1.5,
          color: theme.match({ dark: "#2e2e37", light: "#e2e4ea" }),
        },
      });
      g.rect("wash", {
        size: [208, 76],
        radius: 38,
        fill: tone.match(tones),
        opacity: state.match({ off: 0, on: 0.14 }),
      });

      const burst = g.group(
        "burst",
        {
          offset: [ICON_X, 0],
          scale: keyframes(energy, [0.5, [0.5, 0.5]], [1.5, [1.5, 1.5]]),
          visible: pop.active,
        },
        (b) => {
          const ring = b.ellipse("ring", {
            size: keyframes(pop, [0, [20, 20], easing.out], [0.6, [66, 66]]),
            stroke: {
              width: keyframes(pop, [0, 16, easing.out], [0.6, 0]),
              color: tone.match(tones),
            },
          });
          for (const [i, spark] of sparks.entries()) {
            const [x, y] = [Math.cos(spark.angle), Math.sin(spark.angle)];
            b.group(
              `spark-${i}`,
              {
                offset: keyframes(
                  pop,
                  [0, [x * 18, y * 18], easing.out],
                  [0.6, [x * spark.reach, y * spark.reach]],
                ),
                scale: keyframes(
                  pop,
                  [0, [1, 1]],
                  [0.35, [1.25, 1.25], easing.in],
                  [0.6, [0, 0]],
                ),
              },
              (k) => {
                k.ellipse("dot", {
                  size: [spark.size, spark.size],
                  fill:
                    i % 2 === 0 ? tone.match(tones) : tone.match(sparkTones),
                });
              },
            );
          }
          return { ring };
        },
      );

      const icon = g.group(
        "icon",
        {
          offset: [ICON_X, 0],
          scale: [1.25, 1.25],
          rotate: keyframes(
            nudge,
            [2.3, 0, easing.inOut],
            [2.45, -12, easing.inOut],
            [2.62, 9, easing.inOut],
            [2.78, -4, easing.inOut],
            [2.92, 0],
          ),
        },
        (c) => {
          const fills = (["heart", "star", "bolt"] as const).map((name) =>
            c.group(
              name,
              {
                scale: reaction.match({ [name]: [1, 1] }, { default: [0, 0] }),
              },
              (k) => {
                k.path("outline", {
                  segments: icons[name],
                  stroke: { width: 2, color: NEUTRAL },
                });
                const fill = k.path("fill", {
                  segments: icons[name],
                  fill: tone.match(tones),
                  stroke: { width: 2, color: tone.match(tones) },
                  scale: state.match({ off: [0, 0], on: [1, 1] }),
                });
                return { fill };
              },
            ),
          );
          return { fills };
        },
      );

      const counter = g.clip(
        "counter",
        { size: [92, ROLL], offset: [COUNT_X, 0] },
        (c) => {
          const style = {
            fontSize: 24,
            weight: 700,
            fill: theme.match({ dark: "#f4f4f5", light: "#18181b" }),
          };
          const before = c.text("before", {
            ...style,
            content: "1,284",
            offset: state.match({ off: [0, 0], on: [0, -ROLL] }),
          });
          const after = c.text("after", {
            ...style,
            content: "1,285",
            offset: state.match({ off: [0, ROLL], on: [0, 0] }),
          });
          return { before, after };
        },
      );

      return { pill, burst, icon, counter };
    },
  );

  return { button, state, reaction, tone, theme, energy };
});

const { button, state } = likeButton.refs;

export const likeButtonChecks = [
  check("Button stays on stage through its pop-in", onStage(button.pill)),
  check(
    "Burst never leaves the stage, even at full energy",
    onStage(button.burst),
  ),
  check(
    "Burst is hidden once settled",
    settled(state).implies(not(shown(button.burst))),
  ),
  check(
    "Icon stays inside the pill while it wiggles, for every reaction",
    inside(button.icon, button.pill),
  ),
  check(
    "Both counter digits are legible in both themes",
    legible({
      layers: [button.counter.before, button.counter.after],
      background: button.pill,
    }),
  ),
  check(
    "Counter digits roll exactly one row, never further",
    within(button.counter.before, "offset", [
      [0, -ROLL],
      [0, 0],
    ]).and(
      within(button.counter.after, "offset", [
        [0, 0],
        [0, ROLL],
      ]),
    ),
  ),
  check(
    "No filled icon ever grows past its outline",
    and(
      ...button.icon.fills.map(({ fill }) =>
        within(fill, "scale", [
          [0, 0],
          [1, 1],
        ]),
      ),
    ),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
