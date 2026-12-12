import { easing, keyframes, solid, time, type SceneIR } from "motionir";
import { draw } from "motionir/canvas";
import { at } from "motionir/query";
import { kinetic } from "../../examples/kinetic.ts";
import { directed } from "../../examples/penumbra-short.ts";

const id = "flight/eye";
const canvas = document.createElement("canvas");
canvas.width = canvas.height = 72;
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

function crop(ir: SceneIR, t: number, scale: number) {
  const { min, max } = at(ir, t).bounds(id)!;
  ctx.resetTransform();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(
    scale,
    0,
    0,
    scale,
    36 - Math.round(((min[0] + max[0]) * scale) / 2),
    36 - Math.round(((min[1] + max[1]) * scale) / 2),
  );
  draw(ctx, ir, t);
}

const luma = (frame: Uint8ClampedArray, i: number) =>
  0.2126 * frame[i]! + 0.7152 * frame[i + 1]! + 0.0722 * frame[i + 2]!;

function crossings(without: SceneIR) {
  const bright = (t: number) => {
    crop(without, t, 1);
    return luma(ctx.getImageData(36, 36, 1, 1).data, 0) > 130;
  };
  const times = [];
  let last = bright(0);
  for (let i = 1; i <= without.duration * 10; i++) {
    if (bright(i / 10) === last) continue;
    let from = (i - 1) / 10;
    let to = i / 10;
    for (let j = 0; j < 8; j++) {
      const mid = (from + to) / 2;
      if (bright(mid) === last) from = mid;
      else to = mid;
    }
    times.push(to);
    last = !last;
  }
  return times;
}

function edit(ir: SceneIR, start: number, end: number): SceneIR {
  const fill = keyframes(
    time,
    [0, solid("#fff2ca"), easing.step],
    [start, solid("#09132d"), easing.step],
    [end, solid("#fff2ca")],
  );
  return {
    ...ir,
    bindings: { ...ir.bindings, [id]: { ...ir.bindings[id], fill } },
  };
}

const sheet = document.createElement("canvas");
sheet.width = 864;
sheet.height = 480;
const ink = sheet.getContext("2d")!;
ink.fillStyle = "#101325";
ink.fillRect(0, 0, sheet.width, sheet.height);
ink.imageSmoothingEnabled = false;
ink.fillStyle = "#fff2ca";
ink.font = "15px sans-serif";

function review(ir: SceneIR, row: number) {
  const without: SceneIR = {
    ...ir,
    bindings: {
      ...ir.bindings,
      [id]: { ...ir.bindings[id], visible: { kind: "const", value: false } },
    },
  };
  const times = crossings(without);
  const [start, end] = times;
  if (start === undefined || end === undefined || times.length !== 2)
    throw Error("Expected two lighting changes at the eye");
  const edited = edit(ir, start, end);
  const late = edit(ir, start + 0.15, end + 0.15);
  return [0, 0.5].flatMap((phase) =>
    [1, 0.5].map((scale) => {
      const samples = [];
      for (let i = 0; i < ir.duration * 30; i++) {
        const t = (i + phase) / 30;
        if (
          (phase !== 0 || scale !== 1) &&
          !times.some((time) => Math.abs(time - t) < 0.4)
        )
          continue;
        crop(without, t, scale);
        const bare = ctx.getImageData(24, 24, 24, 24).data;
        function contribution(scene: SceneIR) {
          crop(scene, t, scale);
          const frame = ctx.getImageData(24, 24, 24, 24).data;
          let peak = 0;
          for (let j = 0; j < frame.length; j += 4) {
            peak = Math.max(peak, Math.abs(luma(frame, j) - luma(bare, j)));
          }
          return Math.round(peak);
        }
        samples.push({
          t,
          original: contribution(ir),
          edited: contribution(edited),
          late: contribution(late),
        });
      }
      const worst = samples.reduce((a, b) => (a.original < b.original ? a : b));
      if (phase === 0 && scale === 1) {
        for (const [col, scene] of [ir, edited, late, without].entries()) {
          crop(scene, worst.t, 1);
          const x = col * 216;
          const y = row * 240;
          ink.drawImage(canvas, x, y, 216, 216);
          ink.fillText(
            `${["Original", "Synced", "150 ms late", "No eye"][col]} · ${worst.t.toFixed(3)} s`,
            x + 10,
            y + 233,
          );
        }
      }
      return {
        duration: ir.duration,
        phase,
        scale,
        start,
        end,
        t: worst.t,
        original: worst.original,
        edited: Math.min(...samples.map((s) => s.edited)),
        late: Math.min(...samples.map((s) => s.late)),
      };
    }),
  );
}
const rows = [...review(kinetic.ir, 0), ...review(directed.ir, 1)];
Object.assign(window, {
  detail: { rows, png: sheet.toDataURL().split(",")[1] },
});
