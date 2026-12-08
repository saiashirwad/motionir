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

const SWATCH_GAP = 44;
const RING = 30;
const TRAY_MARGIN = 9.2;
const spring = cubic(0.34, 1.56, 0.64, 1);
const accents = {
  blue: "#2563eb",
  green: "#15803d",
  violet: "#7c3aed",
} as const;
const accentNames = ["blue", "green", "violet"] as const;

export const bugThemeFade = scene({ size: [360, 280], duration: 3 }, (s) => {
  const theme = s.choice("theme", ["light", "dark"], {
    transition: 0.45,
    ease: cubic(0.3, 0, 0.2, 1),
  });
  const accent = s.choice("accent", accentNames, {
    transition: 0.4,
    ease: spring,
  });
  const textScale = s.range("textScale", { min: 1, max: 1.5, initial: 1 });
  const intro = s.span("intro", { duration: 0.5 });

  s.rect("backdrop", {
    size: [360, 280],
    offset: [180, 140],
    fill: theme.match({ light: "#eef0f4", dark: "#09090b" }),
  });

  const card = s.group(
    "card",
    {
      offset: keyframes(intro, [0, [180, 152], easing.out], [0.5, [180, 140]]),
    },
    (g) => {
      const surface = g.rect("surface", {
        size: [304, 224],
        radius: 28,
        fill: theme.match({ light: "#ffffff", dark: "#18181d" }),
      });
      const title = g.text("title", {
        content: theme.match({ light: "Light mode", dark: "Dark mode" }),
        offset: [0, -68],
        scale: keyframes(textScale, [1, [1, 1]], [1.5, [1.5, 1.5]]),
        fontSize: 20,
        weight: 700,
        fill: theme.match({ light: "#111114", dark: "#fafafa" }),
      });
      const hint = g.text("hint", {
        content: theme.match({
          light: "Bright and crisp for daytime",
          dark: "Easier on the eyes at night",
        }),
        offset: [0, -42],
        fontSize: 13,
        weight: 500,
        fill: theme.match({ light: "#52525b", dark: "#a1a1aa" }),
      });

      const toggle = g.group("toggle", { offset: [0, 4] }, (t) => {
        const track = t.rect("track", {
          size: [76, 42],
          radius: 21,
          fill: "#3f3f46",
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
          fill: "#3f3f46",
        });
        return { track, thumb };
      });

      const palette = g.group("palette", { offset: [0, 68] }, (p) => {
        const tray = p.rect("tray", {
          size: [2 * (SWATCH_GAP + RING / 2 + TRAY_MARGIN), 44],
          radius: 22,
          fill: theme.match({ light: "#eef0f4", dark: "#26262d" }),
        });
        const ring = p.ellipse("ring", {
          size: [RING, RING],
          offset: accent.match({
            blue: [-SWATCH_GAP, 0],
            green: [0, 0],
            violet: [SWATCH_GAP, 0],
          }),
          fill: theme.match({ light: "#ffffff", dark: "#52525b" }),
        });
        for (const [i, name] of accentNames.entries()) {
          p.ellipse(name, {
            size: [20, 20],
            offset: [(i - 1) * SWATCH_GAP, 0],
            fill: accents[name],
          });
        }
        return { tray, ring };
      });

      return { surface, title, hint, toggle, palette };
    },
  );

  return { card, theme, accent, textScale };
});

const { card } = bugThemeFade.refs;

export const bugThemeFadeChecks = [
  check(
    "BUG: title and hint stay legible while the theme cross-fades",
    legible({ layers: [card.title, card.hint], background: card.surface }),
  ),
  check(
    "BUG: accent ring stays inside its tray, even when taps interrupt the spring",
    inside(card.palette.ring, card.palette.tray),
  ),
  check(
    "BUG: title never touches the hint at any text scale",
    apart(card.title, card.hint),
  ),
  check("Card stays on stage through the intro", onStage(card.surface)),
  check(
    "Title and hint fit inside the card in both themes, at any text scale",
    inside(card.title, card.surface).and(inside(card.hint, card.surface)),
  ),
  check(
    "Hint, toggle and palette never collide",
    apart(card.hint, card.toggle.track, card.palette.tray),
  ),
  check(
    "Thumb travels only between the two ends of its track",
    within(card.toggle.thumb, "offset", [
      [-17, 0],
      [17, 0],
    ]),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
