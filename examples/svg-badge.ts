import { easing, keyframes, linear, path, radial, scene, time } from "motionir";
import { inside, legible, onStage } from "motionir/expr";
import { check } from "motionir/prove";

export const badge = scene({ size: [420, 220], duration: 4 }, (s) => {
  const enter = s.span("enter", { start: 0, duration: 0.7 });
  const copyIn = s.span("copy-in", { after: enter, gap: -0.2, duration: 0.6 });
  const orbit = s.loop("orbit", { period: 2 });
  const pulse = s.loop("pulse", { period: 2 });
  const accent = s.choice("accent", ["indigo", "emerald"], { transition: 0.3 });

  const bg = s.rect("bg", {
    size: [420, 220],
    offset: [210, 110],
    fill: linear(
      [0, 0],
      [1, 1],
      [
        [0, "#09090b"],
        [1, "#18181b"],
      ],
    ),
  });

  const card = s.clip(
    "card",
    {
      offset: keyframes(enter, [0, [210, 126], easing.out], [0.7, [210, 110]]),
      opacity: keyframes(enter, [0, 0, easing.out], [0.5, 1]),
      size: [360, 156],
      radius: 20,
    },
    (g) => {
      const surface = g.rect("surface", {
        size: [360, 156],
        radius: 20,
        fill: accent.match({
          indigo: linear(
            [0, 0],
            [1, 1],
            [
              [0, "#1e1b4b"],
              [1, "#0f172a"],
            ],
          ),
          emerald: linear(
            [0, 0],
            [1, 1],
            [
              [0, "#064e3b"],
              [1, "#0f172a"],
            ],
          ),
        }),
        stroke: { color: "#ffffff24", width: 1.5 },
      });

      g.ellipse("glow", {
        size: [220, 220],
        offset: keyframes(
          pulse,
          [0, [-110, -40], easing.inOut],
          [1, [-90, -25], easing.inOut],
          [2, [-110, -40]],
        ),
        opacity: keyframes(
          pulse,
          [0, 0.35, easing.inOut],
          [1, 0.6, easing.inOut],
          [2, 0.35],
        ),
        fill: accent.match({
          indigo: radial([0.5, 0.5], 0.5, [
            [0, "#818cf888"],
            [1, "#818cf800"],
          ]),
          emerald: radial([0.5, 0.5], 0.5, [
            [0, "#34d39988"],
            [1, "#34d39900"],
          ]),
        }),
      });

      const emblem = g.group("emblem", { offset: [-112, 0] }, (e) => {
        e.ellipse("ring-track", {
          size: [64, 64],
          stroke: { color: "#ffffff26", width: 3 },
        });
        e.path("arc", {
          segments: path().arc([0, 0], 32, -90, 150),
          stroke: {
            width: 3.5,
            color: accent.match({ indigo: "#a5b4fc", emerald: "#6ee7b7" }),
          },
          rotate: keyframes(orbit, [0, 0], [2, 360]),
        });
        e.ellipse("core", {
          size: [18, 18],
          scale: keyframes(
            pulse,
            [0, [0.85, 0.85], easing.inOut],
            [1, [1.15, 1.15], easing.inOut],
            [2, [0.85, 0.85]],
          ),
          fill: accent.match({ indigo: "#818cf8", emerald: "#34d399" }),
        });
      });

      const title = g.text("title", {
        content: "MotionIR -> SVG",
        offset: keyframes(copyIn, [0, [48, -10], easing.out], [0.6, [36, -18]]),
        visible: copyIn.started,
        fontSize: 22,
        weight: 700,
        fill: "#f8fafc",
      });

      const subtitle = g.text("subtitle", {
        content: keyframes(
          time,
          [0, "Declarative SMIL curves", easing.step],
          [2, "Clips, arcs & gradients", easing.step],
        ),
        offset: [36, 14],
        visible: copyIn.started,
        fontSize: 13,
        weight: 500,
        fill: "#cbd5e1",
      });

      const progress = g.rect("progress", {
        size: keyframes(time, [0, [0, 3]], [4, [360, 3]]),
        offset: keyframes(time, [0, [-180, 76.5]], [4, [0, 76.5]]),
        fill: accent.match({
          indigo: linear(
            [0, 0],
            [1, 0],
            [
              [0, "#6366f1"],
              [1, "#38bdf8"],
            ],
          ),
          emerald: linear(
            [0, 0],
            [1, 0],
            [
              [0, "#10b981"],
              [1, "#38bdf8"],
            ],
          ),
        }),
      });

      return { surface, emblem, title, subtitle, progress };
    },
  );

  return { bg, card, accent };
});

export const badgeChecks = [
  check("Card stays on stage", onStage(badge.refs.card)),
  check(
    "Title stays inside card",
    inside(badge.refs.card.title, badge.refs.card.surface),
  ),
  check(
    "Subtitle stays inside card",
    inside(badge.refs.card.subtitle, badge.refs.card.surface),
  ),
  check(
    "Text is legible",
    legible({
      layers: [badge.refs.card.title, badge.refs.card.subtitle],
      background: badge.refs.card.surface,
    }),
  ),
];
