import { expect, test } from "bun:test";
import { easing, hex, keys, scene, type ChoiceRef, type ClockRef, type Color, type Scope } from "motionir";
import { draw } from "motionir/canvas";
import { always, apart, inside, legible, onStage, prove, within } from "motionir/prove";
import { at, curve, intervals } from "motionir/query";
import { capabilities, decodeScene } from "motionir/schema";

const specs = [
  { id: "tee", label: { en: "Tee", ja: "シャツ" }, price: "$24", swatch: hex("#ef4444") },
  { id: "cap", label: { en: "Cap", ja: "帽子" }, price: "$18", swatch: hex("#3b82f6") },
  { id: "mug", label: { en: "Mug", ja: "マグ" }, price: "$12", swatch: hex("#22c55e") },
] as const;

type Screen = "bag" | "paying" | "done" | "declined";
type Theme = "light" | "dark";
type Locale = "en" | "ja";

function bagRow(
  s: Scope,
  index: number,
  spec: { id: string; label: Record<Locale, string>; price: string; swatch: Color },
  reveal: ClockRef,
  locale: ChoiceRef<Locale>,
  theme: ChoiceRef<Theme>,
) {
  const y = -80 + index * 56;
  return s.group(
    spec.id,
    (g) => {
      const card = g.rect("bg", {
        size: [212, 48],
        radius: 10,
        fill: theme.match({ light: hex("#ffffff"), dark: hex("#18181b") }),
        stroke: { width: 1, color: theme.match({ light: hex("#e4e4e7"), dark: hex("#27272a") }) },
      });
      g.rect("swatch", { size: [32, 32], radius: 8, offset: [-82, 0], fill: spec.swatch });
      const title = g.text("title", {
        content: locale.match(spec.label),
        offset: [-10, 0],
        fontSize: 14,
        weight: 500,
        fill: theme.match({ light: hex("#09090b"), dark: hex("#fafafa") }),
      });
      const price = g.text("price", {
        content: spec.price,
        offset: [76, 0],
        fontSize: 14,
        weight: 600,
        fill: theme.match({ light: hex("#09090b"), dark: hex("#fafafa") }),
      });

      g.check("Row title stays inside row", inside(title, card));
      g.check("Row title clears price", apart(title, price));

      return { group: g.node, card, title, price };
    },
    {
      offset: keys(reveal, [0, [16, y], easing.out], [0.35, [0, y]]),
      opacity: keys(reveal, [0, 0], [0.35, 1]),
    },
  );
}

export const checkout = scene({ size: [480, 420], duration: 4 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.4 });
  const rowsIn = s.stagger("rows", { count: 3, start: { after: intro }, duration: 0.35, step: 0.1 });
  const spin = s.loop("spin", { period: 0.9 });

  const screen = s.choice("screen", ["bag", "paying", "done", "declined"], { transition: 0.25 });
  const theme = s.choice("theme", ["light", "dark"], { transition: 0.2 });
  const locale = s.choice("locale", ["en", "ja"]);
  const tip = s.range("tip", { min: 0, max: 20, initial: 10 });

  const sheet = s.group("sheet", (g) => {
    const items = specs.map((item, i) => bagRow(g, i, item, rowsIn[i]!, locale, theme));
    const spinner = g.ellipse("spinner", {
      size: [18, 18],
      stroke: { width: 2, color: hex("#ffffff") },
      rotate: keys(spin, [0, 0], [0.9, 360]),
      visible: screen.is("paying"),
    });

    g.check("Rows stay apart", apart(items[0]!.group, items[1]!.group, items[2]!.group));
    g.check("Spinner turns in bounds", within(spinner, "rotate", [0, 360]));
    g.check("Spinner only shows while paying", always((f) => f.visible(spinner) === (f.input(screen) === "paying")));

    return { group: g.node, items, spinner };
  }, { offset: [240, 210], opacity: keys(intro, [0, 0], [0.4, 1]) });

  s.check("Sheet stays on stage", onStage(sheet.group));
  s.check("Text contrast holds everywhere", legible({ minContrast: 4.5 }));

  return { sheet, screen, theme, locale, tip };
});

test("owner caller example", () => {
  const report = prove(checkout);
  const frame = at(checkout, { time: 1.2, inputs: { screen: "paying", theme: "dark", locale: "ja", tip: 15 } });
  const spans = intervals(checkout, (f) => f.visible(checkout.refs.sheet.spinner), { inputs: { screen: "paying" } });
  const caps = capabilities(checkout);
  const decoded = decodeScene(JSON.parse(JSON.stringify(checkout.ir)));
  expect(report.outcomes.length).toBeGreaterThan(0);
  expect(frame.input("screen")).toBe("paying");
  expect(spans.length).toBeGreaterThan(0);
  expect(caps.interactive).toBeTruthy();
  expect(decoded.ir).toEqual(checkout.ir);
  expect(typeof draw).toBe("function");
  expect(curve).toBeDefined();
});
