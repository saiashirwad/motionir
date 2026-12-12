import { draw } from "motionir/canvas";
import type { SceneIR } from "motionir";
import { directed } from "../../examples/penumbra-short.ts";
import { kinetic } from "../../examples/kinetic.ts";

import { initialFade } from "./fade.ts";

const canvas = document.createElement("canvas");
canvas.width = 480;
canvas.height = 270;
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
ctx.scale(0.25, 0.25);

function pixels(scene: SceneIR, t: number) {
  ctx.clearRect(0, 0, 1920, 1080);
  draw(ctx, scene, t);
  return ctx.getImageData(0, 0, 480, 270).data;
}

const luma = (pixels: Uint8ClampedArray, i: number) =>
  0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!;

function review(ir: SceneIR) {
  const background: SceneIR = {
    ...ir,
    bindings: {
      ...ir.bindings,
      flight: {
        ...ir.bindings.flight,
        visible: { kind: "const", value: false },
      },
    },
  };
  const subject = { ...ir, root: "flight" };

  const samples = Array.from({ length: ir.duration * 20 }, (_, index) => {
    const time = index / 20;
    const backdrop = pixels(background, time);
    const bird = pixels(subject, time);
    let faint = 0;
    let opaque = 0;
    for (let i = 0; i < bird.length; i += 4) {
      if (bird[i + 3]! < 250) continue;
      opaque++;
      if (Math.abs(luma(bird, i) - luma(backdrop, i)) < 25) faint++;
    }
    return { time, fraction: faint / opaque };
  });
  const selected: typeof samples = [];
  for (const sample of samples.toSorted((a, b) => b.fraction - a.fraction)) {
    if (selected.every((other) => Math.abs(sample.time - other.time) >= 0.5))
      selected.push(sample);
    if (selected.length === 5) break;
  }
  const ranked = samples.map((s) => s.fraction).sort((a, b) => a - b);
  const mid = Math.floor(ranked.length / 2);
  return { selected, median: (ranked[mid - 1]! + ranked[mid]!) / 2 };
}
Object.assign(window, {
  silhouetteReview: {
    fade: review(initialFade(kinetic.ir)),
    sweep: review(kinetic.ir),
    directed: review(directed.ir),
  },
});
