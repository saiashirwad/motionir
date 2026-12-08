import {
  capabilities,
  easing,
  keyframes,
  scene,
  type Binding,
  type ColorInput,
  type LayerRef,
} from "motionir";
import { apart, inside, legible, onStage, shown, within } from "motionir/expr";
import { check } from "motionir/prove";
import { at, intervals, track } from "motionir/query";
import type { Demo } from "./demo.ts";
import { box, spans } from "./format.ts";

const ink = { light: "#0a0a0a", dark: "#fafafa" } as const;
const muted = { light: "#63636b", dark: "#a1a1aa" } as const;
const line = { light: "#eaeaea", dark: "#3f3f46" } as const;
const green = { light: "#15803d", dark: "#4ade80" } as const;
const display = { light: "#ffffff", dark: "#18181b" } as const;
const white = "#ffffff" as const;
const blue = "#1d4ed8" as const;

const items = [
  { name: "Runner 2", price: "$64.00", color: "#f97316" },
  { name: "Trail cap", price: "$22.00", color: "#0ea5e9" },
  { name: "Flask", price: "$34.00", color: "#a855f7" },
] as const;

const heights = [60, 92, 48, 120, 76, 150, 104] as const;
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const palette = [blue, "#16a34a", "#f5a623", "#7928ca"] as const;

