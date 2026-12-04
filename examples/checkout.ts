import { easing, hex, keys, scene, type Binding, type Color, type Driver, type NodeRef } from "motionir";
import { apart, inside, legible, onStage, shown, within } from "motionir/prove";
import { at, curve, intervals } from "motionir/query";
import { capabilities } from "motionir/schema";
import type { Demo } from "./demo.ts";
import { box, spans } from "./format.ts";

const ink = { light: hex("#0a0a0a"), dark: hex("#fafafa") };
const muted = { light: hex("#63636b"), dark: hex("#a1a1aa") };
const line = { light: hex("#eaeaea"), dark: hex("#3f3f46") };
const green = { light: hex("#15803d"), dark: hex("#4ade80") };
const display = { light: hex("#ffffff"), dark: hex("#18181b") };
const white = hex("#ffffff");
const blue = hex("#1d4ed8");

const items = [
  { name: "Runner 2", price: "$64.00", color: hex("#f97316") },
  { name: "Trail cap", price: "$22.00", color: hex("#0ea5e9") },
  { name: "Flask", price: "$34.00", color: hex("#a855f7") },
] as const;

const heights = [60, 92, 48, 120, 76, 150, 104] as const;
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const palette = [blue, hex("#16a34a"), hex("#f5a623"), hex("#7928ca")] as const;

const pop = (clock: Driver) => keys(clock, [0, false], [0.01, true]);

