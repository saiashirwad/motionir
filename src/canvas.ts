import { normalize } from "./evaluate.ts";
import type { Color } from "./ir.ts";
import { frameOf } from "./motion.ts";
import { irOf, type FrameInput, type SceneLike } from "./types.ts";

const css = ([r, g, b, a]: Color) => `rgba(${r * 255}, ${g * 255}, ${b * 255}, ${a})`;

export function draw(context: CanvasRenderingContext2D, scene: SceneLike, input: FrameInput, images: ReadonlyMap<string, HTMLImageElement> = new Map()): void {
  const ir = irOf(scene);
  const frame = frameOf(ir, normalize(input));
  const visit = (id: string) => {
    const node = ir.nodes[id];
    if (node === undefined) return;
    const state = frame.node(id);
    if (!state.visible) return;
    context.save();
    context.transform(...state.local);
    context.globalAlpha *= state.localOpacity;
    const [w, h] = state.size;
    context.fillStyle = css(state.fill);
    const outline = () => {
      if (state.stroke.width <= 0) return;
      context.strokeStyle = css(state.stroke.color);
      context.lineWidth = state.stroke.width;
      context.stroke();
    };
    switch (node.kind) {
      case "group":
        node.children.forEach(visit);
        break;
      case "rect":
        context.beginPath();
        context.roundRect(-w / 2, -h / 2, w, h, state.radius);
        context.fill();
        outline();
        break;
      case "ellipse":
        context.beginPath();
        context.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
        context.fill();
        outline();
        break;
      case "path":
        context.beginPath();
        node.points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
        if (node.closed) {
          context.closePath();
          context.fill();
        }
        outline();
        break;
      case "text":
        context.font = `${node.weight} ${node.fontSize}px ${node.font}`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(state.content ?? "", 0, 0);
        break;
      case "image": {
        const loaded = images.get(node.src);
        if (loaded?.complete) context.drawImage(loaded, -w / 2, -h / 2, w, h);
        break;
      }
      case "hole":
        break;
    }
    context.restore();
  };
  visit(ir.root);
}
