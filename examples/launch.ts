import {
  after,
  choice,
  easing,
  ellipse,
  group,
  hex,
  keys,
  loop,
  motion,
  path,
  rect,
  scope,
  span,
  stagger,
  text,
  time,
  when,
  type ChoiceRef,
  type ClockRef,
} from "../src/build.ts";
import { audit } from "../src/lint.ts";
import type { Color, Vec } from "../src/model.ts";
import { apart, inside, onStage, visible, within, type Interval } from "../src/prove.ts";
import type { Demo } from "./demo.ts";
import { legible, readableSize, speedLimit } from "./rules.ts";

type Locale = "en" | "de" | "ja";
type Theme = "light" | "dark";
type Strings = Readonly<Record<Locale, string>>;

const locales = ["en", "de", "ja"] as const;
const ink = { light: hex("#0a0a0a"), dark: hex("#fafafa") };
const surface = { light: hex("#ffffff"), dark: hex("#171717") };
const gray = hex("#8f8f8f");
const violet = hex("#7c3aed");

function* localized(
  strings: Strings,
  locale: ChoiceRef<Locale>,
  style: { readonly fontSize: number; readonly weight?: number; readonly fill: Color | ReturnType<typeof when<Theme, Color>>; readonly offset?: Vec },
) {
  const { offset = [0, 0], fill, fontSize, weight = 400 } = style;
  yield* group(
    "text",
    function* () {
      for (const each of locales) {
        yield* text(each, strings[each], {
          fontSize,
          weight,
          fill,
          opacity: when(locale, { en: each === "en" ? 1 : 0, de: each === "de" ? 1 : 0, ja: each === "ja" ? 1 : 0 }),
        });
      }
    },
    { offset },
  );
}

function* feature(index: number, title: Strings, body: Strings, clock: ClockRef, locale: ChoiceRef<Locale>, theme: ChoiceRef<Theme>) {
  const x = 135 + index * 150;
  yield* group(
    "card",
    function* () {
      yield* rect("panel", { size: [140, 112], radius: 12, fill: when(theme, surface), stroke: { color: hex("#80808033"), width: 1 } });
      yield* ellipse("icon", { size: [24, 24], offset: [-46, -32], fill: [violet, hex("#0ea5e9"), hex("#f97316"), hex("#16a34a")][index]! });
      yield* scope("title", () => localized(title, locale, { fontSize: 14, weight: 600, fill: when(theme, ink), offset: [0, -2] }));
      yield* scope("body", () => localized(body, locale, { fontSize: 12, fill: gray, offset: [0, 22] }));
    },
    { offset: keys(clock, [0, [x, 340], easing.out], [0.5, [x, 300]]), opacity: keys(clock, [0, 0, easing.back], [0.5, 1]) },
  );
}

