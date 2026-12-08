import { cubic, easing, keyframes, scene } from "motionir";
import {
  apart,
  inside,
  legible,
  onStage,
  readableSize,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const FADE = 0.45;
const accents = {
  blue: "#2563eb",
  green: "#15803d",
  violet: "#7c3aed",
} as const;

export const bugThemeFade = scene({ size: [360, 240], duration: 3 }, (s) => {
  const theme = s.choice("theme", ["light", "dark"], {
    transition: FADE,
    ease: cubic(0.3, 0, 0.2, 1),
  });
  const accent = s.choice("accent", ["blue", "green", "violet"]);
  const intro = s.span("intro", { duration: 0.5 });

  s.rect("backdrop", {
    size: [360, 240],
    offset: [180, 120],
    fill: theme.match({ light: "#eef0f4", dark: "#09090b" }),
  });

  const card = s.group(
    "card",
    {
      offset: keyframes(intro, [0, [180, 132], easing.out], [0.5, [180, 120]]),
    },
    (g) => {
      const surface = g.rect("surface", {
        size: [304, 168],
        radius: 28,
        fill: theme.match({ light: "#ffffff", dark: "#18181d" }),
      });
      const title = g.text("title", {
        content: theme.match({ light: "Light mode", dark: "Dark mode" }),
        offset: [0, -44],
        fontSize: 20,
        weight: 700,
        fill: theme.match({ light: "#111114", dark: "#fafafa" }),
      });
      const hint = g.text("hint", {
        content: theme.match({
          light: "Bright and crisp for daytime",
          dark: "Easier on the eyes at night",
        }),
        offset: [0, -18],
        fontSize: 13,
        weight: 500,
        fill: theme.match({ light: "#52525b", dark: "#a1a1aa" }),
      });

      const toggle = g.group("toggle", { offset: [0, 38] }, (t) => {
        const track = t.rect("track", {
          size: [76, 42],
          radius: 21,
          fill: accent.match(accents),
        });
        const thumb = t.ellipse("thumb", {
          size: [34, 34],
          offset: theme.match({ light: [-17, 0], dark: [17, 0] }),
          fill: "#ffffff",
        });
        t.ellipse("crater", {
          size: [26, 26],
          offset: theme.match({ light: [-17, 0], dark: [9, -6] }),
          scale: theme.match({ light: [0, 0], dark: [1, 1] }),
          fill: accent.match(accents),
        });
        return { track, thumb };
      });

      return { surface, title, hint, toggle };
    },
  );

  return { card, theme, accent };
});

const { card } = bugThemeFade.refs;

export const bugThemeFadeChecks = [
  check(
    "BUG: title and hint stay legible while the theme cross-fades",
    legible({ layers: [card.title, card.hint], background: card.surface }),
  ),
  check("Card stays on stage through the intro", onStage(card.surface)),
  check(
    "Title, hint and toggle never collide",
    apart(card.title, card.hint, card.toggle.track),
  ),
  check(
    "Title and hint fit inside the card in both themes",
    inside(card.title, card.surface).and(inside(card.hint, card.surface)),
  ),
  check(
    "Thumb travels only between the two ends of its track",
    within(card.toggle.thumb, "offset", [
      [-17, 0],
      [17, 0],
    ]),
  ),
  check(
    "Thumb stays inside its track",
    inside(card.toggle.thumb, card.toggle.track),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
