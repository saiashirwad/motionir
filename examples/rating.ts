import { easing, keyframes, path, scene, type Vec } from "motionir";
import {
  and,
  apart,
  inside,
  legible,
  onStage,
  readableSize,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const STAR = 38;
const STARS = 5;
const SMILE = 38;
const FEATURE = "#1c1917";
const tones = { amber: "#fbbf24", rose: "#fb7185", violet: "#a78bfa" } as const;

const starShape = Array.from({ length: 10 }, (_, i): Vec => {
  const radius = i % 2 === 0 ? STAR / 2 : STAR / 5;
  const angle = (i * Math.PI) / 5 - Math.PI / 2;
  return [radius * Math.cos(angle), radius * Math.sin(angle) + 1.5];
});
const star = starShape
  .reduce((p, point, i) => (i === 0 ? p.move(point) : p.line(point)), path())
  .close();

const verdicts = [
  [0, "Tap a star to rate"],
  [0.5, "Terrible"],
  [1.5, "Not great"],
  [2.5, "It was okay"],
  [3.5, "Pretty good"],
  [4.5, "Loved it!"],
] as const;
const scoreSteps = Array.from(
  { length: STARS * 2 + 1 },
  (_, i) => [i / 2, `${(i / 2).toFixed(1)} out of 5`, easing.step] as const,
);

export const rating = scene({ size: [360, 320], duration: 4 }, (s) => {
  const tone = s.choice("tone", ["amber", "rose", "violet"], {
    transition: 0.3,
  });
  const density = s.choice("density", ["comfortable", "compact"], {
    transition: 0.35,
    ease: easing.inOut,
  });
  const theme = s.choice("theme", ["dark", "light"]);
  const score = s.range("score", { min: 0, max: STARS, initial: 4 });
  const intro = s.span("intro", { duration: 0.6 });
  const pops = s.stagger("pop", {
    count: STARS,
    start: 0.3,
    step: 0.07,
    duration: 0.45,
  });
  const blink = s.loop("blink", { period: 2.8 });

  s.rect("backdrop", {
    size: [360, 320],
    offset: [180, 160],
    fill: theme.match({ dark: "#09090b", light: "#eef0f4" }),
  });

  const card = s.group(
    "card",
    {
      offset: keyframes(intro, [0, [180, 176], easing.out], [0.6, [180, 160]]),
      opacity: keyframes(intro, [0, 0], [0.35, 1]),
    },
    (g) => {
      const surface = g.rect("surface", {
        size: [304, 256],
        radius: 32,
        fill: theme.match({ dark: "#18181d", light: "#ffffff" }),
      });

      const face = g.group("face", { offset: [0, -70] }, (f) => {
        const head = f.ellipse("head", {
          size: [60, 60],
          fill: keyframes(
            score,
            [0, "#a1a1aa"],
            [0.5, "#f87171"],
            [2.5, "#fbbf24"],
            [STARS, "#4ade80"],
          ),
        });
        for (const side of [-1, 1]) {
          f.ellipse(`eye-${side < 0 ? "left" : "right"}`, {
            size: [7, 9],
            offset: [side * 10, -7],
            fill: FEATURE,
            scale: keyframes(
              blink,
              [2.5, [1, 1], easing.inOut],
              [2.62, [1, 0.1], easing.inOut],
              [2.76, [1, 1]],
            ),
          });
        }
        f.rect("lips", {
          size: [12, 4],
          offset: [0, 11],
          fill: FEATURE,
        });
        const corners = ([-1, 1] as const).map((side) =>
          f.group(
            `corner-${side < 0 ? "left" : "right"}`,
            {
              offset: [side * 5, 11],
              rotate: keyframes(
                score,
                [0, 0],
                [0.5, side * SMILE],
                [STARS, -side * SMILE],
              ),
            },
            (c) => {
              c.rect("stroke", {
                size: [11, 4],
                radius: 2,
                offset: [side * 4.5, 0],
                fill: FEATURE,
              });
            },
          ),
        );
        return { head, corners };
      });

      const verdict = g.text("verdict", {
        content: keyframes(
          score,
          ...verdicts.map(([at, text]) => [at, text, easing.step] as const),
        ),
        offset: [0, -12],
        fontSize: 20,
        weight: 700,
        fill: theme.match({ dark: "#fafafa", light: "#111114" }),
      });
      const tally = g.text("tally", {
        content: keyframes(score, ...scoreSteps),
        offset: [0, 14],
        fontSize: 13,
        weight: 500,
        fill: theme.match({ dark: "#a1a1aa", light: "#52525b" }),
      });

      const row = g.group("row", { offset: [0, 74] }, (r) => {
        const stars = pops.map((pop, i) =>
          r.group(
            `star-${i}`,
            {
              offset: density.match({
                comfortable: [(i - 2) * 50, 0],
                compact: [(i - 2) * 38, 0],
              }),
              scale: density.match({
                comfortable: [1, 1],
                compact: [0.8, 0.8],
              }),
            },
            (slot) => {
              const body = slot.group(
                "body",
                {
                  scale: keyframes(
                    pop,
                    [0, [0, 0], easing.back],
                    [0.45, [1, 1]],
                  ),
                },
                (b) => {
                  const empty = b.path("empty", {
                    segments: star,
                    fill: theme.match({ dark: "#393942", light: "#e1e4ea" }),
                  });
                  const reveal = b.clip(
                    "reveal",
                    {
                      size: keyframes(
                        score,
                        [i, [0, STAR + 4]],
                        [i + 1, [STAR, STAR + 4]],
                      ),
                      offset: keyframes(
                        score,
                        [i, [-STAR / 2, 0]],
                        [i + 1, [0, 0]],
                      ),
                    },
                    (c) => {
                      c.path("full", {
                        segments: star,
                        fill: tone.match(tones),
                        offset: keyframes(
                          score,
                          [i, [STAR / 2, 0]],
                          [i + 1, [0, 0]],
                        ),
                      });
                    },
                  );
                  return { empty, reveal };
                },
              );
              return { body };
            },
          ),
        );
        return { stars };
      });

      return { surface, face, verdict, tally, row };
    },
  );

  return { card, tone, density, theme, score };
});

const { card } = rating.refs;
const bodies = card.row.stars.map((slot) => slot.body);
const outlines = bodies.map((body) => body.empty);

export const ratingChecks = [
  check("Card stays on stage through the intro", onStage(card.surface)),
  check(
    "Every star stays inside the card as it pops in, at either density",
    and(...outlines.map((outline) => inside(outline, card.surface))),
  ),
  check(
    "Face, verdict and tally never collide",
    apart(card.face.head, card.verdict, card.tally),
  ),
  check(
    "No star touches the tally, even at the top of its pop",
    and(...outlines.map((outline) => apart(outline, card.tally))),
  ),
  check(
    "Verdict and tally are legible in both themes",
    legible({ layers: [card.verdict, card.tally], background: card.surface }),
  ),
  check(
    "Every verdict fits inside the card",
    inside(card.verdict, card.surface),
  ),
  check(
    "No star ever fills wider than its outline",
    and(
      ...bodies.map((body) =>
        within(body.reveal, "size", [
          [0, STAR + 4],
          [STAR, STAR + 4],
        ]),
      ),
    ),
  ),
  check(
    "Mouth corners never bend past a full smile or frown",
    and(
      ...card.face.corners.map((corner) =>
        within(corner, "rotate", [-SMILE, SMILE]),
      ),
    ),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
