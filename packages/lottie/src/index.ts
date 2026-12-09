import {
  createTarget,
  type EmitResult,
  type Handling,
  type Target,
} from "motionir/target";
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
  "paint.solid": "native",
  "paint.linear": "native",
  "paint.radial": "native",
  "paint.conic": "dropped",
  "paint.kindSwitch": "approximated",
  "paint.textGradient": "dropped",
  "text.animated": "native",
  stroke: "native",
  "stroke.trim": "native",
  "stroke.dash": "native",
};

export const target: Target<LottieAnimation, LottieOptions> = createTarget(
  "lottie",
  supports,
  renderLottie,
);
export const emit = target.emit;
