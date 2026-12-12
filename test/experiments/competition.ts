import type { SceneIR } from "motionir";
import { draw } from "motionir/canvas";
import { kinetic } from "../../examples/kinetic.ts";
import { flock } from "./flock.ts";

const { ir } = kinetic;
const width = 480;
const height = 270;
const canvas = document.createElement("canvas");
canvas.width = width;
canvas.height = height;
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
ctx.scale(0.25, 0.25);

function render(scene: SceneIR, t: number) {
  ctx.clearRect(0, 0, 1920, 1080);
  draw(ctx, scene, t);
  return ctx.getImageData(0, 0, width, height).data;
}

const luma = (p: Uint8ClampedArray, i: number) =>
  0.2126 * p[i]! + 0.7152 * p[i + 1]! + 0.0722 * p[i + 2]!;

const subject = { ...ir, root: "flight" };
const frames = Array.from({ length: 25 }, (_, i) => {
  const t = (228 + i) / 40;
  return { t, mask: render(subject, t) };
});

function review(scene: SceneIR, phase: number) {
  const pairs = frames.filter((_, i) => i % 2 === phase);
  let previous = render(scene, pairs[0]!.t);
  return pairs.slice(1).map(({ t, mask }, index) => {
    const next = render(scene, t);
    const before = pairs[index]!.mask;
    let bird = 0;
    const change = new Float64Array(width * height);
    for (let p = 0; p < change.length; p++) {
      const i = p * 4;
      const energy = ((luma(previous, i) - luma(next, i)) / 255) ** 2;
      if (before[i + 3]! || mask[i + 3]!) {
        bird += energy;
      }
      change[p] = energy;
    }
    let rival = { energy: 0, x: 0, y: 0 };
    for (let y = 0; y <= height - 90; y += 45) {
      tile: for (let x = 0; x <= width - 80; x += 40) {
        let energy = 0;
        for (let row = y; row < y + 90; row++) {
          for (let col = x; col < x + 80; col++) {
            const pixel = row * width + col;
            if (before[pixel * 4 + 3]! || mask[pixel * 4 + 3]!) continue tile;
            energy += change[pixel]!;
          }
        }
        if (energy > rival.energy) rival = { energy, x, y };
      }
    }
    previous = next;
    return { t, bird, ...rival };
  });
}

const sheet = document.createElement("canvas");
sheet.width = width * 3;
sheet.height = (height + 32) * 3;
const ink = sheet.getContext("2d")!;
ink.fillStyle = "#101325";
ink.fillRect(0, 0, sheet.width, sheet.height);
ink.font = "16px sans-serif";
ink.fillStyle = "#fff2ca";
ink.strokeStyle = "#69ffea";
ink.lineWidth = 2;
const rows = [ir, flock(260), flock(0)].map((scene, row) => {
  const name = ["Original", "Crossing", "Held"][row]!;
  const samples = review(scene, 0);
  for (const [col, t] of [5.95, 6, 6.05].entries()) {
    const x = col * width;
    const y = row * (height + 32);
    const sample = samples.find((s) => s.t === t)!;
    render(scene, t);
    ink.drawImage(canvas, x, y);
    ink.strokeRect(x + sample.x + 1, y + sample.y + 1, 78, 88);
    ink.fillText(
      `${name}    ${t.toFixed(2)} s     Other  ${Math.round(sample.energy)}     Swallow  ${Math.round(sample.bird)}`,
      x + 12,
      y + height + 22,
    );
  }
  const peak = (series: typeof samples) =>
    series.reduce((a, b) => (a.energy / a.bird >= b.energy / b.bird ? a : b));
  return { name, aligned: peak(samples), shifted: peak(review(scene, 1)) };
});
const crossing = render(flock(260), 6);
const held = render(flock(0), 6);
const identical = crossing.every((channel, i) => channel === held[i]);
Object.assign(window, {
  competition: { identical, rows, png: sheet.toDataURL().split(",")[1] },
});
