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
  range,
  rect,
  scope,
  span,
  stagger,
  text,
  when,
  type ChoiceRef,
  type ClockRef,
} from "../src/build.ts";
import { audit } from "../src/lint.ts";
import type { Color, Event, Vec } from "../src/model.ts";
import { apart, onStage, overlaps, visible, within, type Interval } from "../src/prove.ts";
import type { Demo } from "./demo.ts";
import { legible } from "./rules.ts";

const ink = hex("#0a0a0a");
const muted = hex("#a1a1aa");
const line = hex("#eaeaea");
const white = hex("#ffffff");
const blue = hex("#0070f3");
const green = hex("#16a34a");
const red = hex("#e5484d");

type Screen = "bag" | "paying" | "done" | "declined";

const only = <T>(screen: ChoiceRef<Screen>, shown: ReadonlyArray<Screen>, on: T, off: T) =>
  when(screen, Object.fromEntries((["bag", "paying", "done", "declined"] as const).map((s) => [s, shown.includes(s) ? on : off])) as Record<Screen, T>);

function* item(index: number, name: string, price: string, color: Color, reveal: ClockRef) {
  const y = -112 + index * 62;
  yield* group(
    "item",
    function* () {
      yield* rect("thumb", { size: [44, 44], radius: 10, offset: [-84, 0], fill: color });
      yield* text("name", name, { offset: [-12, -9], fontSize: 14, weight: 500, fill: ink });
      yield* text("qty", "Qty 1", { offset: [-34, 11], fontSize: 12, fill: muted });
      yield* text("price", price, { offset: [80, -9], fontSize: 14, weight: 500, fill: ink });
    },
    { offset: keys(reveal, [0, [16, y], easing.out], [0.35, [0, y]]), opacity: keys(reveal, [0, 0], [0.35, 1]) },
  );
}

function* particle(index: number, burst: ClockRef, screen: ChoiceRef<Screen>) {
  const angle = (index / 14) * Math.PI * 2 + 0.4;
  const reach = 120 + (index % 4) * 45;
  const end: Vec = [Math.cos(angle) * reach, Math.sin(angle) * reach - 40];
  const palette = [blue, green, hex("#f5a623"), hex("#7928ca")];
  yield* rect("bit", {
    size: [8, 14],
    radius: 2,
    fill: palette[index % palette.length]!,
    offset: keys(burst, [0, [0, -40], easing.out], [1.6, end]),
    rotate: keys(burst, [0, 0], [1.6, 180 + index * 40]),
    opacity: only(screen, ["done"], 1, 0),
  });
}

function* bar(index: number, height: number, grow: ClockRef) {
  const x = -120 + index * 40;
  const base = 120;
  yield* rect("column", {
    size: keys(grow, [0, [22, 0], easing.out], [0.5, [22, height]]),
    offset: keys(grow, [0, [x, base], easing.out], [0.5, [x, base - height / 2]]),
    radius: 4,
    fill: index === 5 ? blue : hex("#d4d4d8"),
  });
  yield* text("day", "MTWTFSS"[index]!, { offset: [x, base + 16], fontSize: 11, fill: muted });
}

