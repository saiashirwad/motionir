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
    main: { kind: "root", duration: 4 },
    intro: { kind: "span", parent: "main", start: 1, duration: 1 },
    pulse: { kind: "loop", parent: "main", period: 2 },
    scrub: { kind: "input", input: "progress" },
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
    { kind: "rotate", node: "dial", clock: "scrub", keys: [{ t: 0, value: 0 }, { t: 1, value: 360 }] },
  ],
  inputs: {
    hover: { kind: "choice", values: ["off", "on"] },
    progress: { kind: "range", min: 0, max: 1 },
  },
  variants: [{ input: "hover", value: "on", set: [{ kind: "offset", node: "card", value: [0, -10] }] }],
} as const satisfies Interactive;
