import { cubic, easing, keyframes, radial, scene, time } from "motionir";
import {
  apart,
  inside,
  left,
  legible,
  onStage,
  readableSize,
  right,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const TRACK_WIDTH = 240;
const MIN_FILL = 46;
const SQUASH = 0.68;
const tones = { amber: "#fbbf24", rose: "#fb7185", sky: "#38bdf8" } as const;
const toneNames = ["amber", "rose", "sky"] as const;
const chipX = { amber: 40, rose: 74, sky: 108 } as const;

const glow = (color: `#${string}`) =>
  radial([0.5, 0.5], 0.5, [
    [0, `${color}59`],
    [0.55, `${color}1f`],
    [1, `${color}00`],
  ]);

const percentSteps = Array.from(
  { length: 21 },
  (_, i) => [i * 5, `Brightness ${i * 5}%`, easing.step] as const,
);

export const lamp = scene({ size: [360, 440], duration: 4 }, (s) => {
  const power = s.choice("power", ["on", "off"], {
    transition: 0.4,
    ease: cubic(0.3, 0, 0.2, 1),
  });
  const tone = s.choice("tone", toneNames, {
    transition: 0.35,
    ease: easing.inOut,
  });
  const theme = s.choice("theme", ["dark", "light"]);
  const brightness = s.range("brightness", { min: 0, max: 100, initial: 70 });
  const intro = s.span("intro", { duration: 0.7 });
  const breath = s.loop("breath", { period: 3.2 });

  s.rect("backdrop", {
    size: [360, 440],
    offset: [180, 220],
    fill: theme.match({ dark: "#09090b", light: "#e9ebf0" }),
  });

  const card = s.clip(
    "card",
    {
      size: [296, 376],
      radius: 36,
      offset: keyframes(intro, [0, [180, 236], easing.out], [0.7, [180, 220]]),
      opacity: keyframes(intro, [0, 0], [0.4, 1]),
    },
    (g) => {
      const surface = g.rect("surface", {
        size: [296, 376],
        fill: theme.match({ dark: "#18181d", light: "#ffffff" }),
      });

      g.group(
        "ambience",
        { offset: [0, -96], opacity: power.match({ on: 1, off: 0 }) },
        (a) => {
          a.ellipse("halo", {
            size: [460, 460],
            fill: tone.match({
              amber: glow(tones.amber),
              rose: glow(tones.rose),
              sky: glow(tones.sky),
            }),
            opacity: keyframes(brightness, [0, 0.2], [100, 1]),
            scale: keyframes(
              breath,
              [0, [1, 1], easing.inOut],
              [1.6, [1.08, 1.08], easing.inOut],
              [3.2, [1, 1]],
            ),
          });
        },
      );

      const bulb = g.group(
        "bulb",
        {
          offset: [0, -96],
          scale: keyframes(
            time,
            [0.15, [0.6, 0.6], easing.back],
            [0.7, [1, 1]],
          ),
        },
        (b) => {
          const disc = b.ellipse("disc", {
            size: [84, 84],
            fill: power.match({
              on: tone.match(tones),
              off: theme.match({ dark: "#2a2a31", light: "#e4e6eb" }),
            }),
          });
          const ink = power.match({
            on: "#1c1917",
            off: theme.match({ dark: "#71717a", light: "#9ca3af" }),
          });
          b.ellipse("glass", { size: [30, 30], offset: [0, -7], fill: ink });
          b.rect("neck", {
            size: [16, 12],
            radius: 3,
            offset: [0, 8],
            fill: ink,
          });
          b.rect("cap", {
            size: [12, 4],
            radius: 2,
            offset: [0, 19],
            fill: ink,
          });
          return { disc };
        },
      );

      const title = g.text("title", {
        content: "Living Room",
        offset: [0, -20],
        fontSize: 21,
        weight: 700,
        fill: theme.match({ dark: "#fafafa", light: "#111114" }),
      });
      const status = g.text("status", {
        content: power.match({
          on: keyframes(brightness, ...percentSteps),
          off: "Turned off",
        }),
        offset: [0, 6],
        fontSize: 13,
        weight: 500,
        fill: theme.match({ dark: "#a1a1aa", light: "#5b5b66" }),
      });

      const slider = g.clip(
        "slider",
        { size: [TRACK_WIDTH, 48], radius: 16, offset: [0, 64] },
        (t) => {
          const track = t.rect("track", {
            size: [TRACK_WIDTH, 48],
            fill: theme.match({ dark: "#26262d", light: "#eceef2" }),
          });
          const level = t.group(
            "level",
            {
              offset: keyframes(
                brightness,
                [0, [MIN_FILL - TRACK_WIDTH, 0]],
                [100, [0, 0]],
              ),
            },
            (l) => {
              const fill = l.rect("fill", {
                size: [TRACK_WIDTH, 48],
                fill: power.match({
                  on: tone.match(tones),
                  off: theme.match({ dark: "#3f3f46", light: "#cfd3da" }),
                }),
              });
              l.rect("grip", {
                size: [4, 20],
                radius: 2,
                offset: [TRACK_WIDTH / 2 - 12, 0],
                fill: "#1c191766",
              });
              return { fill };
            },
          );
          const sun = t.group("sun", { offset: [-97, 0] }, (u) => {
            u.ellipse("core", { size: [9, 9], fill: "#1c1917" });
            for (let i = 0; i < 8; i++) {
              u.group(`ray-${i}`, { rotate: i * 45 }, (r) => {
                r.rect("beam", {
                  size: [2, 4],
                  radius: 1,
                  offset: [0, -8.5],
                  fill: "#1c1917",
                });
              });
            }
          });
          return { track, level, sun };
        },
      );

      const toggle = g.group("toggle", { offset: [-90, 138] }, (t) => {
        const track = t.rect("track", {
          size: [60, 34],
          radius: 17,
          fill: power.match({
            on: tone.match(tones),
            off: theme.match({ dark: "#3f3f46", light: "#cfd3da" }),
          }),
        });
        const thumb = t.group(
          "thumb",
          {
            offset: power.match({ on: [13, 0], off: [-13, 0] }),
            scale: power.match({ on: [SQUASH, 1], off: [1 / SQUASH, 1] }),
          },
          (k) => {
            const knob = k.ellipse("knob", {
              size: [28, 28],
              scale: power.match({ on: [1 / SQUASH, 1], off: [SQUASH, 1] }),
              fill: "#ffffff",
            });
            return { knob };
          },
        );
        return { track, thumb };
      });

      const chips = g.group("chips", { offset: [0, 138] }, (c) => {
        const ring = c.ellipse("ring", {
          size: [30, 30],
          offset: tone.match({
            amber: [chipX.amber, 0],
            rose: [chipX.rose, 0],
            sky: [chipX.sky, 0],
          }),
          stroke: {
            width: 2,
            color: theme.match({ dark: "#fafafa", light: "#111114" }),
          },
        });
        for (const name of toneNames) {
          c.ellipse(name, {
            size: [20, 20],
            offset: [chipX[name], 0],
            fill: tones[name],
          });
        }
        return { ring };
      });

      return { surface, bulb, title, status, slider, toggle, chips };
    },
  );

  return { card, power, tone, theme, brightness };
});

const { card } = lamp.refs;

export const lampChecks = [
  check("Card stays on stage through the intro", onStage(card.surface)),
  check(
    "Toggle thumb travels only between the two ends of its track",
    within(card.toggle.thumb, "offset", [
      [-13, 0],
      [13, 0],
    ]),
  ),
  check(
    "Slider always shows at least the sun icon's worth of fill",
    right(card.slider.level.fill).sub(left(card.slider.track)).ge(MIN_FILL),
  ),
  check(
    "Sun icon sits inside the slider track",
    inside(card.slider.sun, card.slider.track),
  ),
  check(
    "Title and status are legible in both themes",
    legible({
      layers: [card.title, card.status],
      background: card.surface,
    }),
  ),
  check(
    "Bulb, title, status and slider never collide",
    apart(card.bulb.disc, card.title, card.status, card.slider.track),
  ),
  check(
    "Tone ring stays inside the card for every tone",
    inside(card.chips.ring, card.surface),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
