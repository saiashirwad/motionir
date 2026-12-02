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

const ink = { light: hex("#14171c"), dark: hex("#f3f5f8") };
const muted = hex("#8a94a6");

function* row(index: number, clock: ClockRef, theme: ChoiceRef<"light" | "dark">, title: string, length: string) {
  const y = -20 + index * 44;
  yield* group(
    "row",
    function* () {
      yield* rect("bg", { size: [320, 36], radius: 8, fill: when(theme, { light: hex("#f2f4f7"), dark: hex("#2a2f37") }) });
      yield* text("title", title, { offset: [-80, 0], fontSize: 14, fill: when(theme, ink) });
      yield* text("length", length, { offset: [125, 0], fontSize: 13, fill: muted });
    },
    {
      offset: keys(clock, [0, [-24, y], easing.out], [0.4, [0, y]]),
      opacity: keys(clock, [0, 0], [0.4, 1]),
    },
  );
}

export const built = motion("stage", { size: [720, 440], duration: 6 }, function* () {
  const intro = yield* span("intro", 0.2, 0.8);
  const reveal = yield* span("reveal", after(intro), 0.5);
  const rows = yield* stagger("rows", { count: 3, start: after(reveal), duration: 0.4, step: 0.12 });
  const breathe = yield* loop("breathe", 2.4);
  const spin = yield* loop("spin", 8);
  const hover = yield* choice("hover", ["idle", "lifted"], 0.2);
  const theme = yield* choice("theme", ["light", "dark"], 0.4);
  const volume = yield* range("volume", 0, 1, 0.6);

  yield* rect("backdrop", { size: [720, 440], offset: [360, 220], fill: when(theme, { light: hex("#e9edf2"), dark: hex("#0f1115") }) });

  yield* group(
    "frame",
    function* () {
      yield* group(
        "card",
        function* () {
          yield* rect("panel", {
            size: [380, 300],
            radius: 20,
            fill: when(theme, { light: hex("#ffffff"), dark: hex("#1c2027") }),
            stroke: { color: hex("#0000001a"), width: 1 },
          });
          yield* group(
            "cover",
            function* () {
              yield* ellipse("disc", { size: [84, 84], fill: hex("#ff6b4a") });
              yield* path("groove", [[-28, 0], [28, 0]], { stroke: { color: hex("#ffffffaa"), width: 3 }, rotate: keys(spin, [0, 0], [8, 360]) });
            },
            { offset: [-120, -80], scale: keys(breathe, [0, [1, 1], easing.inOut], [1.2, [1.06, 1.06], easing.inOut], [2.4, [1, 1]]) },
          );
          yield* text("title", "Night Drive", { offset: [40, -96], fontSize: 24, weight: 700, fill: when(theme, ink), opacity: keys(reveal, [0, 0], [0.5, 1]) });
          yield* text("artist", "Glass Harbor", { offset: [20, -66], fontSize: 15, fill: muted, opacity: keys(reveal, [0, 0], [0.5, 1]) });
          const [first, second, third] = rows;
          yield* scope("row0", () => row(0, first, theme, "Overpass", "3:12"));
          yield* scope("row1", () => row(1, second, theme, "Low Tide", "4:05"));
          yield* scope("row2", () => row(2, third, theme, "Signal", "2:48"));
          yield* group(
            "dial",
            function* () {
              yield* ellipse("face", { size: [44, 44], fill: when(theme, { light: hex("#f2f4f7"), dark: hex("#2a2f37") }), stroke: { color: muted, width: 2 } });
              yield* path("needle", [[0, 0], [0, -16]], { stroke: { color: hex("#ff6b4a"), width: 3 }, rotate: keys(volume, [0, -135], [1, 135]) });
            },
            { offset: [150, 118] },
          );
        },
        { offset: when(hover, { idle: [0, 0], lifted: [0, -8] }), scale: when(hover, { idle: [1, 1], lifted: [1.02, 1.02] }) },
      );
    },
    { offset: [360, 220], opacity: keys(intro, [0, 0, easing.out], [0.8, 1]), scale: keys(intro, [0, [0.94, 0.94], easing.back], [0.8, [1, 1]]) },
  );

  yield* text("hint", "hover the card · click it to switch theme · drag the volume slider", { offset: [360, 414], fontSize: 13, fill: muted });
});