export const checkout = scene({ size: [720, 480], duration: 6 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.5 });
  const rows = s.stagger("rows", {
    count: 3,
    after: intro,
    duration: 0.35,
    step: 0.12,
  });
  const columns = s.stagger("columns", {
    count: 7,
    after: intro,
    gap: 0.2,
    duration: 0.5,
    step: 0.08,
  });
  const spin = s.loop("spin", { period: 0.9 });
  const burst = s.loop("burst", { period: 2 });
  const screen = s.choice("screen", ["bag", "paying", "done", "declined"], {
    transition: 0.3,
  });
  const promo = s.choice("promo", ["none", "applied"], { transition: 0.25 });
  const theme = s.choice("theme", ["light", "dark"]);
  const day = s.range("day", { min: 0, max: 6, initial: 5 });

  const themed = (colors: {
    readonly light: ColorInput;
    readonly dark: ColorInput;
  }): Binding<ColorInput> => theme.match(colors);

  s.rect("backdrop", {
    size: [720, 480],
    offset: [360, 240],
    fill: theme.match({ light: "#f4f4f5", dark: "#0a0a0a" }),
  });

  const phone = s.group(
    "phone",
    { offset: [196, 240], opacity: keyframes(intro, [0, 0], [0.5, 1]) },
    (g) => {
      const device = g.rect("device", {
        size: [264, 456],
        radius: 40,
        fill: theme.match({ light: "#0a0a0a", dark: "#27272a" }),
      });
      const screenBg = g.rect("display", {
        size: [244, 436],
        radius: 30,
        fill: themed(display),
      });
      const clock = g.text("clock", {
        content: "9:41",
        offset: [-84, -198],
        fontSize: 12,
        weight: 600,
        fill: themed(ink),
      });

      const bag = g.group(
        "bag",
        {
          visible: screen.is("bag", "paying", "declined"),
          offset: screen.match({ done: [-24, 0] }, { default: [0, 0] }),
        },
        (b) => {
          const bagText: LayerRef<"text">[] = [];
          const copy = (id: string, props: Parameters<typeof b.text>[1]) => {
            const layer = b.text(id, props);
            bagText.push(layer);
            return layer;
          };
          copy("title", {
            content: "Your bag",
            offset: [-58, -164],
            fontSize: 20,
            weight: 600,
            fill: themed(ink),
          });
          const listed = items.map((item, i) => {
            const y = -112 + i * 52;
            return b.group(
              `item${i}`,
              {
                offset: keyframes(
                  rows[i]!,
                  [0, [16, y], easing.out],
                  [0.35, [0, y]],
                ),
                visible: rows[i]!.started,
              },
              (r) => {
                r.rect("thumb", {
                  size: [44, 44],
                  radius: 10,
                  offset: [-84, 0],
                  fill: item.color,
                });
                const name = r.text("name", {
                  content: item.name,
                  offset: [-12, -9],
                  fontSize: 14,
                  weight: 500,
                  fill: themed(ink),
                });
                const qty = r.text("qty", {
                  content: "Qty 1",
                  offset: [-34, 11],
                  fontSize: 12,
                  fill: themed(muted),
                });
                const price = r.text("price", {
                  content: item.price,
                  offset: [80, -9],
                  fontSize: 14,
                  weight: 500,
                  fill: themed(ink),
                });
                return { name, qty, price };
              },
            );
          });
          b.path("divider", {
            points: [
              [-106, 36],
              [106, 36],
            ],
            stroke: { color: themed(line), width: 1 },
          });

          const coupon = b.group("promo", { offset: [0, 66] }, (p) => {
            const bg = p.rect("bg", {
              radius: 10,
              fill: theme.match({ light: "#f0fdf4", dark: "#052e16" }),
              size: promo.match({ applied: [212, 40] }, { default: [212, 0] }),
            });
            const text = p.text("text", {
              content: "SPRING20  −$24.00",
              fontSize: 13,
              weight: 500,
              fill: themed(green),
              visible: promo.is("applied"),
            });
            return { bg, text };
          });
          const totalLabel = copy("total-label", {
            content: "Total",
            offset: [-84, 100],
            fontSize: 14,
            fill: themed(ink),
          });
          const total = copy("total", {
            content: promo.match({ applied: "$96.00" }, { default: "$120.00" }),
            offset: [76, 100],
            fontSize: 16,
            weight: 600,
            fill: theme.match({
              light: promo.match(
                { applied: green.light },
                { default: ink.light },
              ),
              dark: promo.match({ applied: green.dark }, { default: ink.dark }),
            }),
          });
          return { listed, coupon, totalLabel, total, bagText };
        },
      );

      const pay = g.group(
        "pay",
        { offset: [0, 190], visible: screen.is("bag", "paying", "declined") },
        (p) => {
          const bg = p.rect("bg", {
            size: [212, 48],
            radius: 24,
            fill: screen.match(
              { paying: "#52525b" },
              { default: theme.match({ light: "#0a0a0a", dark: blue }) },
            ),
          });
          const label = p.text("label", {
            content: screen.match(
              { paying: "Processing" },
              { default: "Pay now" },
            ),
            offset: screen.match({ paying: [16, 0] }, { default: [0, 0] }),
            fontSize: 15,
            weight: 600,
            fill: white,
          });
          const spinner = p.path("spinner", {
            points: [
              [0, -9],
              [6, -7],
              [9, -1],
              [8, 5],
            ],
            offset: [-58, 0],
            stroke: { color: white, width: 2 },
            rotate: keyframes(spin, [0, 0], [0.9, 360]),
            visible: screen.is("paying"),
          });
          return { bg, label, spinner };
        },
      );

      const declined = g.group(
        "declined",
        { offset: [0, 140], visible: screen.is("declined") },
        (d) => {
          const bg = d.rect("bg", {
            size: [212, 44],
            radius: 12,
            fill: theme.match({ light: "#fef2f2", dark: "#7f1d1d" }),
            stroke: {
              width: 1,
              color: theme.match({ light: "#fecaca", dark: "#991b1b" }),
            },
          });
          const title = d.text("title", {
            content: "Card declined",
            offset: [0, -8],
            fontSize: 13,
            weight: 600,
            fill: theme.match({ light: "#b91c1c", dark: "#fecaca" }),
          });
          const hint = d.text("hint", {
            content: "Try another card",
            offset: [0, 10],
            fontSize: 12,
            fill: theme.match({ light: "#991b1b", dark: "#f87171" }),
          });
          return { bg, title, hint };
        },
      );

      const success = g.group(
        "success",
        {
          visible: screen.is("done"),
          offset: screen.match({ done: [0, 0] }, { default: [24, 0] }),
        },
        (c) => {
          c.ellipse("badge", {
            size: [88, 88],
            offset: [0, -40],
            fill: theme.match({ light: "#dcfce7", dark: "#14532d" }),
          });
          c.path("check", {
            points: [
              [-16, -40],
              [-4, -28],
              [18, -54],
            ],
            stroke: { color: themed(green), width: 4 },
          });
          const thanks = c.text("thanks", {
            content: "Thanks, Ada!",
            offset: [0, 30],
            fontSize: 20,
            weight: 600,
            fill: themed(ink),
          });
          const order = c.text("order", {
            content: "Order #4821 is confirmed",
            offset: [0, 56],
            fontSize: 13,
            fill: themed(muted),
          });
          const confetti = c.group("confetti", (k) => {
            Array.from({ length: 14 }, (_, i) => {
              const angle = (i / 14) * Math.PI * 2 + 0.4;
              const reach = 60 + (i % 4) * 15;
              k.rect(`bit${i}`, {
                size: [8, 14],
                radius: 2,
                fill: palette[i % palette.length]!,
                offset: keyframes(
                  burst,
                  [0, [0, -40], easing.out],
                  [
                    1.6,
                    [Math.cos(angle) * reach, Math.sin(angle) * reach - 40],
                  ],
                ),
                rotate: keyframes(burst, [0, 0], [1.6, 180 + i * 40]),
              });
            });
          });
          return { thanks, order, confetti };
        },
      );

      return { device, screenBg, clock, bag, pay, declined, success };
    },
  );

  const insights = s.group(
    "insights",
    { offset: [530, 240], opacity: keyframes(intro, [0, 0], [0.5, 1]) },
    (g) => {
      const panel = g.rect("panel", {
        size: [340, 440],
        radius: 20,
        fill: themed(display),
        stroke: { color: themed(line), width: 1 },
      });
      const texts = [
        g.text("title", {
          content: "Spending this week",
          offset: [-84, -186],
          fontSize: 14,
          fill: themed(muted),
        }),
        g.text("total", {
          content: "$412.80",
          offset: [-104, -154],
          fontSize: 28,
          weight: 600,
          fill: themed(ink),
        }),
        g.text("delta", {
          content: "+12% vs last week",
          offset: [-80, -124],
          fontSize: 12,
          fill: themed(green),
        }),
      ];
      const highlight = g.rect("highlight", {
        size: [34, 200],
        radius: 8,
        fill: "#0070f314",
        offset: keyframes(
          day,
          ...days.map((_, i) => [i, [-120 + i * 40, 30], easing.step] as const),
        ),
      });
      const bars = heights.map((height, i) => {
        const x = -120 + i * 40;
        return g.group(`bar${i}`, (b) => {
          const column = b.rect("column", {
            size: keyframes(
              columns[i]!,
              [0, [22, 0], easing.out],
              [0.5, [22, height]],
            ),
            offset: keyframes(
              columns[i]!,
              [0, [x, 120], easing.out],
              [0.5, [x, 120 - height / 2]],
            ),
            radius: 4,
            fill:
              i === 5
                ? blue
                : theme.match({ light: "#d4d4d8", dark: "#3f3f46" }),
          });
          texts.push(
            b.text("day", {
              content: "MTWTFSS"[i]!,
              offset: [x, 136],
              fontSize: 12,
              fill: themed(muted),
            }),
          );
          return { column };
        });
      });
      g.path("average", {
        points: [
          [-136, 30],
          [136, 30],
        ],
        stroke: { color: "#0070f366", width: 1 },
      });
      const tip = g.group(
        "tooltip",
        {
          offset: keyframes(
            day,
            ...days.map(
              (_, i) => [i, [-120 + i * 40, -96], easing.step] as const,
            ),
          ),
        },
        (t) => {
          const bg = t.rect("bg", {
            size: [92, 30],
            radius: 8,
            fill: "#0a0a0a",
          });
          const text = t.text("text", {
            content: keyframes(
              day,
              ...days.map((name, i) => [i, name, easing.step] as const),
            ),
            fontSize: 12,
            weight: 500,
            fill: white,
          });
          return { bg, text };
        },
      );
      return { panel, highlight, tip, bars, texts };
    },
  );

  return { phone, insights, screen, promo, theme, day };
});

