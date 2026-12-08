import { expect, test } from "bun:test";
import { Effect } from "effect";
import {
  capabilities,
  easing,
  keyframes,
  scene,
  type ChoiceRef,
  type ClockRef,
  type ColorInput,
  type Scope,
} from "motionir";
import { draw } from "motionir/canvas";
import {
  apart,
  inside,
  is,
  legible,
  onStage,
  shown,
  within,
} from "motionir/expr";
import { check, prove } from "motionir/prove";
import { at, intervals, track } from "motionir/query";
import { decodeIR } from "@motionir/effect/schema";

const specs = [
  {
    id: "tee",
    label: { en: "Tee", de: "Hemd" },
    price: "$24",
    swatch: "#ef4444",
  },
  {
    id: "cap",
    label: { en: "Cap", de: "Kappe" },
    price: "$18",
    swatch: "#3b82f6",
  },
  {
    id: "mug",
    label: { en: "Mug", de: "Becher" },
    price: "$12",
    swatch: "#22c55e",
  },
] as const;

type Theme = "light" | "dark";
type Locale = "en" | "de";

function bagRow(
  s: Scope,
  index: number,
  spec: {
    id: string;
    label: Record<Locale, string>;
    price: string;
    swatch: ColorInput;
  },
  reveal: ClockRef,
  locale: ChoiceRef<Locale>,
  theme: ChoiceRef<Theme>,
) {
  const y = -80 + index * 56;
  return s.group(
    spec.id,
    {
      offset: keyframes(reveal, [0, [16, y], easing.out], [0.35, [0, y]]),
      opacity: keyframes(reveal, [0, 0], [0.35, 1]),
    },
    (g) => {
      const card = g.rect("bg", {
        size: [212, 48],
        radius: 10,
        fill: theme.match({ light: "#ffffff", dark: "#18181b" }),
        stroke: {
          width: 1,
          color: theme.match({ light: "#e4e4e7", dark: "#27272a" }),
        },
      });
      g.rect("swatch", {
        size: [32, 32],
        radius: 8,
        offset: [-82, 0],
        fill: spec.swatch,
      });
      const title = g.text("title", {
        content: locale.match(spec.label),
        offset: [-10, 0],
        fontSize: 14,
        weight: 500,
        fill: theme.match({ light: "#09090b", dark: "#fafafa" }),
      });
      const price = g.text("price", {
        content: spec.price,
        offset: [76, 0],
        fontSize: 14,
        weight: 600,
        fill: theme.match({ light: "#09090b", dark: "#fafafa" }),
      });
      return { card, title, price };
    },
  );
}

export const checkout = scene({ size: [480, 420], duration: 4 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.4 });
  const rowsIn = s.stagger("rows", {
    count: 3,
    after: intro,
    duration: 0.35,
    step: 0.1,
  });
  const spin = s.loop("spin", { period: 0.9 });

  const screen = s.choice("screen", ["bag", "paying", "done", "declined"], {
    transition: 0.25,
  });
  const theme = s.choice("theme", ["light", "dark"], { transition: 0.2 });
  const locale = s.choice("locale", ["en", "de"]);
  const tip = s.range("tip", { min: 0, max: 20, initial: 10 });

  const sheet = s.group(
    "sheet",
    { offset: [240, 210], opacity: keyframes(intro, [0, 0], [0.4, 1]) },
    (g) => {
      const items = specs.map((item, i) =>
        bagRow(g, i, item, rowsIn[i]!, locale, theme),
      );
      const spinner = g.ellipse("spinner", {
        size: [18, 18],
        stroke: { width: 2, color: "#ffffff" },
        rotate: keyframes(spin, [0, 0], [0.9, 360]),
        visible: screen.is("paying"),
      });
      return { items, spinner };
    },
  );

  return { sheet, screen, theme, locale, tip };
});

const checks = [
  ...checkout.refs.sheet.items.flatMap((row) => [
    check("Row title stays inside row", inside(row.title, row.card)),
    check("Row title clears price", apart(row.title, row.price)),
  ]),
  check("Rows stay apart", apart(...checkout.refs.sheet.items)),
  check(
    "Spinner turns in bounds",
    within(checkout.refs.sheet.spinner, "rotate", [0, 360]),
  ),
  check(
    "Spinner only shows while paying",
    shown(checkout.refs.sheet.spinner).iff(is(checkout.refs.screen, "paying")),
  ),
  check("Sheet stays on stage", onStage(checkout.refs.sheet)),
  check("Text contrast holds everywhere", legible({ minContrast: 4.5 })),
];

test("owner caller example", () => {
  const report = prove(checkout, checks);
  const frame = at(checkout, {
    time: 1.2,
    params: { screen: "paying", theme: "dark", locale: "de", tip: 15 },
  });
  const spans = intervals(checkout, shown(checkout.refs.sheet.spinner), {
    params: { screen: "paying" },
  }).during;
  const onStageSpans = intervals(checkout, onStage(checkout.refs.sheet)).during;
  const caps = capabilities(checkout);
  const decoded = Effect.runSync(
    decodeIR(JSON.parse(JSON.stringify(checkout.ir))),
  );
  expect(report.outcomes.length).toBe(checks.length);
  expect(frame.param("screen")).toBe("paying");
  expect(frame.holds(onStage(checkout.refs.sheet))).toBe(true);
  expect(spans.length).toBeGreaterThan(0);
  expect(onStageSpans.length).toBeGreaterThan(0);
  expect(caps.interactive).toBeTruthy();
  expect(decoded).toEqual(checkout.ir);
  expect(typeof draw).toBe("function");
  expect(track(decoded, checkout.refs.sheet.spinner, "rotate").exact).toBe(
    true,
  );
});