const built = motion("stage", { size: [720, 480], duration: 6 }, function* () {
  const intro = yield* span("intro", 0, 0.5);
  const items = yield* stagger("items", { count: 3, start: after(intro), duration: 0.35, step: 0.12 });
  const bars = yield* stagger("bars", { count: 7, start: after(intro, 0.2), duration: 0.5, step: 0.08 });
  const spin = yield* loop("spin", 0.9);
  const burst = yield* loop("burst", 2);
  const screen = yield* choice("screen", ["bag", "paying", "done", "declined"], 0.3);
  const promo = yield* choice("promo", ["none", "applied"], 0.25);
  const day = yield* range("day", 0, 6, 5);

  yield* rect("backdrop", { size: [720, 480], offset: [360, 240], fill: hex("#f4f4f5") });

  yield* group(
    "phone",
    function* () {
      yield* rect("device", { size: [264, 456], radius: 40, fill: ink });
      yield* rect("display", { size: [244, 436], radius: 30, fill: white });
      yield* text("clock", "9:41", { offset: [-84, -198], fontSize: 12, weight: 600, fill: ink });

      yield* group(
        "bag",
        function* () {
          yield* text("bag-title", "Your bag", { offset: [-58, -164], fontSize: 20, weight: 600, fill: ink });
          const [first, second, third] = items;
          yield* scope("shoes", () => item(0, "Runner 2", "$64.00", hex("#f97316"), first));
          yield* scope("cap", () => item(1, "Trail cap", "$22.00", hex("#0ea5e9"), second));
          yield* scope("bottle", () => item(2, "Flask", "$34.00", hex("#a855f7"), third));
          yield* path("divider", [[-106, 62], [106, 62]], { stroke: { color: line, width: 1 } });
          yield* group(
            "promo",
            function* () {
              yield* rect("promo-bg", { radius: 10, fill: hex("#f0fdf4"), size: when(promo, { none: [212, 0], applied: [212, 44] }) });
              yield* text("promo-text", "SPRING20  −$24.00", { fontSize: 13, weight: 500, fill: green, opacity: when(promo, { none: 0, applied: 1 }) });
            },
            { offset: [0, 96] },
          );
          yield* text("total-label", "Total", { offset: [-84, 118], fontSize: 14, fill: ink });
          yield* text("total-full", "$120.00", { offset: [76, 118], fontSize: 16, weight: 600, fill: ink, opacity: when(promo, { none: 1, applied: 0 }) });
          yield* text("total-promo", "$96.00", { offset: [80, 118], fontSize: 16, weight: 600, fill: green, opacity: when(promo, { none: 0, applied: 1 }) });
          yield* group(
            "pay",
            function* () {
              yield* rect("pay-bg", { size: [212, 48], radius: 24, fill: only(screen, ["paying"], hex("#52525b"), ink) });
              yield* text("pay-label", "Pay now", { fontSize: 15, weight: 600, fill: white, opacity: only(screen, ["paying"], 0, 1) });
              yield* path("pay-spinner", [[0, -9], [6, -7], [9, -1], [8, 5]], {
                stroke: { color: white, width: 2 },
                rotate: keys(spin, [0, 0], [0.9, 360]),
                opacity: only(screen, ["paying"], 1, 0),
              });
            },
            { offset: [0, 176] },
          );
          yield* group(
            "declined",
            function* () {
              yield* rect("declined-bg", { size: [212, 52], radius: 12, fill: hex("#fef2f2"), stroke: { color: hex("#fecaca"), width: 1 } });
              yield* text("declined-text", "Card declined", { offset: [0, -8], fontSize: 13, weight: 600, fill: red });
              yield* text("declined-hint", "Try another card", { offset: [0, 10], fontSize: 12, fill: hex("#f87171") });
            },
            { offset: only(screen, ["declined"], [0, 150], [0, 120]), opacity: only(screen, ["declined"], 1, 0) },
          );
        },
        { opacity: only(screen, ["bag", "paying", "declined"], 1, 0), offset: only(screen, ["done"], [-24, 0], [0, 0]) },
      );

      yield* group(
        "success",
        function* () {
          yield* ellipse("check-bg", { size: [88, 88], offset: [0, -40], fill: hex("#dcfce7") });
          yield* path("check", [[-16, -40], [-4, -28], [18, -54]], { stroke: { color: green, width: 4 } });
          yield* text("thanks", "Thanks, Ada!", { offset: [0, 30], fontSize: 20, weight: 600, fill: ink });
          yield* text("order", "Order #4821 is confirmed", { offset: [0, 56], fontSize: 13, fill: muted });
          yield* group("confetti", function* () {
            for (let i = 0; i < 14; i++) yield* scope(`bit${i}`, () => particle(i, burst, screen));
          });
        },
        { opacity: only(screen, ["done"], 1, 0), offset: only(screen, ["done"], [0, 0], [24, 0]) },
      );
    },
    { offset: [196, 240], opacity: keys(intro, [0, 0], [0.5, 1]) },
  );

  yield* group(
    "insights",
    function* () {
      yield* rect("panel", { size: [340, 440], radius: 20, fill: white, stroke: { color: line, width: 1 } });
      yield* text("insights-title", "Spending this week", { offset: [-84, -186], fontSize: 14, fill: muted });
      yield* text("insights-total", "$412.80", { offset: [-104, -154], fontSize: 28, weight: 600, fill: ink });
      yield* text("insights-delta", "+12% vs last week", { offset: [-80, -124], fontSize: 12, fill: green });
      yield* rect("highlight", {
        size: [34, 200],
        radius: 8,
        fill: hex("#0070f314"),
        offset: keys(day, ...Array.from({ length: 7 }, (_, i) => [i, [-120 + i * 40, 30], easing.step] as const)),
      });
      const heights = [60, 92, 48, 120, 76, 150, 104];
      for (const [index, clock] of bars.entries()) yield* scope(`bar${index}`, () => bar(index, heights[index]!, clock));
      yield* path("average", [[-136, 30], [136, 30]], { stroke: { color: hex("#0070f366"), width: 1 } });
      yield* group(
        "tooltip",
        function* () {
          yield* rect("tooltip-bg", { size: [92, 30], radius: 8, fill: ink });
          yield* text("tooltip-text", "Tap a day", { fontSize: 12, weight: 500, fill: white });
        },
        { offset: keys(day, ...Array.from({ length: 7 }, (_, i) => [i, [-120 + i * 40, -96], easing.step] as const)) },
      );
    },
    { offset: [530, 240], opacity: keys(intro, [0, 0], [0.5, 1]) },
  );
});

const { refs } = built;
const span_ = ({ from, to }: Interval) => `${from.toFixed(2)}–${to.toFixed(2)}s`;
const on = (input: string, value: string): Event[] => [{ kind: "choose", at: 0, input, value }];

export const demo: Demo = {
  title: "Checkout",
  motion: built.motion,
  audit: (scene) =>
    audit(scene, [
      [apart, { a: refs.shoes.item, b: refs.cap.item }, { label: "Bag items never overlap" }],
      [within, { node: refs["pay-spinner"], property: "rotate", min: 0, max: 360 }, { label: "Pay spinner turns within 0–360°" }],
      [onStage, { node: refs.insights }, { label: "Insights fit on stage" }],
      [apart, { a: refs.declined, b: refs["pay-bg"] }, { label: "Declined banner clears Pay" }],
      [apart, { a: refs["promo-bg"], b: refs["total-label"] }, { label: "Promo row clears the total" }],
      [onStage, { node: refs.confetti }, { label: "Confetti stays on stage" }],
      [onStage, { node: refs.tooltip }, { label: "Tooltip stays on stage" }],
      [legible, { background: refs.display }, { label: "Text contrast", within: refs.phone }],
    ]),
  facts: (scene) => [
    ["Bag visible", visible(scene, refs.bag).map(span_).join(", ") || "never"],
    ["Banner × Pay when declined", overlaps(scene, refs.declined, refs["pay-bg"], on("screen", "declined")).map(span_).join(", ") || "apart"],
    ["Inputs", "screen, promo, day"],
    ["Nodes", String(Object.keys(scene.nodes).length)],
  ],
};