export const checkout = scene({ size: [720, 480], duration: 6 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.5 });
  const rows = s.stagger("rows", { count: 3, start: { after: intro }, duration: 0.35, step: 0.12 });
  const columns = s.stagger("columns", { count: 7, start: { after: intro, gap: 0.2 }, duration: 0.5, step: 0.08 });
  const spin = s.loop("spin", { period: 0.9 });
  const burst = s.loop("burst", { period: 2 });
  const screen = s.choice("screen", ["bag", "paying", "done", "declined"], { transition: 0.3 });
  const promo = s.choice("promo", ["none", "applied"], { transition: 0.25 });
  const theme = s.choice("theme", ["light", "dark"]);
  const day = s.range("day", { min: 0, max: 6, initial: 5 });

  const themed = (colors: { readonly light: Color; readonly dark: Color }): Binding<Color> => theme.match(colors);

  s.rect("backdrop", { size: [720, 480], offset: [360, 240], fill: theme.match({ light: hex("#f4f4f5"), dark: hex("#0a0a0a") }) });

  const phone = s.group(
    "phone",
    (g) => {
      const device = g.rect("device", { size: [264, 456], radius: 40, fill: theme.match({ light: hex("#0a0a0a"), dark: hex("#27272a") }) });
      const screenBg = g.rect("display", { size: [244, 436], radius: 30, fill: themed(display) });
      const clock = g.text("clock", { content: "9:41", offset: [-84, -198], fontSize: 12, weight: 600, fill: themed(ink) });

      const bag = g.group(
        "bag",
        (b) => {
          const bagText: NodeRef<"text">[] = [];
          const copy = (id: string, props: Parameters<typeof b.text>[1]) => {
            const node = b.text(id, props);
            bagText.push(node);
            return node;
          };
          copy("title", { content: "Your bag", offset: [-58, -164], fontSize: 20, weight: 600, fill: themed(ink) });
          const listed = items.map((item, i) => {
            const y = -112 + i * 52;
            return b.group(
              `item${i}`,
              (r) => {
                r.rect("thumb", { size: [44, 44], radius: 10, offset: [-84, 0], fill: item.color });
                const name = r.text("name", { content: item.name, offset: [-12, -9], fontSize: 14, weight: 500, fill: themed(ink) });
                const qty = r.text("qty", { content: "Qty 1", offset: [-34, 11], fontSize: 12, fill: themed(muted) });
                const price = r.text("price", { content: item.price, offset: [80, -9], fontSize: 14, weight: 500, fill: themed(ink) });
                r.check(`Item ${i + 1} text is legible`, legible({ nodes: [name, qty, price], background: screenBg }));
                r.check(`Item ${i + 1} text never collides`, apart(name, qty, price));
                return r.node;
              },
              { offset: keys(rows[i]!, [0, [16, y], easing.out], [0.35, [0, y]]), visible: pop(rows[i]!) },
            );
          });
          b.check("Bag items never overlap", apart(...listed));
          b.path("divider", { points: [[-106, 36], [106, 36]], stroke: { color: themed(line), width: 1 } });

          const couponBg = b.group(
            "promo",
            (p) => {
              const bg = p.rect("bg", {
                radius: 10,
                fill: theme.match({ light: hex("#f0fdf4"), dark: hex("#052e16") }),
                size: promo.match({ applied: [212, 40] }, { default: [212, 0] }),
              });
              const text = p.text("text", { content: "SPRING20  −$24.00", fontSize: 13, weight: 500, fill: themed(green), visible: promo.is("applied") });
              p.check("Promo text is legible", legible({ nodes: [text], background: bg }));
              return bg;
            },
            { offset: [0, 66] },
          );
          const totalLabel = copy("total-label", { content: "Total", offset: [-84, 100], fontSize: 14, fill: themed(ink) });
          const total = copy("total", {
            content: promo.match({ applied: "$96.00" }, { default: "$120.00" }),
            offset: [76, 100],
            fontSize: 16,
            weight: 600,
            fill: theme.match({
              light: promo.match({ applied: green.light }, { default: ink.light }),
              dark: promo.match({ applied: green.dark }, { default: ink.dark }),
            }),
          });
          b.check("Promo row clears the total", apart(couponBg, totalLabel, total));
          b.check("Bag text is legible", legible({ nodes: bagText, background: screenBg }));
          return b.node;
        },
        { visible: screen.is("bag", "paying", "declined"), offset: screen.match({ done: [-24, 0] }, { default: [0, 0] }) },
      );

      const pay = g.group(
        "pay",
        (p) => {
          const bg = p.rect("bg", {
            size: [212, 48],
            radius: 24,
            fill: screen.match({ paying: hex("#52525b") }, { default: theme.match({ light: hex("#0a0a0a"), dark: blue }) }),
          });
          const label = p.text("label", {
            content: screen.match({ paying: "Processing" }, { default: "Pay now" }),
            offset: screen.match({ paying: [16, 0] }, { default: [0, 0] }),
            fontSize: 15,
            weight: 600,
            fill: white,
          });
          const spinner = p.path("spinner", {
            points: [[0, -9], [6, -7], [9, -1], [8, 5]],
            offset: [-58, 0],
            stroke: { color: white, width: 2 },
            rotate: keys(spin, [0, 0], [0.9, 360]),
            visible: screen.is("paying"),
          });
          p.check("Pay label fits the button", inside(label, bg));
          p.check("Pay spinner fits the button", inside(spinner, bg));
          p.check("Pay spinner clears the label", apart(spinner, label));
          p.check("Pay spinner turns within 0–360°", within(spinner, "rotate", [0, 360]));
          p.check("Pay label is legible", legible({ nodes: [label], background: bg }));
          return bg;
        },
        { offset: [0, 190], visible: screen.is("bag", "paying", "declined") },
      );

      const declined = g.group(
        "declined",
        (d) => {
          const bg = d.rect("bg", {
            size: [212, 44],
            radius: 12,
            fill: theme.match({ light: hex("#fef2f2"), dark: hex("#7f1d1d") }),
            stroke: { width: 1, color: theme.match({ light: hex("#fecaca"), dark: hex("#991b1b") }) },
          });
          const title = d.text("title", {
            content: "Card declined",
            offset: [0, -8],
            fontSize: 13,
            weight: 600,
            fill: theme.match({ light: hex("#b91c1c"), dark: hex("#fecaca") }),
          });
          const hint = d.text("hint", {
            content: "Try another card",
            offset: [0, 10],
            fontSize: 12,
            fill: theme.match({ light: hex("#991b1b"), dark: hex("#f87171") }),
          });
          d.check("Declined title fits the banner", inside(title, bg));
          d.check("Declined hint fits the banner", inside(hint, bg));
          d.check("Declined title is legible", legible({ nodes: [title], background: bg }));
          d.check("INTENTIONAL BUG: declined hint is unreadable in the dark theme", legible({ nodes: [hint], background: bg }));
          return { group: d.node, bg };
        },
        { offset: [0, 140], visible: screen.is("declined") },
      );
      g.check("Declined banner clears Pay", apart(declined.bg, pay));

      const success = g.group(
        "success",
        (c) => {
          c.ellipse("badge", { size: [88, 88], offset: [0, -40], fill: theme.match({ light: hex("#dcfce7"), dark: hex("#14532d") }) });
          c.path("check", { points: [[-16, -40], [-4, -28], [18, -54]], stroke: { color: themed(green), width: 4 } });
          const thanks = c.text("thanks", { content: "Thanks, Ada!", offset: [0, 30], fontSize: 20, weight: 600, fill: themed(ink) });
          const order = c.text("order", { content: "Order #4821 is confirmed", offset: [0, 56], fontSize: 13, fill: themed(muted) });
          const confetti = c.group("confetti", (k) => {
            Array.from({ length: 14 }, (_, i) => {
              const angle = (i / 14) * Math.PI * 2 + 0.4;
              const reach = 60 + (i % 4) * 15;
              k.rect(`bit${i}`, {
                size: [8, 14],
                radius: 2,
                fill: palette[i % palette.length]!,
                offset: keys(burst, [0, [0, -40], easing.out], [1.6, [Math.cos(angle) * reach, Math.sin(angle) * reach - 40]]),
                rotate: keys(burst, [0, 0], [1.6, 180 + i * 40]),
              });
            });
          });
          c.check("Success text is legible", legible({ nodes: [thanks, order], background: screenBg }));
          c.check("Confetti stays on the display", inside(confetti, screenBg));
          return c.node;
        },
        { visible: screen.is("done"), offset: screen.match({ done: [0, 0] }, { default: [24, 0] }) },
      );

      g.check("Status bar is legible", legible({ nodes: [clock], background: screenBg }));
      return { group: g.node, device, screenBg, bag, pay, declined, success };
    },
    { offset: [196, 240], opacity: keys(intro, [0, 0], [0.5, 1]) },
  );
  s.check("Phone stays on stage", onStage(phone.device));

  const insights = s.group(
    "insights",
    (g) => {
      const panel = g.rect("panel", { size: [340, 440], radius: 20, fill: themed(display), stroke: { color: themed(line), width: 1 } });
      const texts = [
        g.text("title", { content: "Spending this week", offset: [-84, -186], fontSize: 14, fill: themed(muted) }),
        g.text("total", { content: "$412.80", offset: [-104, -154], fontSize: 28, weight: 600, fill: themed(ink) }),
        g.text("delta", { content: "+12% vs last week", offset: [-80, -124], fontSize: 12, fill: themed(green) }),
      ];
      const highlight = g.rect("highlight", {
        size: [34, 200],
        radius: 8,
        fill: hex("#0070f314"),
        offset: keys(day, ...days.map((_, i) => [i, [-120 + i * 40, 30], easing.step] as const)),
      });
      const bars = heights.map((height, i) => {
        const x = -120 + i * 40;
        return g.group(`bar${i}`, (b) => {
          const column = b.rect("column", {
            size: keys(columns[i]!, [0, [22, 0], easing.out], [0.5, [22, height]]),
            offset: keys(columns[i]!, [0, [x, 120], easing.out], [0.5, [x, 120 - height / 2]]),
            radius: 4,
            fill: i === 5 ? blue : theme.match({ light: hex("#d4d4d8"), dark: hex("#3f3f46") }),
          });
          texts.push(b.text("day", { content: "MTWTFSS"[i]!, offset: [x, 136], fontSize: 12, fill: themed(muted) }));
          return column;
        });
      });
      g.path("average", { points: [[-136, 30], [136, 30]], stroke: { color: hex("#0070f366"), width: 1 } });
      const tip = g.group(
        "tooltip",
        (t) => {
          const bg = t.rect("bg", { size: [92, 30], radius: 8, fill: hex("#0a0a0a") });
          const text = t.text("text", {
            content: keys(day, ...days.map((name, i) => [i, name, easing.step] as const)),
            fontSize: 12,
            weight: 500,
            fill: white,
          });
          t.check("Tooltip text is legible", legible({ nodes: [text], background: bg }));
          return { group: t.node, bg, text };
        },
        { offset: keys(day, ...days.map((_, i) => [i, [-120 + i * 40, -96], easing.step] as const)) },
      );
      g.check("Tooltip stays inside the panel", inside(tip.group, panel));
      g.check("Tooltip clears the figures", apart(tip.group, texts[2]!));
      g.check("Insights text is legible", legible({ nodes: texts, background: panel }));
      return { group: g.node, panel, highlight, tip, bars };
    },
    { offset: [530, 240], opacity: keys(intro, [0, 0], [0.5, 1]) },
  );
  s.check("Insights fit on stage", onStage(insights.panel));
  s.check("Phone clears the insights", apart(phone.device, insights.panel));

  return { phone, insights, screen, promo, theme, day };
});

const { refs } = checkout;

export const demo: Demo = {
  title: "Checkout",
  scene: checkout,
  facts: () => {
    const turn = curve(checkout, "phone/pay/spinner", "rotate", { inputs: { screen: "paying" } });
    const paying = { inputs: { screen: "paying" } };
    return [
      ["spinner visible while paying", spans(intervals(checkout, shown("phone/pay/spinner"), paying).during)],
      ["spinner visible while shopping", spans(intervals(checkout, shown("phone/pay/spinner")).during)],
      ["bag bounds at 1.2s", box(at(checkout, { time: 1.2, inputs: { screen: "bag" } }).bounds(refs.phone.bag))],
      ["pay fill while paying", at(checkout, { time: 1, inputs: { screen: "paying" } }).value(refs.phone.pay, "fill").map((n) => n.toFixed(2)).join(",")],
      ["tooltip on day 2", String(at(checkout, { time: 1, inputs: { day: 2 } }).node(refs.insights.tip.text).content)],
      ["spinner rotation while paying", `${turn.pieces.length} pieces, exact ${turn.exact}`],
      ["capabilities", Object.entries(capabilities(checkout)).map(([k, v]) => `${k}=${v}`).join(" ")],
    ];
  },
};
