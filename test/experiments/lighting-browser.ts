import { draw } from "motionir/canvas";
import type { SceneIR } from "motionir";
import { relight, type Lighting } from "./lighting.ts";

function review(edit: Lighting, width: number, times: readonly number[]) {
  const ir = relight(edit);
  const backdrop: SceneIR = {
    ...ir,
    bindings: {
      ...ir.bindings,
      flight: {
        ...ir.bindings.flight,
        visible: { kind: "const", value: false },
      },
    },
  };
  const foreground = { ...ir, root: "flight" };
  const c = document.createElement("canvas");
  c.width = width;
  c.height = (width * 9) / 16;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(width / 1920, width / 1920);
  function pixels(scene: SceneIR, t: number) {
    ctx.clearRect(0, 0, 1920, 1080);
    draw(ctx, scene, t);
    return ctx.getImageData(0, 0, c.width, c.height).data;
  }
  const sheet = document.createElement("canvas");
  const brush = sheet.getContext("2d")!;
  if (times.length <= 24) {
    sheet.width = 4 * 320;
    sheet.height = Math.ceil(times.length / 4) * 180;
  }
  const rows = times.map((t, index) => {
    const bg = pixels(backdrop, t);
    const bird = pixels(foreground, t);
    let count = 0,
      low = 0;
    for (let i = 0; i < bird.length; i += 4) {
      if (bird[i + 3]! < 250) continue;
      count++;
      const delta = (j: number) => bird[i + j]! - bg[i + j]!;
      if (
        Math.abs(0.2126 * delta(0) + 0.7152 * delta(1) + 0.0722 * delta(2)) < 25
      )
        low++;
    }
    if (times.length <= 24) {
      pixels(ir, t);
      const x = (index % 4) * 320,
        y = Math.floor(index / 4) * 180;
      brush.drawImage(c, x, y, 320, 180);
      brush.fillStyle = "black";
      brush.fillRect(x, y, 50, 20);
      brush.fillStyle = "white";
      brush.font = "14px monospace";
      brush.fillText(t.toFixed(2), x + 4, y + 15);
    }
    return { t, fraction: low / count };
  });
  return { rows, png: sheet.toDataURL().split(",")[1] };
}
Object.assign(window, { lightingReview: review });
