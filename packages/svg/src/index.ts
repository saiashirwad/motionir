import type { SceneLike } from "motionir";
import { createReport, irOf, resolveDuration, type EmitResult, type Handling, type Target } from "motionir/target";
import { renderSvg, type SvgOptions } from "./render.ts";

export type { SvgOptions };
export type SvgResult = EmitResult<string>;

export const supports: Readonly<Record<string, Handling>> = {
  animation: "native",
  loop: "baked",
  interactive: "baked",
  "easing.cubic": "native",
  "easing.overshoot": "baked",
  blend: "baked",
  "layer.group": "native",
  "layer.clip.rect": "native",
  "layer.clip.ellipse": "native",
  "layer.clip.path": "native",
  "layer.rect": "native",
  "layer.ellipse": "native",
  "layer.path": "native",
  "layer.text": "native",
  "layer.image": "native",
  "layer.hole": "dropped",
  "paint.solid": "native",
  "paint.linear": "native",
  "paint.radial": "native",
  "paint.conic": "approximated",
  "paint.kindSwitch": "approximated",
  "text.animated": "baked",
  stroke: "native",
};

export function emit(scene: SceneLike, options: SvgOptions = {}): SvgResult {
  const ir = irOf(scene);
  const duration = resolveDuration(ir, options);
  const { svg, notes } = renderSvg(ir, duration, options);
  const report = createReport("svg", ir, duration, notes, options.strict ?? false);
  return { output: svg, report };
}

export const target: Target<string, SvgOptions> = {
  name: "svg",
  supports,
  emit,
};
