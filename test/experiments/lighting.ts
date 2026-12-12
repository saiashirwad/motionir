import { easing, keyframes, time, type SceneIR } from "motionir";
import { directed } from "../../examples/penumbra-short.ts";

export type Lighting = readonly [
  enter: number,
  exit: number,
  wing: number,
  tail: number,
];

export function relight([enter, exit, wing, tail]: Lighting): SceneIR {
  const { ir } = directed;
  const bindings = { ...ir.bindings };
  const moon = "sun/transit/moon";
  bindings[moon] = {
    ...bindings[moon],
    offset: keyframes(
      time,
      [0.95, [680, 0], easing.inOut],
      [3.04, [0, 0]],
      [4.1, [0, 0], easing.inOut],
      [6.02, [-680, 0]],
    ),
  };
  for (const [part, delay] of [
    ["body", 0],
    ["near", wing],
    ["upper", tail],
    ["lower", tail],
  ] as const) {
    const id = "flight/" + part;
    const fill = bindings[id]?.fill;
    if (fill?.kind !== "keyframes" || fill.keyframes.length !== 4)
      throw new Error(id);
    const cues = [enter, enter + 0.32, exit, exit + 0.32];
    bindings[id] = {
      ...bindings[id],
      fill: {
        ...fill,
        keyframes: fill.keyframes.map((key, i) => ({
          ...key,
          at: cues[i]! + delay,
        })),
      },
    };
  }
  return { ...ir, bindings };
}
