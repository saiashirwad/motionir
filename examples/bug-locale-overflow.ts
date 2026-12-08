import { cubic, easing, keyframes, scene } from "motionir";
import {
  apart,
  fits,
  inside,
  is,
  legible,
  onStage,
  readableSize,
} from "motionir/expr";
import { inter, notoSansJP } from "motionir/fonts";
import { check } from "motionir/prove";

const PADDING = 16;
const BADGE_WIDTH = 56;
const BADGE_PADDING = 9;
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
  monthly: { en: "$12 / month", de: "12 €/Monat", ja: "¥1,800 / 月" },
  yearly: { en: "$96 / year", de: "96 €/Jahr", ja: "¥14,400 / 年" },
} as const;
const savingSteps = Array.from(
  { length: 21 },
  (_, i) => [i * 5, `-${i * 5}%`, easing.step] as const,
);

export const bugLocaleOverflow = scene(
  { size: [360, 300], duration: 3, fonts: [...inter, ...notoSansJP] },
  (s) => {
    const locale = s.choice("locale", ["en", "de", "ja"]);
    const billing = s.choice("billing", ["monthly", "yearly"], {
      transition: 0.45,
      ease: cubic(0.34, 1.56, 0.64, 1),
    });
    const layout = s.choice("layout", ["regular", "compact"], {
      transition: 0.4,
      ease: cubic(0.3, 0, 0.2, 1),
    });
    const theme = s.choice("theme", ["dark", "light"]);
    const discount = s.range("discount", { min: 0, max: 100, initial: 20 });
    const intro = s.span("intro", { duration: 0.5 });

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
          offset: [0, -84],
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

        const saving = g.group(
          "saving",
          {
            offset: billing.match({ monthly: [260, -46], yearly: [126, -46] }),
          },
          (b) => {
            const chip = b.rect("chip", {
              size: [BADGE_WIDTH, 26],
              radius: 13,
              fill: "#15803d",
            });
            const label = b.text("label", {
              content: keyframes(discount, ...savingSteps),
              fontSize: 13,
              weight: 700,
              fill: "#ffffff",
            });
            return { chip, label };
          },
        );

        const button = g.group("button", { offset: [0, 28] }, (b) => {
          const pill = b.rect("pill", {
            size: layout.match({
              regular: [widths.regular, 52],
              compact: [widths.compact, 52],
            }),
            radius: 26,
            fill: "#4338ca",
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
        return { surface, plan, price, saving, button, note };
      },
    );

    return { card, locale, billing, layout, theme, discount };
  },
);

const { card, billing } = bugLocaleOverflow.refs;
const { pill, label } = card.button;
const { chip } = card.saving;

export const bugLocaleOverflowChecks = [
  check(
    "BUG: button label keeps its padding in every locale and layout",
    fits(label, pill, { padding: [PADDING, 0] }),
  ),
  check(
    "BUG: savings chip never touches the price, in any locale, while it springs in",
    apart(card.price, chip),
  ),
  check(
    "BUG: savings label keeps its padding for every discount",
    is(billing, "yearly").implies(
      fits(card.saving.label, chip, { padding: [BADGE_PADDING, 0] }),
    ),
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
    "Button and savings labels are legible on their fills",
    legible({ layers: [label], background: pill }).and(
      legible({ layers: [card.saving.label], background: chip }),
    ),
  ),
  check(
    "Button stays inside the card in both layouts",
    inside(pill, card.surface),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
