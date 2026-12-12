import { easing, keyframes, solid, time, type SceneIR } from "motionir";

export function initialFade(ir: SceneIR): SceneIR {
  const ink = solid("#09132d");
  const ivory = solid("#fff2ca");
  const fill = keyframes(
    time,
    [3, ink, easing.inOut],
    [3.28, ivory],
    [8.55, ivory, easing.inOut],
    [8.9, ink],
  );
  const bindings = { ...ir.bindings };
  for (const id of [
    "flight/body",
    "flight/near",
    "flight/lower",
    "flight/upper",
  ])
    bindings[id] = { ...bindings[id], fill };
  return { ...ir, bindings };
}
