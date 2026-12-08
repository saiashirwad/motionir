import { draw } from "motionir/canvas";
import { at } from "motionir/query";
import type { Sheet } from "./sheet.ts";

const sheet: Sheet = JSON.parse(
  document.getElementById("sheet")?.textContent ?? "",
);
await Promise.all([...document.fonts].map((face) => face.load()));
const canvas = document.querySelector("canvas")!;
const context = canvas.getContext("2d")!;
const { scale, cells } = sheet;
const [width, height] = sheet.size;
canvas.width = width * scale;
canvas.height = height * scale;
canvas.style.width = `${width}px`;
canvas.style.height = `${height}px`;
context.scale(scale, scale);

const captioned = cells.length > 1;
const mono = "ui-monospace, Menlo, monospace";
const danger = "#ff2d55";

const fit = (text: string, room: number): string => {
  if (context.measureText(text).width <= room) return text;
  let cut = text.length;
  while (cut > 1 && context.measureText(`${text.slice(0, cut)}…`).width > room)
    cut--;
  return `${text.slice(0, cut)}…`;
};

if (captioned) {
  context.fillStyle = "#18181b";
  context.fillRect(0, 0, width, height);
}

for (const cell of cells) {
  const [x, y, w, h] = cell.box;
  context.save();
  context.translate(x, y);
  context.beginPath();
  context.rect(0, 0, w, h);
  context.clip();
  draw(context, sheet.ir, cell.trace);
  const frame = at(sheet.ir, cell.trace);
  context.font = `10px ${mono}`;
  context.textBaseline = "bottom";
  for (const id of cell.marks) {
    const box = frame.bounds(id);
    if (box === undefined) continue;
    const [left, top] = box.min;
    context.strokeStyle = danger;
    context.lineWidth = 1.5;
    context.strokeRect(left, top, box.max[0] - left, box.max[1] - top);
    const tag = context.measureText(id).width + 6;
    const tagLeft = Math.max(0, Math.min(left, w - tag));
    const tagTop = top < 13 ? top : top - 13;
    context.fillStyle = danger;
    context.fillRect(tagLeft, tagTop, tag, 13);
    context.fillStyle = "#fff";
    context.fillText(id, tagLeft + 3, tagTop + 12);
  }
  context.restore();
  if (captioned) {
    context.save();
    context.translate(x, y);
    context.strokeStyle = "#3f3f46";
    context.lineWidth = 1;
    context.strokeRect(-0.5, -0.5, w + 1, h + 1);
    context.font = `12px ${mono}`;
    context.textBaseline = "top";
    context.fillStyle = "#d4d4d8";
    context.fillText(fit(cell.label, w), 0, h + 7);
    context.restore();
  }
}
