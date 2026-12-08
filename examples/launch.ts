import {
  capabilities,
  easing,
  keyframes,
  linear,
  scene,
  time,
  type Binding,
  type PaintInput,
  type Scope,
  type Vec,
} from "motionir";
import {
  apart,
  inside,
  legible,
  onStage,
  readableSize,
  shown,
  speedLimit,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";
import { at, intervals, track } from "motionir/query";
import type { Demo } from "./demo.ts";
import { box, spans } from "./format.ts";

type Locale = "en" | "de" | "ja";
type Strings = Readonly<Record<Locale, string>>;

const ink = { light: "#0a0a0a", dark: "#fafafa" } as const;
const surface = { light: "#ffffff", dark: "#171717" } as const;
const gray = { light: "#6b6b6b", dark: "#a3a3a3" } as const;
const violet = "#7c3aed" as const;

const features: ReadonlyArray<{
  readonly title: Strings;
  readonly body: Strings;
  readonly color: `#${string}`;
}> = [
  {
    title: { en: "Live", de: "Live", ja: "ライブ" },
    body: {
      en: "Every event, now",
      de: "Jedes Ereignis live",
      ja: "すべてを即座に",
    },
    color: violet,
  },
  {
    title: { en: "Funnels", de: "Trichter", ja: "ファネル" },
    body: {
      en: "See where users drop",
      de: "Wo Nutzer abspringen",
      ja: "離脱を可視化",
    },
    color: "#0ea5e9",
  },
  {
    title: { en: "Alerts", de: "Warnungen", ja: "アラート" },
    body: {
      en: "Know before users do",
      de: "Sie wissen es zuerst",
      ja: "先に気づく",
    },
    color: "#f97316",
  },
  {
    title: { en: "Private", de: "Privat", ja: "プライベート" },
    body: {
      en: "No cookies needed",
      de: "Keine Cookies nötig",
      ja: "Cookie不要",
    },
    color: "#16a34a",
  },
];

const captions = [
  ["Meet Pulse.", 0.4],
  ["Four tools, one dashboard.", 2.2],
  ["Three times faster.", 4.4],
  ["Start free today.", 6.5],
] as const;

const stroke = "#80808033" as const;

export const launch = scene({ size: [720, 480], duration: 10 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.8 });
  const subtitle = s.span("subtitle", { after: intro, duration: 0.5 });
  const cards = s.stagger("features", {
    count: 4,
    start: 2.2,
    duration: 0.5,
    step: 0.25,
  });
  const stats = s.span("stats-in", { start: 4.4, duration: 0.6 });
  const cta = s.span("cta-in", { start: 6.5, duration: 0.6 });
  const glow = s.loop("glow", { period: 3 });
  const locale = s.choice("locale", ["en", "de", "ja"], { transition: 0.2 });
  const theme = s.choice("theme", ["light", "dark"]);

  const label = (
    g: Scope,
    id: string,
    strings: Strings,
    props: {
      fontSize: number;
      weight?: number;
      fill: Binding<PaintInput>;
      offset?: Vec;
      visible?: Binding<boolean>;
    },
  ) => g.text(id, { content: locale.match(strings), ...props });

  const backdrop = s.rect("backdrop", {
    size: [720, 480],
    offset: [360, 240],
    fill: theme.match({ light: "#f5f5f5", dark: "#0a0a0a" }),
  });
  const safe = s.rect("safe-area", { size: [648, 432], offset: [360, 240] });

  const logo = s.group(
    "logo",
    { offset: [60, 44], visible: intro.started },
    (g) => {
      g.ellipse("mark", { size: [28, 28], fill: violet });
      const pulse = g.path("pulse", {
        points: [
          [-9, 0],
          [-4, 0],
          [-1, -7],
          [3, 7],
          [6, 0],
          [9, 0],
        ],
        stroke: { color: "#ffffff", width: 2 },
        rotate: keyframes(glow, [0, 0], [3, 360]),
      });
      const word = g.text("wordmark", {
        content: "Pulse",
        offset: [40, 0],
        fontSize: 15,
        weight: 600,
        fill: theme.match(ink),
      });
      return { pulse, word };
    },
  );

  const hero = s.group(
    "hero",
    {
      offset: keyframes(intro, [0, [360, 110], easing.out], [0.25, [360, 125]]),
      opacity: keyframes(intro, [0, 0.2], [0.25, 1]),
    },
    (g) => {
      const card = g.rect("card", {
        size: [460, 130],
        radius: 16,
        fill: theme.match(surface),
        stroke: { color: stroke, width: 1 },
      });
      const headline = label(
        g,
        "headline",
        {
          en: "Introducing Pulse",
          de: "Wir stellen vor: Pulse",
          ja: "Pulse 登場",
        },
        { fontSize: 36, weight: 700, fill: theme.match(ink), offset: [0, -14] },
      );
      const sub = label(
        g,
        "sub",
        {
          en: "Realtime analytics for every app",
          de: "Echtzeit-Analysen für jede einzelne Anwendung",
          ja: "すべてのアプリにリアルタイム分析",
        },
        {
          fontSize: 15,
          fill: theme.match(gray),
          offset: [0, 26],
          visible: subtitle.started,
        },
      );
      return { card, headline, sub };
    },
  );

  const tiles = features.map((feature, i) =>
    s.group(
      `feature${i}`,
      {
        offset: keyframes(
          cards[i]!,
          [0, [135 + i * 150, 340], easing.out],
          [0.5, [135 + i * 150, 300]],
        ),
        opacity: keyframes(cards[i]!, [0, 0], [0.5, 1]),
      },
      (g) => {
        const panel = g.rect("panel", {
          size: [140, 108],
          radius: 12,
          fill: theme.match(surface),
          stroke: { color: stroke, width: 1 },
        });
        g.ellipse("icon", {
          size: [24, 24],
          offset: [-46, -30],
          fill: feature.color,
        });
        const title = label(g, "title", feature.title, {
          fontSize: 14,
          weight: 600,
          fill: theme.match(ink),
          offset: [0, -2],
        });
        const body = label(g, "body", feature.body, {
          fontSize: 12,
          fill: theme.match(gray),
          offset: [0, 24],
        });
        return { panel, title, body };
      },
    ),
  );

  const statBar = s.group(
    "stats",
    {
      offset: keyframes(stats, [0, [360, 232], easing.out], [0.6, [360, 216]]),
      opacity: keyframes(stats, [0, 0], [0.3, 1]),
    },
    (g) => {
      const bg = g.rect("bg", {
        size: [300, 48],
        radius: 12,
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, "#6d28d9"],
            [1, violet],
          ],
        ),
      });
      const number = g.text("number", {
        content: "3× faster",
        offset: [0, -9],
        fontSize: 24,
        weight: 700,
        fill: "#ffffff",
      });
      const note = g.text("note", {
        content: "than our last release",
        offset: [0, 15],
        fontSize: 12,
        fill: "#ede9fe",
      });
      return { bg, number, note };
    },
  );

  const button = s.group(
    "cta",
    { offset: [360, 392], opacity: keyframes(cta, [0, 0], [0.6, 1]) },
    (g) => {
      const bg = g.rect("bg", {
        size: [180, 44],
        radius: 22,
        fill: theme.match(ink),
      });
      const text = label(
        g,
        "label",
        { en: "Start free", de: "Kostenlos starten", ja: "無料で始める" },
        {
          fontSize: 15,
          weight: 600,
          fill: theme.match({ light: "#ffffff", dark: "#0a0a0a" }),
        },
      );
      return { bg, text };
    },
  );

  const url = s.text("url", {
    content: "pulse.dev/start",
    offset: [360, 422],
    fontSize: 12,
    fill: theme.match(gray),
    visible: cta.started,
  });

  const bar = s.group(
    "captions",
    {
      offset: [360, 452],
      opacity: keyframes(time, [0, 0, easing.step], [0.4, 1]),
    },
    (g) => {
      const back = g.rect("bar", {
        size: [440, 28],
        radius: 6,
        fill: "#000000b3",
      });
      const line = g.text("line", {
        content: keyframes(
          time,
          ...captions.map(([line, from]) => [from, line, easing.step] as const),
        ),
        fontSize: 13,
        fill: "#ffffff",
      });
      return { back, line };
    },
  );

  return {
    backdrop,
    safe,
    logo,
    hero,
    tiles,
    statBar,
    button,
    url,
    bar,
    locale,
    theme,
  };
});

