import { choice, keys, loop, motion, range, rect, span, when } from "../src/build.ts";
import type { Interactive } from "../src/model.ts";

const box = { kind: "rect", radius: 0, stroke: { kind: "none" } } as const;

export const card = {
  kind: "interactive",
  size: [400, 300],
  root: "stage",
  duration: 4,
  nodes: {
    stage: { kind: "group", children: ["card", "dot", "dial"] },
    card: box,
    dot: box,
    dial: box,
  },
  rest: {},
  clocks: {
    intro: { kind: "span", parent: "time", start: 1, duration: 1 },
    pulse: { kind: "loop", parent: "time", period: 2 },
    progress: { kind: "input", input: "progress" },
  },
  tracks: {
    card: { opacity: { clock: "intro", keys: [{ at: 0, value: 0, ease: { kind: "linear" } }, { at: 1, value: 1, ease: { kind: "linear" } }] } },
    dot: {
      scale: {
        clock: "pulse",
        keys: [{ at: 0, value: [1, 1], ease: { kind: "linear" } }, { at: 1, value: [2, 2], ease: { kind: "linear" } }, { at: 2, value: [1, 1], ease: { kind: "linear" } }],
      },
    },
    dial: { rotate: { clock: "progress", keys: [{ at: 0, value: 0, ease: { kind: "linear" } }, { at: 1, value: 360, ease: { kind: "linear" } }] } },
  },
  inputs: {
    hover: {
      kind: "choice",
      initial: "off",
      values: { off: { transition: 0.5, set: {} }, on: { transition: 0.5, set: { card: { offset: [0, -10] } } } },
    },
    progress: { kind: "range", initial: 0, min: 0, max: 1 },
  },
} as const satisfies Interactive;

export const built = motion("stage", { size: [400, 300], duration: 4 }, function* () {
  const intro = yield* span("intro", 1, 1);
  const pulse = yield* loop("pulse", 2);
  const hover = yield* choice("hover", ["off", "on"], 0.5);
  const progress = yield* range("progress", 0, 1);
  yield* rect("card", { opacity: keys(intro, [0, 0], [1, 1]), offset: when(hover, { on: [0, -10] }) });
  yield* rect("dot", { scale: keys(pulse, [0, [1, 1]], [1, [2, 2]], [2, [1, 1]]) });
  yield* rect("dial", { rotate: keys(progress, [0, 0], [1, 360]) });
});