const { refs } = checkout;

export const checkoutChecks = [
  ...refs.phone.bag.listed.flatMap((row, i) => [
    check(
      `Item ${i + 1} text is legible`,
      legible({
        layers: [row.name, row.qty, row.price],
        background: refs.phone.screenBg,
      }),
    ),
    check(
      `Item ${i + 1} text never collides`,
      apart(row.name, row.qty, row.price),
    ),
  ]),
  check("Bag items never overlap", apart(...refs.phone.bag.listed)),
  check(
    "Promo text is legible",
    legible({
      layers: [refs.phone.bag.coupon.text],
      background: refs.phone.bag.coupon.bg,
    }),
  ),
  check(
    "Promo row clears the total",
    apart(
      refs.phone.bag.coupon.bg,
      refs.phone.bag.totalLabel,
      refs.phone.bag.total,
    ),
  ),
  check(
    "Bag text is legible",
    legible({
      layers: refs.phone.bag.bagText,
      background: refs.phone.screenBg,
    }),
  ),
  check(
    "Pay label fits the button",
    inside(refs.phone.pay.label, refs.phone.pay.bg),
  ),
  check(
    "Pay spinner fits the button",
    inside(refs.phone.pay.spinner, refs.phone.pay.bg),
  ),
  check(
    "Pay spinner clears the label",
    apart(refs.phone.pay.spinner, refs.phone.pay.label),
  ),
  check(
    "Pay spinner turns within 0–360°",
    within(refs.phone.pay.spinner, "rotate", [0, 360]),
  ),
  check(
    "Pay label is legible",
    legible({ layers: [refs.phone.pay.label], background: refs.phone.pay.bg }),
  ),
  check(
    "Declined title fits the banner",
    inside(refs.phone.declined.title, refs.phone.declined.bg),
  ),
  check(
    "Declined hint fits the banner",
    inside(refs.phone.declined.hint, refs.phone.declined.bg),
  ),
  check(
    "Declined title is legible",
    legible({
      layers: [refs.phone.declined.title],
      background: refs.phone.declined.bg,
    }),
  ),
  check(
    "INTENTIONAL BUG: declined hint is unreadable in the dark theme",
    legible({
      layers: [refs.phone.declined.hint],
      background: refs.phone.declined.bg,
    }),
  ),
  check(
    "Declined banner clears Pay",
    apart(refs.phone.declined.bg, refs.phone.pay.bg),
  ),
  check(
    "Success text is legible",
    legible({
      layers: [refs.phone.success.thanks, refs.phone.success.order],
      background: refs.phone.screenBg,
    }),
  ),
  check(
    "Confetti stays on the display",
    inside(refs.phone.success.confetti, refs.phone.screenBg),
  ),
  check(
    "Status bar is legible",
    legible({ layers: [refs.phone.clock], background: refs.phone.screenBg }),
  ),
  check("Phone stays on stage", onStage(refs.phone.device)),
  check(
    "Tooltip text is legible",
    legible({
      layers: [refs.insights.tip.text],
      background: refs.insights.tip.bg,
    }),
  ),
  check(
    "Tooltip stays inside the panel",
    inside(refs.insights.tip, refs.insights.panel),
  ),
  check(
    "Tooltip clears the figures",
    apart(refs.insights.tip, refs.insights.texts[2]!),
  ),
  check(
    "Insights text is legible",
    legible({ layers: refs.insights.texts, background: refs.insights.panel }),
  ),
  check("Insights fit on stage", onStage(refs.insights.panel)),
  check(
    "Phone clears the insights",
    apart(refs.phone.device, refs.insights.panel),
  ),
];

