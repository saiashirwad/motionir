import { normalize, paintMaxAlpha, textBoxOf } from "./evaluate.ts";
import {
  own,
  type ClipShape,
  type Color,
  type Paint,
  type PathSeg,
} from "./ir.ts";
import { frameOf } from "./motion.ts";
import { ellipseSegments, rectSegments, trimSegments } from "./path.ts";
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

function offscreenFor(
  context: CanvasRenderingContext2D,
): CanvasRenderingContext2D | undefined {
  const canvas = context.canvas;
  if (!(canvas?.width > 0 && canvas?.height > 0)) return undefined;
  if (typeof context.getTransform !== "function") return undefined;
  const doc = canvas.ownerDocument;
  if (doc !== null && doc !== undefined) {
    const buffer = doc.createElement("canvas");
    buffer.width = canvas.width;
    buffer.height = canvas.height;
    const off = buffer.getContext("2d");
    if (off !== null) return off;
  }
  if (typeof OffscreenCanvas !== "undefined") {
    const buffer = new OffscreenCanvas(canvas.width, canvas.height);
    const off = buffer.getContext("2d");
    if (off !== null) return off as unknown as CanvasRenderingContext2D;
  }
  return undefined;
}

export function draw(
  context: CanvasRenderingContext2D,
  scene: SceneLike,
  input: FrameInput,
  images: ReadonlyMap<string, HTMLImageElement> = new Map(),
): void {
  const ir = irOf(scene);
  const frame = frameOf(ir, normalize(input));
  const visit = (id: string, ctx: CanvasRenderingContext2D) => {
    const layer = own(ir.layers, id);
    if (layer === undefined) return;
    const state = frame.layer(id);
    if (!state.visible) return;
    const [w, h] = state.size;
    const traceRect = (target: CanvasRenderingContext2D) => {
      target.beginPath();
      target.roundRect(-w / 2, -h / 2, w, h, state.radius);
    };
    const traceEllipse = (target: CanvasRenderingContext2D) => {
      target.beginPath();
      target.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    };
    const clipAperture = (
      target: CanvasRenderingContext2D,
      shape: ClipShape,
    ) => {
      if (shape.kind === "rect") traceRect(target);
      else if (shape.kind === "ellipse") traceEllipse(target);
      else tracePath(target, shape.segments);
      target.clip();
    };
    if (
      layer.kind === "group" &&
      state.localOpacity < 1 &&
      layer.children.length > 0
    ) {
      const off = offscreenFor(ctx);
      if (off !== undefined) {
        off.setTransform(ctx.getTransform());
        off.transform(...state.local);
        if (layer.clip !== undefined) clipAperture(off, layer.clip);
        for (const child of layer.children) visit(child, off);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha *= state.localOpacity;
        ctx.drawImage(off.canvas, 0, 0);
        ctx.restore();
        return;
      }
    }
    ctx.save();
    ctx.transform(...state.local);
    ctx.globalAlpha *= state.localOpacity;
    const outline = (segmentsOfShape: () => ReadonlyArray<PathSeg>) => {
      const [trimStart, trimEnd] = state.stroke.trim;
      if (state.stroke.width <= 0 || trimEnd <= trimStart + 1e-9) return;
      ctx.strokeStyle = css(state.stroke.color);
      ctx.lineWidth = state.stroke.width;
      ctx.lineCap = state.stroke.cap;
      ctx.lineJoin = state.stroke.join;
      if (typeof ctx.setLineDash === "function")
        ctx.setLineDash([...state.stroke.dash]);
      if (trimStart > 1e-9 || trimEnd < 1 - 1e-9) {
        const trimmed = trimSegments(segmentsOfShape(), trimStart, trimEnd);
        if (trimmed.length === 0) return;
        tracePath(ctx, trimmed);
      }
      ctx.stroke();
    };
    switch (layer.kind) {
      case "group":
        if (layer.clip !== undefined) clipAperture(ctx, layer.clip);
        for (const child of layer.children) visit(child, ctx);
        break;
      case "rect":
        ctx.fillStyle = fillStyleOf(ctx, state.fill, -w / 2, -h / 2, w, h);
        traceRect(ctx);
        ctx.fill();
        outline(() => rectSegments(w, h, state.radius));
        break;
      case "ellipse":
        ctx.fillStyle = fillStyleOf(ctx, state.fill, -w / 2, -h / 2, w, h);
        traceEllipse(ctx);
        ctx.fill();
        outline(() => ellipseSegments(w, h));
        break;
      case "path": {
        const segs = frame.value(id, "segments");
        tracePath(ctx, segs);
        if (paintMaxAlpha(state.fill) > 0) {
          const box = pathBounds(segs);
          const minX = box ? box.min[0] : -w / 2;
          const minY = box ? box.min[1] : -h / 2;
          const bw = box ? box.max[0] - box.min[0] : w;
          const bh = box ? box.max[1] - box.min[1] : h;
          ctx.fillStyle = fillStyleOf(ctx, state.fill, minX, minY, bw, bh);
          ctx.fill();
        }
        outline(() => segs);
        break;
      }
      case "text": {
        const content = frame.value(id, "content");
        const [left, top] = textBoxOf(ir, id, content).min;
        ctx.fillStyle = fillStyleOf(ctx, state.fill, left, top, w, h);
        ctx.font = `${layer.weight} ${layer.fontSize}px ${layer.font}`;
        ctx.fontKerning = "none";
        ctx.textRendering = "optimizeSpeed";
        ctx.textAlign = alignment[layer.anchor];
        ctx.textBaseline = "alphabetic";
        ctx.fillText(content, 0, layer.baseline);
        break;
      }
      case "image": {
        const loaded = images.get(layer.src);
        if (loaded?.complete) ctx.drawImage(loaded, -w / 2, -h / 2, w, h);
        break;
      }
    }
    ctx.restore();
  };
  visit(ir.root, context);
}
