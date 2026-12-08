import {
  cubic,
  easing,
  keyframes,
  linear,
  scene,
  type Scope,
  type Vec,
} from "motionir";
import {
  and,
  fits,
  inside,
  legible,
  onStage,
  readableSize,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const SCREEN = 320;
const PARALLAX = 70;
const MAX_PEEK = 84;
const steps = ["discover", "collect", "share"] as const;
const accents = {
  discover: "#818cf8",
  collect: "#f472b6",
  share: "#34d399",
} as const;
const copy = {
  discover: ["Find your next read", "Fresh picks, tuned to your taste."],
  collect: ["Build your shelf", "Save what you love in one tap."],
  share: ["Share with friends", "Swap lists with people you trust."],
} as const;

const paged = <T>(at: (active: number) => T) => ({
  discover: at(0),
  collect: at(1),
  share: at(2),
});
const dotX = (active: number, i: number) =>
  -28 + i * 16 + (i > active ? 16 : 0) + (i === active ? 12 : 4);

export const onboarding = scene({ size: [SCREEN, 480], duration: 4 }, (s) => {
  const step = s.choice("step", steps, {
    transition: 0.6,
    ease: cubic(0.4, 0, 0.2, 1),
  });
  const theme = s.choice("theme", ["dark", "light"]);
  const peek = s.range("peek", { min: 0, max: 1, initial: 0 });
  const float = s.loop("float", { period: 3 });
  const typing = s.loop("typing", { period: 1.2 });

  const ink = theme.match({ dark: "#fafafa", light: "#111114" });
  const muted = theme.match({ dark: "#a1a1aa", light: "#52525b" });
  const sway = <T>(from: T, to: T) =>
    keyframes(
      float,
      [0, from, easing.inOut],
      [1.5, to, easing.inOut],
      [3, from],
    );

  const backdrop = s.rect("backdrop", {
    size: [SCREEN, 480],
    offset: [SCREEN / 2, 240],
    fill: theme.match({ dark: "#0b0b0f", light: "#f6f7f9" }),
  });

  const art = {
    discover: (g: Scope) => {
      g.ellipse("globe", {
        size: [132, 132],
        fill: linear(
          [0, 0],
          [1, 1],
          [
            [0, "#a5b4fc"],
            [1, "#4338ca"],
          ],
        ),
      });
      g.ellipse("orbit", {
        size: [176, 176],
        stroke: { width: 2, color: "#818cf866" },
      });
      g.group("needle", { rotate: sway(28, 62) }, (n) => {
        n.path("north", {
          points: [
            [0, -44],
            [11, 0],
            [-11, 0],
          ],
          closed: true,
          fill: "#ffffff",
        });
        n.path("south", {
          points: [
            [0, 44],
            [11, 0],
            [-11, 0],
          ],
          closed: true,
          fill: "#c7d2fe80",
        });
        n.ellipse("pin", { size: [8, 8], fill: "#4338ca" });
      });
      g.group("moon", { rotate: sway(-30, 30) }, (m) => {
        m.ellipse("body", {
          size: [14, 14],
          offset: [0, -88],
          fill: "#e0e7ff",
        });
      });
    },
    collect: (g: Scope) => {
      for (const [name, side, fill] of [
        ["back", -1, "#9d174d"],
        ["middle", 1, "#db2777"],
      ] as const) {
        g.rect(name, {
          size: [86, 116],
          radius: 16,
          offset: [side * 26, 4],
          rotate: sway(side * 10, side * 16),
          fill,
        });
      }
      g.group("front", { offset: sway([0, 0], [0, -8]) }, (f) => {
        f.rect("cover", {
          size: [92, 124],
          radius: 18,
          fill: linear(
            [0, 0],
            [1, 1],
            [
              [0, "#fbcfe8"],
              [1, "#f472b6"],
            ],
          ),
        });
        f.path("bookmark", {
          points: [
            [14, -62],
            [32, -62],
            [32, -30],
            [23, -38],
            [14, -30],
          ],
          closed: true,
          fill: "#ffffff",
        });
        for (const [i, lineWidth] of [52, 36].entries()) {
          f.rect(`line-${i}`, {
            size: [lineWidth, 6],
            radius: 3,
            offset: [(lineWidth - 52) / 2, 30 + i * 14],
            fill: "#9d174d99",
          });
        }
      });
    },
    share: (g: Scope) => {
      g.group("theirs", { offset: sway([-22, -30], [-22, -36]) }, (b) => {
        b.rect("bubble", { size: [112, 60], radius: 24, fill: "#10b981" });
        b.rect("tail", {
          size: [22, 22],
          radius: 6,
          offset: [-40, 22],
          fill: "#10b981",
        });
        for (let i = 0; i < 3; i++) {
          b.ellipse(`dot-${i}`, {
            size: [10, 10],
            fill: "#ffffff",
            offset: keyframes(
              typing,
              [i * 0.15, [(i - 1) * 20, 0], easing.out],
              [i * 0.15 + 0.2, [(i - 1) * 20, -8], easing.in],
              [i * 0.15 + 0.4, [(i - 1) * 20, 0]],
            ),
          });
        }
      });
      g.group("yours", { offset: sway([30, 40], [30, 46]) }, (b) => {
        b.rect("bubble", { size: [96, 52], radius: 22, fill: "#a7f3d0" });
        b.rect("tail", {
          size: [20, 20],
          radius: 6,
          offset: [34, 18],
          fill: "#a7f3d0",
        });
        for (const [i, lineWidth] of [56, 36].entries()) {
          b.rect(`line-${i}`, {
            size: [lineWidth, 6],
            radius: 3,
            offset: [(lineWidth - 56) / 2, -6 + i * 13],
            fill: "#047857",
          });
        }
      });
    },
  };

  const drag = s.group(
    "drag",
    { offset: keyframes(peek, [0, [0, 0]], [1, [-MAX_PEEK, 0]]) },
    (d) => {
      const strip = d.group(
        "strip",
        { offset: step.match(paged((active): Vec => [-active * SCREEN, 0])) },
        (g) => {
          const slides = steps.map((name, i) =>
            g.group(name, { offset: [SCREEN / 2 + i * SCREEN, 0] }, (slide) => {
              slide.group(
                "art",
                {
                  offset: step.match(
                    paged((active): Vec => [(i - active) * PARALLAX, 168]),
                  ),
                },
                art[name],
              );
              const title = slide.text("title", {
                content: copy[name][0],
                offset: [0, 300],
                fontSize: 24,
                weight: 700,
                fill: ink,
              });
              const body = slide.text("body", {
                content: copy[name][1],
                offset: [0, 332],
                fontSize: 15,
                weight: 500,
                fill: muted,
              });
              return { title, body };
            }),
          );
          return { slides };
        },
      );
      return { strip };
    },
  );

  const skip = s.text("skip", {
    content: "Skip",
    offset: [SCREEN - 40, 36],
    fontSize: 15,
    weight: 600,
    fill: muted,
    visible: step.is("discover", "collect"),
  });

  const dots = steps.map((name, i) =>
    s.rect(`dot-${name}`, {
      radius: 4,
      size: step.match(paged((active): Vec => [i === active ? 24 : 8, 8])),
      offset: step.match(
        paged((active): Vec => [SCREEN / 2 + dotX(active, i), 384]),
      ),
      fill: step.match(
        paged((active) => (i === active ? accents[name] : "#71717a")),
      ),
    }),
  );

  const cta = s.group("cta", { offset: [SCREEN / 2, 432] }, (g) => {
    const pill = g.rect("pill", {
      size: step.match({ share: [200, 52] }, { default: [132, 52] }),
      radius: 26,
      fill: theme.match({ dark: "#fafafa", light: "#111114" }),
    });
    const label = g.text("label", {
      content: step.match({ share: "Get started" }, { default: "Next" }),
      fontSize: 16,
      weight: 700,
      fill: theme.match({ dark: "#111114", light: "#fafafa" }),
    });
    return { pill, label };
  });

  return { backdrop, drag, skip, dots, cta, step, theme, peek };
});

const { backdrop, drag, skip, dots, cta } = onboarding.refs;
const { strip } = drag;
const words = strip.slides.flatMap((slide) => [slide.title, slide.body]);

export const onboardingChecks = [
  check(
    "Paging never scrolls past the first or last slide",
    within(strip, "offset", [
      [-(steps.length - 1) * SCREEN, 0],
      [0, 0],
    ]),
  ),
  check(
    "Dragging peeks at most a quarter of the next slide",
    within(drag, "offset", [
      [-MAX_PEEK, 0],
      [0, 0],
    ]),
  ),
  check(
    "Every title and body is legible in both themes",
    legible({ layers: words, background: backdrop }),
  ),
  check(
    "Every title and body leaves 16px side margins",
    and(...words.map((text) => fits(text, backdrop, { padding: [16, 0] }))),
  ),
  check(
    "Page dots only ever stretch between 8 and 24px",
    and(
      ...dots.map((dot) =>
        within(dot, "size", [
          [8, 8],
          [24, 8],
        ]),
      ),
    ),
  ),
  check(
    "Page dots and button stay on stage",
    and(...dots.map((dot) => onStage(dot)), onStage(cta.pill)),
  ),
  check(
    "Button label fits and is legible for every step",
    inside(cta.label, cta.pill).and(
      legible({ layers: [cta.label], background: cta.pill }),
    ),
  ),
  check(
    "Skip is legible and clear of the page",
    legible({ layers: [skip], background: backdrop }).and(onStage(skip)),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