export const demo: Demo = {
  title: "Checkout",
  scene: checkout,
  checks: checkoutChecks,
  facts: () => {
    const turn = track(checkout, "phone/pay/spinner", "rotate", {
      params: { screen: "paying" },
    });
    const paying = { params: { screen: "paying" } };
    const payFill = at(checkout, {
      time: 1,
      params: { screen: "paying" },
    }).value(refs.phone.pay.bg, "fill");
    return [
      [
        "spinner visible while paying",
        spans(intervals(checkout, shown("phone/pay/spinner"), paying).during),
      ],
      [
        "spinner visible while shopping",
        spans(intervals(checkout, shown("phone/pay/spinner")).during),
      ],
      [
        "bag bounds at 1.2s",
        box(
          at(checkout, { time: 1.2, params: { screen: "bag" } }).bounds(
            refs.phone.bag,
          ),
        ),
      ],
      [
        "pay fill while paying",
        payFill.kind === "solid"
          ? payFill.color.map((n) => n.toFixed(2)).join(",")
          : payFill.kind,
      ],
      [
        "tooltip on day 2",
        String(
          at(checkout, { time: 1, params: { day: 2 } }).layer(
            refs.insights.tip.text,
          ).content,
        ),
      ],
      [
        "spinner rotation while paying",
        `${turn.segments.length} segments, exact ${turn.exact}`,
      ],
      [
        "capabilities",
        Object.entries(capabilities(checkout))
          .map(([k, v]) => `${k}=${v}`)
          .join(" "),
      ],
    ];
  },
};