const built = motion("stage", { size: [720, 480], duration: 10 }, function* () {
  const intro = yield* span("intro", 0, 0.8);
  const subtitle = yield* span("subtitle", after(intro), 0.5);
  const [c0, c1, c2, c3] = yield* stagger("features", { count: 4, start: 2.2, duration: 0.5, step: 0.25 });
  const stats = yield* span("stats", 4.4, 0.6);
  const cta = yield* span("cta", 6.5, 0.6);
  const glow = yield* loop("glow", 3);
  const locale = yield* choice("locale", ["en", "de", "ja"], 0.2);
  const theme = yield* choice("theme", ["light", "dark"], 0.3);

  yield* rect("backdrop", { size: [720, 480], offset: [360, 240], fill: when(theme, { light: hex("#f5f5f5"), dark: hex("#0a0a0a") }) });
  yield* rect("safe-area", { size: [648, 432], offset: [360, 240] });

  yield* group(
    "logo",
    function* () {
      yield* ellipse("mark", { size: [28, 28], fill: violet });
      yield* path("pulse-line", [[-9, 0], [-4, 0], [-1, -7], [3, 7], [6, 0], [9, 0]], { stroke: { color: hex("#ffffff"), width: 2 }, rotate: keys(glow, [0, 0], [3, 360]) });
      yield* text("wordmark", "Pulse", { offset: [40, 0], fontSize: 15, weight: 600, fill: when(theme, ink) });
    },
    { offset: [30, 34], opacity: keys(intro, [0, 0], [0.4, 1]) },
  );

  yield* group(
    "hero",
    function* () {
      yield* rect("hero-card", { size: [460, 150], radius: 16, fill: when(theme, surface), stroke: { color: hex("#80808033"), width: 1 } });
      yield* scope("headline", () =>
        localized({ en: "Introducing Pulse", de: "Wir stellen vor: Pulse", ja: "Pulse 登場" }, locale, { fontSize: 40, weight: 700, fill: when(theme, ink), offset: [0, -18] }),
      );
      yield* group(
        "lede",
        function* () {
          yield* scope("sub", () =>
            localized(
              { en: "Realtime analytics for every app", de: "Echtzeit-Analysen für jede einzelne Anwendung", ja: "すべてのアプリにリアルタイム分析" },
              locale,
              { fontSize: 15, fill: gray, offset: [0, 30] },
            ),
          );
        },
        { opacity: keys(subtitle, [0, 0], [0.5, 1]) },
      );
    },
    { offset: keys(intro, [0, [360, -60], easing.out], [0.25, [360, 140]]), opacity: keys(intro, [0, 0.2], [0.25, 1]) },
  );

  yield* scope("f0", () => feature(0, { en: "Live", de: "Live", ja: "ライブ" }, { en: "Every event, instantly", de: "Jedes Ereignis, sofort sichtbar", ja: "すべてを即座に" }, c0, locale, theme));
  yield* scope("f1", () => feature(1, { en: "Funnels", de: "Trichter", ja: "ファネル" }, { en: "See where users drop", de: "Wo Nutzer abspringen", ja: "離脱を可視化" }, c1, locale, theme));
  yield* scope("f2", () => feature(2, { en: "Alerts", de: "Warnungen", ja: "アラート" }, { en: "Know before users do", de: "Erfahren Sie es vor Ihren Nutzern", ja: "先に気づく" }, c2, locale, theme));
  yield* scope("f3", () => feature(3, { en: "Private", de: "Privat", ja: "プライベート" }, { en: "No cookies needed", de: "Keine Cookies nötig", ja: "Cookie不要" }, c3, locale, theme));

  yield* group(
    "stats",
    function* () {
      yield* rect("stats-bg", { size: [300, 64], radius: 12, fill: violet });
      yield* text("stats-number", "3× faster", { offset: [0, -8], fontSize: 24, weight: 700, fill: hex("#ffffff") });
      yield* text("stats-note", "than our last release", { offset: [0, 16], fontSize: 11, fill: hex("#ede9fe") });
    },
    { offset: [360, 205], scale: keys(stats, [0, [0.6, 0.6], easing.back], [0.6, [1, 1]]), opacity: keys(stats, [0, 0], [0.3, 1]) },
  );

  yield* group(
    "cta",
    function* () {
      yield* rect("cta-bg", { size: [180, 44], radius: 22, fill: when(theme, ink) });
      yield* scope("cta-label", () =>
        localized({ en: "Start free", de: "Kostenlos starten", ja: "無料で始める" }, locale, { fontSize: 15, weight: 600, fill: when(theme, { light: hex("#ffffff"), dark: hex("#0a0a0a") }) }),
      );
      yield* text("url", "pulse.dev/start", { offset: [0, 34], fontSize: 10, fill: gray });
    },
    { offset: [360, 400], opacity: keys(cta, [0, 0], [0.6, 1]) },
  );

  yield* group(
    "captions",
    function* () {
      yield* rect("caption-bar", { size: [440, 30], radius: 6, fill: hex("#000000b3") });
      const lines: ReadonlyArray<readonly [string, number, number]> = [
        ["Meet Pulse.", 0.4, 2.2],
        ["Four tools, one dashboard.", 2.2, 4.4],
        ["Three times faster.", 4.4, 6.5],
        ["Start free today.", 6.5, 10],
      ];
      for (const [index, [line, from, to]] of lines.entries()) {
        yield* text(`line${index}`, line, {
          fontSize: 13,
          fill: hex("#ffffff"),
          opacity: keys(time, [0, 0, easing.step], [from, 1, easing.step], [to, 0]),
        });
      }
    },
    { offset: [360, 448], opacity: keys(time, [0, 0, easing.step], [0.4, 1]) },
  );
});

const { refs } = built;
const span_ = ({ from, to }: Interval) => `${from.toFixed(2)}–${to.toFixed(2)}s`;
const cards = [refs.f0, refs.f1, refs.f2, refs.f3];

export const demo: Demo = {
  title: "Launch",
  motion: built.motion,
  audit: (scene) =>
    audit(scene, [
      [inside, { node: refs.headline.text, container: refs["hero-card"] }, { label: "Headline fits the hero card" }],
      [inside, { node: refs.sub.text, container: refs["hero-card"] }, { label: "Subtitle fits the hero card" }],
      [inside, { node: refs.f0.body.text, container: refs.f0.panel }, { label: "Feature 1 copy fits its card" }],
      [inside, { node: refs.f1.body.text, container: refs.f1.panel }, { label: "Feature 2 copy fits its card" }],
      [inside, { node: refs.f2.body.text, container: refs.f2.panel }, { label: "Feature 3 copy fits its card" }],
      [inside, { node: refs.f3.body.text, container: refs.f3.panel }, { label: "Feature 4 copy fits its card" }],
      [inside, { node: refs["cta-label"].text, container: refs["cta-bg"] }, { label: "CTA label fits the button" }],
      [inside, { node: refs.logo, container: refs["safe-area"] }, { label: "Logo stays in the safe area" }],
      [onStage, { node: refs.hero }, { label: "Hero stays on stage" }],
      [apart, { a: refs.stats, b: refs["hero-card"] }, { label: "Stats clear the hero" }],
      [apart, { a: refs.captions, b: refs.cta }, { label: "Captions clear the CTA" }],
      [apart, { a: refs.f0.card, b: refs.f1.card }, { label: "Feature cards never overlap" }],
      [within, { node: refs.f0.card, property: "opacity", min: 0, max: 1 }, { label: "Card opacity stays in 0–1" }],
      [within, { node: refs["pulse-line"], property: "rotate", min: 0, max: 360 }, { label: "Logo mark turns within 0–360°" }],
      [legible, { background: refs["hero-card"] }, { label: "Text contrast", within: refs.hero }],
      [legible, { background: refs.f0.panel }, { label: "Text contrast", within: cards.map((card) => card.card) }],
      [legible, { background: refs.backdrop }, { label: "URL contrast", within: refs.url }],
      [readableSize, {}, { label: "Readable text size", severity: "warning" }],
      [speedLimit, {}, { label: "Motion speed", severity: "warning" }],
    ]),
  facts: (scene) => [
    ["Stats visible", visible(scene, refs.stats).map(span_).join(", ") || "never"],
    ["Locales", locales.join(", ")],
    ["Nodes", String(Object.keys(scene.nodes).length)],
  ],
};
