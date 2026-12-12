import { keyframes, time, type SceneIR } from "motionir";
import { kinetic } from "../../examples/kinetic.ts";

export function flock(travel: number): SceneIR {
  const { ir } = kinetic;
  return {
    ...ir,
    bindings: {
      ...ir.bindings,
      flock: {
        ...ir.bindings.flock,
        scale: { kind: "const", value: [2, 2] },
        offset: keyframes(
          time,
          [5.8, [2040 + travel, 205]],
          [6, [2040, 205]],
          [6.2, [2040 - travel, 205]],
        ),
      },
    },
  };
}
