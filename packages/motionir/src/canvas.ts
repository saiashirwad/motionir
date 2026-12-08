import { normalize, paintMaxAlpha, textBoxOf } from "./evaluate.ts";
import type { Color, Paint, PathSeg } from "./ir.ts";
import { frameOf } from "./motion.ts";
import { pathBounds } from "./space.ts";
import { irOf, type FrameInput, type SceneLike } from "./types.ts";

const css = ([r, g, b, a]: Color) =>
  `rgba(${r * 255}, ${g * 255}, ${b * 255}, ${a})`;

const alignment = { start: "left", middle: "center", end: "right" } as const;

function fillStyleOf(
  context: CanvasRenderingContext2D,
  paint: Paint,
  minX: number,
  minY: number,
  width: number,
  height: number,
): string | CanvasGradient {
  if (paint.kind === "solid") return css(paint.color);
  let gradient: CanvasGradient;
  if (paint.kind === "linear") {
    gradient = context.createLinearGradient(
      minX + paint.from[0] * width,
      minY + paint.from[1] * height,
      minX + paint.to[0] * width,
      minY + paint.to[1] * height,
    );
  } else if (paint.kind === "radial") {
    const cx = minX + paint.center[0] * width;
    const cy = minY + paint.center[1] * height;
    gradient = context.createRadialGradient(
      cx,
      cy,
      0,
      cx,
      cy,
      paint.radius * Math.max(width, height),
    );
  } else {
    const cx = minX + paint.center[0] * width;
    const cy = minY + paint.center[1] * height;
    if (typeof context.createConicGradient === "function") {
      gradient = context.createConicGradient(
        (paint.angle * Math.PI) / 180,
        cx,
        cy,
      );
    } else {
      return css(paint.stops[0]?.[1] ?? [0, 0, 0, 0]);
    }
  }
  for (const [at, color] of paint.stops) gradient.addColorStop(at, css(color));
  return gradient;
}

function tracePath(
  context: CanvasRenderingContext2D,
  segments: ReadonlyArray<PathSeg>,
): void {
  context.beginPath();
  for (const seg of segments) {
    switch (seg.kind) {
      case "move":
        context.moveTo(seg.to[0], seg.to[1]);
        break;
      case "line":
        context.lineTo(seg.to[0], seg.to[1]);
        break;
      case "cubic":
        context.bezierCurveTo(
          seg.c1[0],
          seg.c1[1],
          seg.c2[0],
          seg.c2[1],
          seg.to[0],
          seg.to[1],
        );
        break;
      case "close":
        context.closePath();
        break;
    }
  }
}

export function draw(
  context: CanvasRenderingContext2D,
  scene: SceneLike,
  input: FrameInput,
  images: ReadonlyMap<string, HTMLImageElement> = new Map(),
): void {
  const ir = irOf(scene);
  const frame = frameOf(ir, normalize(input));
  const visit = (id: string) => {
    const layer = ir.layers[id];
    if (layer === undefined) return;
    const state = frame.layer(id);
    if (!state.visible) return;
    context.save();
    context.transform(...state.local);
    context.globalAlpha *= state.localOpacity;
    const [w, h] = state.size;
    const outline = () => {
      if (state.stroke.width <= 0) return;
      context.strokeStyle = css(state.stroke.color);
      context.lineWidth = state.stroke.width;
      context.stroke();
    };
    const traceRect = () => {
      context.beginPath();
      context.roundRect(-w / 2, -h / 2, w, h, state.radius);
    };
    const traceEllipse = () => {
      context.beginPath();
      context.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    };
    switch (layer.kind) {
      case "group":
        layer.children.forEach(visit);
        break;
      case "clip":
        if (layer.shape.kind === "rect") traceRect();
        else if (layer.shape.kind === "ellipse") traceEllipse();
        else tracePath(context, layer.shape.segments);
        context.clip();
        layer.children.forEach(visit);
        break;
      case "rect":
        context.fillStyle = fillStyleOf(
          context,
          state.fill,
          -w / 2,
          -h / 2,
          w,
          h,
        );
        traceRect();
        context.fill();
        outline();
        break;
      case "ellipse":
        context.fillStyle = fillStyleOf(
          context,
          state.fill,
          -w / 2,
          -h / 2,
          w,
          h,
        );
        traceEllipse();
        context.fill();
        outline();
        break;
      case "path": {
        tracePath(context, layer.segments);
        if (paintMaxAlpha(state.fill) > 0) {
          const box = pathBounds(layer.segments);
          const minX = box ? box.min[0] : -w / 2;
          const minY = box ? box.min[1] : -h / 2;
          const bw = box ? box.max[0] - box.min[0] : w;
          const bh = box ? box.max[1] - box.min[1] : h;
          context.fillStyle = fillStyleOf(
            context,
            state.fill,
            minX,
            minY,
            bw,
            bh,
          );
          context.fill();
        }
        outline();
        break;
      }
      case "text": {
        const content = frame.value(id, "content");
        const [left, top] = textBoxOf(ir, id, content).min;
        context.fillStyle = fillStyleOf(context, state.fill, left, top, w, h);
        context.font = `${layer.weight} ${layer.fontSize}px ${layer.font}`;
        context.fontKerning = "none";
        context.textRendering = "optimizeSpeed";
        context.textAlign = alignment[layer.anchor];
        context.textBaseline = "alphabetic";
        context.fillText(content, 0, layer.baseline);
        break;
      }
      case "image": {
        const loaded = images.get(layer.src);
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
