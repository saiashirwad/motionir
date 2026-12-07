import type { SceneLike } from "motionir";
import { createReport, irOf, resolveDuration, type EmitResult, type Handling, type Target } from "motionir/target";
import { renderLottie, type LottieOptions } from "./render.ts";
import type { LottieAnimation } from "./types.ts";

export type { LottieOptions };
export type * from "./types.ts";
export type LottieResult = EmitResult<LottieAnimation>;

export const supports: Readonly<Record<string, Handling>> = {
  animation: "native",
  loop: "baked",
  interactive: "baked",
  "easing.cubic": "native",
  "easing.overshoot": "native",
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
  "paint.textGradient": "approximated",
  "text.animated": "native",
  stroke: "native",
};

export function emit(scene: SceneLike, options: LottieOptions = {}): LottieResult {
  const ir = irOf(scene);
  const duration = resolveDuration(ir, options);
  const { animation, notes } = renderLottie(ir, duration, options);
  const report = createReport("lottie", ir, duration, notes, options.strict ?? false);
  return { output: animation, report };
}

export const target: Target<LottieAnimation, LottieOptions> = {
  name: "lottie",
  supports,
  emit,
};
