import { easing, hex, keys, scene, time, type Binding, type Color, type Driver, type Scope, type Vec } from "motionir";
import { apart, inside, legible, onStage, readableSize, speedLimit, within } from "motionir/prove";
import { at, curve, intervals } from "motionir/query";
import { capabilities } from "motionir/schema";
import type { Demo } from "./demo.ts";
import { box, spans } from "./format.ts";

type Locale = "en" | "de" | "ja";
type Theme = "light" | "dark";
type Strings = Readonly<Record<Locale, string>>;

const ink = { light: hex("#0a0a0a"), dark: hex("#fafafa") };
const surface = { light: hex("#ffffff"), dark: hex("#171717") };
const gray = { light: hex("#6b6b6b"), dark: hex("#a3a3a3") };
const violet = hex("#7c3aed");

const features: ReadonlyArray<{ readonly title: Strings; readonly body: Strings; readonly color: Color }> = [
  { title: { en: "Live", de: "Live", ja: "ライブ" }, body: { en: "Every event, now", de: "Jedes Ereignis live", ja: "すべてを即座に" }, color: violet },
  { title: { en: "Funnels", de: "Trichter", ja: "ファネル" }, body: { en: "See where users drop", de: "Wo Nutzer abspringen", ja: "離脱を可視化" }, color: hex("#0ea5e9") },
  { title: { en: "Alerts", de: "Warnungen", ja: "アラート" }, body: { en: "Know before users do", de: "Sie wissen es zuerst", ja: "先に気づく" }, color: hex("#f97316") },
  { title: { en: "Private", de: "Privat", ja: "プライベート" }, body: { en: "No cookies needed", de: "Keine Cookies nötig", ja: "Cookie不要" }, color: hex("#16a34a") },
];

const captions = [
  ["Meet Pulse.", 0.4],
  ["Four tools, one dashboard.", 2.2],
  ["Three times faster.", 4.4],
  ["Start free today.", 6.5],
] as const;

const pop = (clock: Driver) => keys(clock, [0, false], [0.01, true]);

const stroke = hex("#80808033");

