import {
  createTarget,
  type EmitResult,
  type Handling,
  type Target,
} from "motionir/target";
import { renderSvg, type SvgFont, type SvgOptions } from "./render.ts";

export type { SvgFont, SvgOptions };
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
  "paint.solid": "native",
  "paint.linear": "native",
  "paint.radial": "native",
  "paint.conic": "dropped",
  "paint.kindSwitch": "approximated",
  "text.animated": "baked",
  stroke: "native",
  "stroke.trim": "native",
  "stroke.dash": "native",
};

export const target: Target<string, SvgOptions> = createTarget(
  "svg",
  supports,
  renderSvg,
);
export const emit = target.emit;
