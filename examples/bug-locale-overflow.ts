import { cubic, easing, keyframes, scene } from "motionir";
import {
  apart,
  inside,
  legible,
  onStage,
  readableSize,
  width,
} from "motionir/expr";
import { check } from "motionir/prove";

const PADDING = 16;
const widths = { regular: 312, compact: 216 } as const;
const copy = {
  en: { plan: "Pro plan", cta: "Start free trial", note: "Cancel anytime" },
  de: {
    plan: "Pro-Tarif",
    cta: "Kostenlose Testphase starten",
    note: "Jederzeit kündbar",
  },
  ja: { plan: "プロプラン", cta: "無料で試す", note: "いつでも解約可能" },
} as const;
const prices = {
  monthly: { en: "$12 / month", de: "12 € / Monat", ja: "¥1,800 / 月" },
  yearly: { en: "$96 / year", de: "96 € / Jahr", ja: "¥14,400 / 年" },
} as const;

export const bugLocaleOverflow = scene(
  { size: [360, 300], duration: 3 },
  (s) => {
    const locale = s.choice("locale", ["en", "de", "ja"]);
    const billing = s.choice("billing", ["monthly", "yearly"]);
    const layout = s.choice("layout", ["regular", "compact"], {
      transition: 0.4,
      ease: cubic(0.3, 0, 0.2, 1),
    });
    const theme = s.choice("theme", ["dark", "light"]);
    const intro = s.span("intro", { duration: 0.5 });
    const sweep = s.loop("sweep", { period: 3 });

    const ink = theme.match({ dark: "#fafafa", light: "#111114" });
    const muted = theme.match({ dark: "#a1a1aa", light: "#52525b" });
    const localized = (key: "plan" | "cta" | "note") =>
      locale.match({ en: copy.en[key], de: copy.de[key], ja: copy.ja[key] });

    s.rect("backdrop", {
      size: [360, 300],
      offset: [180, 150],
      fill: theme.match({ dark: "#09090b", light: "#eef0f4" }),
    });

    const card = s.group(
      "card",
      {
        offset: keyframes(
          intro,
          [0, [180, 162], easing.out],
          [0.5, [180, 150]],
        ),
      },
      (g) => {
        const surface = g.rect("surface", {
          size: [336, 252],
          radius: 28,
          fill: theme.match({ dark: "#18181d", light: "#ffffff" }),
        });
        const plan = g.text("plan", {
          content: localized("plan"),
          offset: [0, -82],
          fontSize: 14,
          weight: 600,
          fill: muted,
        });
        const price = g.text("price", {
          content: billing.match({
            monthly: locale.match(prices.monthly),
            yearly: locale.match(prices.yearly),
          }),
          offset: [0, -46],
          fontSize: 30,
          weight: 700,
          fill: ink,
        });

        const button = g.group("button", { offset: [0, 28] }, (b) => {
          const pill = b.rect("pill", {
            size: layout.match({
              regular: [widths.regular, 52],
              compact: [widths.compact, 52],
            }),
            radius: 26,
            fill: "#4338ca",
          });
          b.ellipse("spark", {
            size: [8, 8],
            fill: "#c7d2fe",
            offset: keyframes(
              sweep,
              [0, [-90, -26], easing.inOut],
              [1.5, [90, -26], easing.inOut],
              [3, [-90, -26]],
            ),
          });
          const label = b.text("label", {
            content: localized("cta"),
            fontSize: 16,
            weight: 700,
            fill: "#ffffff",
          });
          return { pill, label };
        });

        const note = g.text("note", {
          content: localized("note"),
          offset: [0, 84],
          fontSize: 13,
          weight: 500,
          fill: muted,
        });
        return { surface, plan, price, button, note };
      },
    );

    return { card, locale, billing, layout, theme };
  },
);

const { card } = bugLocaleOverflow.refs;
const { pill, label } = card.button;

export const bugLocaleOverflowChecks = [
  check(
    "BUG: button label keeps its padding in every locale and layout",
    width(label).le(width(pill).sub(2 * PADDING)),
  ),
  check("Card stays on stage through the intro", onStage(card.surface)),
  check(
    "Plan, price and note fit inside the card in every locale",
    inside(card.plan, card.surface)
      .and(inside(card.price, card.surface))
      .and(inside(card.note, card.surface)),
  ),
  check(
    "Plan, price, button and note never collide",
    apart(card.plan, card.price, pill, card.note),
  ),
  check(
    "Card text is legible in both themes",
    legible({
      layers: [card.plan, card.price, card.note],
      background: card.surface,
    }),
  ),
  check(
    "Button label is legible on the button",
    legible({ layers: [label], background: pill }),
  ),
  check(
    "Button stays inside the card in both layouts",
    inside(pill, card.surface),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