const { refs } = launch;

export const launchChecks = [
  check(
    "Wordmark is legible",
    legible({ layers: [refs.logo.word], background: refs.backdrop }),
  ),
  check(
    "Logo mark turns within 0–360°",
    within(refs.logo.pulse, "rotate", [0, 360]),
  ),
  check("Logo stays in the safe area", inside(refs.logo, refs.safe)),
  check(
    "Headline fits the hero card",
    inside(refs.hero.headline, refs.hero.card),
  ),
  check("Subtitle fits the hero card", inside(refs.hero.sub, refs.hero.card)),
  check(
    "Headline clears the subtitle",
    apart(refs.hero.headline, refs.hero.sub),
  ),
  check(
    "Hero text is legible",
    legible({
      layers: [refs.hero.headline, refs.hero.sub],
      background: refs.hero.card,
    }),
  ),
  check("Hero stays on stage", onStage(refs.hero)),
  ...refs.tiles.flatMap((tile, i) => [
    check(`Feature ${i + 1} copy fits its card`, inside(tile.body, tile.panel)),
    check(
      `Feature ${i + 1} title clears its copy`,
      apart(tile.title, tile.body),
    ),
    check(
      `Feature ${i + 1} text is legible`,
      legible({ layers: [tile.title, tile.body], background: tile.panel }),
    ),
  ]),
  check("Feature cards never overlap", apart(...refs.tiles)),
  ...refs.tiles.map((tile, i) =>
    check(`Feature ${i + 1} motion is calm`, speedLimit(tile, { max: 1200 }), {
      severity: "warning",
    }),
  ),
  check(
    "Stats copy fits the bar",
    inside(refs.statBar.number, refs.statBar.bg),
  ),
  check("Stats note fits the bar", inside(refs.statBar.note, refs.statBar.bg)),
  check(
    "Stats text is legible",
    legible({
      layers: [refs.statBar.number, refs.statBar.note],
      background: refs.statBar.bg,
    }),
  ),
  check("Stats clear the hero", apart(refs.statBar, refs.hero.card)),
  check("CTA label fits the button", inside(refs.button.text, refs.button.bg)),
  check(
    "CTA label is legible",
    legible({ layers: [refs.button.text], background: refs.button.bg }),
  ),
  check(
    "Caption is legible",
    legible({ layers: [refs.bar.line], background: refs.bar.back }),
  ),
  check("Captions clear the CTA", apart(refs.bar, refs.button, refs.url)),
  check(
    "URL is legible",
    legible({ layers: [refs.url], background: refs.backdrop }),
  ),
  check("Text is large enough", readableSize({ min: 12 }), {
    severity: "warning",
  }),
];

export const demo: Demo = {
  title: "Launch",
  scene: launch,
  checks: launchChecks,
  facts: () => {
    const caps = capabilities(launch);
    const turn = track(launch, refs.logo.pulse, "rotate");
    return [
      ["stats visible", spans(intervals(launch, shown(refs.statBar)).during)],
      ["hero bounds at 1.0s", box(at(launch, 1).bounds(refs.hero))],
      [
        "logo mark rotation",
        `${turn.segments.length} segments, exact ${turn.exact}`,
      ],
      ["cta visible", spans(intervals(launch, shown(refs.button)).during)],
      [
        "german headline",
        String(
          at(launch, { time: 3, params: { locale: "de" } }).layer(
            "hero/headline",
          ).content,
        ),
      ],
      [
        "capabilities",
        Object.entries(caps)
          .map(([k, v]) => `${k}=${v}`)
          .join(" "),
      ],
    ];
  },
};
