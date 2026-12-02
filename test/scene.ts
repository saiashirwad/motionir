import { choice, keys, loop, motion, range, shape, span, when } from "../src/build.ts";
import type { Interactive } from "../src/model.ts";

export const card = {
  kind: "interactive",
  root: "stage",
  nodes: {
    stage: { kind: "group", children: ["card", "dot", "dial"] },
    card: { kind: "shape" },
    dot: { kind: "shape" },
    dial: { kind: "shape" },
  },
  clocks: {
    time: { kind: "root", duration: 4 },
    intro: { kind: "span", parent: "time", start: 1, duration: 1 },
    pulse: { kind: "loop", parent: "time", period: 2 },
    progress: { kind: "input", input: "progress" },
    hover: { kind: "change", input: "hover", duration: 0.5 },
  },
  lanes: [
    { kind: "opacity", node: "card", clock: "intro", keys: [{ t: 0, value: 0 }, { t: 1, value: 1 }] },
    {
      kind: "scale",
      node: "dot",
      clock: "pulse",
      keys: [{ t: 0, value: [1, 1] }, { t: 1, value: [2, 2] }, { t: 2, value: [1, 1] }],
    },
    { kind: "rotate", node: "dial", clock: "progress", keys: [{ t: 0, value: 0 }, { t: 1, value: 360 }] },
  ],
  inputs: {
    hover: { kind: "choice", values: ["off", "on"] },
    progress: { kind: "range", min: 0, max: 1 },
  },
  variants: [{ input: "hover", value: "on", set: [{ kind: "offset", node: "card", value: [0, -10] }] }],
} as const satisfies Interactive;

export const built = motion("stage", { duration: 4 }, function* () {
  const intro = yield* span("intro", 1, 1);
  const pulse = yield* loop("pulse", 2);
  const hover = yield* choice("hover", ["off", "on"], 0.5);
  const progress = yield* range("progress", 0, 1);
  yield* shape("card", { opacity: keys(intro, [0, 0], [1, 1]), offset: when(hover, { on: [0, -10] }) });
  yield* shape("dot", { scale: keys(pulse, [0, [1, 1]], [1, [2, 2]], [2, [1, 1]]) });
  yield* shape("dial", { rotate: keys(progress, [0, 0], [1, 360]) });
});