export const launch = scene({ size: [720, 480], duration: 10 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.8 });
  const subtitle = s.span("subtitle", { start: { after: intro }, duration: 0.5 });
  const cards = s.stagger("features", { count: 4, start: 2.2, duration: 0.5, step: 0.25 });
  const stats = s.span("stats-in", { start: 4.4, duration: 0.6 });
  const cta = s.span("cta-in", { start: 6.5, duration: 0.6 });
  const glow = s.loop("glow", { period: 3 });
  const locale = s.choice("locale", ["en", "de", "ja"], { transition: 0.2 });
  const theme = s.choice("theme", ["light", "dark"]);

  const label = (g: Scope, id: string, strings: Strings, props: { fontSize: number; weight?: number; fill: Binding<Color>; offset?: Vec; visible?: Binding<boolean> }) =>
    g.text(id, { content: locale.match(strings), ...props });

  const backdrop = s.rect("backdrop", { size: [720, 480], offset: [360, 240], fill: theme.match({ light: hex("#f5f5f5"), dark: hex("#0a0a0a") }) });
  const safe = s.rect("safe-area", { size: [648, 432], offset: [360, 240] });

  const logo = s.group(
    "logo",
    (g) => {
      g.ellipse("mark", { size: [28, 28], fill: violet });
      const pulse = g.path("pulse", {
        points: [[-9, 0], [-4, 0], [-1, -7], [3, 7], [6, 0], [9, 0]],
        stroke: { color: hex("#ffffff"), width: 2 },
        rotate: keys(glow, [0, 0], [3, 360]),
      });
      const word = g.text("wordmark", { content: "Pulse", offset: [40, 0], fontSize: 15, weight: 600, fill: theme.match(ink) });
      g.check("Wordmark is legible", legible({ nodes: [word], background: backdrop }));
      g.check("Logo mark turns within 0–360°", within(pulse, "rotate", [0, 360]));
      return { group: g.node, pulse };
    },
    { offset: [60, 44], visible: pop(intro) },
  );
  s.check("Logo stays in the safe area", inside(logo.group, safe));

  const hero = s.group(
    "hero",
    (g) => {
      const card = g.rect("card", { size: [460, 130], radius: 16, fill: theme.match(surface), stroke: { color: stroke, width: 1 } });
      const headline = label(g, "headline", { en: "Introducing Pulse", de: "Wir stellen vor: Pulse", ja: "Pulse 登場" }, { fontSize: 36, weight: 700, fill: theme.match(ink), offset: [0, -14] });
      const sub = label(
        g,
        "sub",
        { en: "Realtime analytics for every app", de: "Echtzeit-Analysen für jede einzelne Anwendung", ja: "すべてのアプリにリアルタイム分析" },
        { fontSize: 15, fill: theme.match(gray), offset: [0, 26], visible: pop(subtitle) },
      );
      g.check("Headline fits the hero card", inside(headline, card));
      g.check("Subtitle fits the hero card", inside(sub, card));
      g.check("Headline clears the subtitle", apart(headline, sub));
      g.check("Hero text is legible", legible({ nodes: [headline, sub], background: card }));
      return { group: g.node, card };
    },
    { offset: keys(intro, [0, [360, 110], easing.out], [0.25, [360, 125]]), opacity: keys(intro, [0, 0.2], [0.25, 1]) },
  );
  s.check("Hero stays on stage", onStage(hero.group));

  const tiles = features.map((feature, i) =>
    s.group(
      `feature${i}`,
      (g) => {
        const panel = g.rect("panel", { size: [140, 108], radius: 12, fill: theme.match(surface), stroke: { color: stroke, width: 1 } });
        g.ellipse("icon", { size: [24, 24], offset: [-46, -30], fill: feature.color });
        const title = label(g, "title", feature.title, { fontSize: 14, weight: 600, fill: theme.match(ink), offset: [0, -2] });
        const body = label(g, "body", feature.body, { fontSize: 12, fill: theme.match(gray), offset: [0, 24] });
        g.check(`Feature ${i + 1} copy fits its card`, inside(body, panel));
        g.check(`Feature ${i + 1} title clears its copy`, apart(title, body));
        g.check(`Feature ${i + 1} text is legible`, legible({ nodes: [title, body], background: panel }));
        return { group: g.node, panel };
      },
      {
        offset: keys(cards[i]!, [0, [135 + i * 150, 340], easing.out], [0.5, [135 + i * 150, 300]]),
        opacity: keys(cards[i]!, [0, 0], [0.5, 1]),
      },
    ),
  );
  s.check("Feature cards never overlap", apart(...tiles.map((tile) => tile.group)));
  tiles.forEach((tile, i) => s.check(`Feature ${i + 1} motion is calm`, speedLimit(tile.group, { max: 1200 }), { severity: "warning" }));

  const statBar = s.group(
    "stats",
    (g) => {
      const bg = g.rect("bg", { size: [300, 48], radius: 12, fill: violet });
      const number = g.text("number", { content: "3× faster", offset: [0, -9], fontSize: 24, weight: 700, fill: hex("#ffffff") });
      const note = g.text("note", { content: "than our last release", offset: [0, 15], fontSize: 12, fill: hex("#ede9fe") });
      g.check("Stats copy fits the bar", inside(number, bg));
      g.check("Stats note fits the bar", inside(note, bg));
      g.check("Stats text is legible", legible({ nodes: [number, note], background: bg }));
      return { group: g.node, bg };
    },
    { offset: keys(stats, [0, [360, 232], easing.out], [0.6, [360, 216]]), opacity: keys(stats, [0, 0], [0.3, 1]) },
  );
  s.check("Stats clear the hero", apart(statBar.group, hero.card));

  const button = s.group(
    "cta",
    (g) => {
      const bg = g.rect("bg", { size: [180, 44], radius: 22, fill: theme.match(ink) });
      const text = label(g, "label", { en: "Start free", de: "Kostenlos starten", ja: "無料で始める" }, { fontSize: 15, weight: 600, fill: theme.match({ light: hex("#ffffff"), dark: hex("#0a0a0a") }) });
      g.check("CTA label fits the button", inside(text, bg));
      g.check("CTA label is legible", legible({ nodes: [text], background: bg }));
      return g.node;
    },
    { offset: [360, 392], opacity: keys(cta, [0, 0], [0.6, 1]) },
  );
  const url = s.text("url", { content: "pulse.dev/start", offset: [360, 422], fontSize: 12, fill: theme.match(gray), visible: pop(cta) });

  const bar = s.group(
    "captions",
    (g) => {
      const back = g.rect("bar", { size: [440, 28], radius: 6, fill: hex("#000000b3") });
      const line = g.text("line", { content: keys(time, ...captions.map(([line, from]) => [from, line, easing.step] as const)), fontSize: 13, fill: hex("#ffffff") });
      g.check("Caption is legible", legible({ nodes: [line], background: back }));
      return g.node;
    },
    { offset: [360, 452], opacity: keys(time, [0, 0, easing.step], [0.4, 1]) },
  );
  s.check("Captions clear the CTA", apart(bar, button, url));

  s.check("URL is legible", legible({ nodes: [url], background: backdrop }));
  s.check("Text is large enough", readableSize({ min: 12 }), { severity: "warning" });

  return { backdrop, logo, hero, tiles, statBar, button, bar, locale, theme };
});

const { refs } = launch;

export const demo: Demo = {
  title: "Launch",
  scene: launch,
  facts: () => {
    const caps = capabilities(launch);
    const turn = curve(launch, refs.logo.pulse, "rotate");
    return [
      ["stats visible", spans(intervals(launch, (f) => f.visible(refs.statBar.group)))],
      ["hero bounds at 1.0s", box(at(launch, 1).bounds(refs.hero.group))],
      ["logo mark rotation", `${turn.pieces.length} pieces, exact ${turn.exact}`],
      ["cta visible", spans(intervals(launch, (f) => f.visible(refs.button)))],
      ["german headline", String(at(launch, { time: 3, inputs: { locale: "de" } }).node("hero/headline").content)],
      ["capabilities", Object.entries(caps).map(([k, v]) => `${k}=${v}`).join(" ")],
    ];
  },
};
