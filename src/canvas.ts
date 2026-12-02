import { poseAt } from "./evaluate.ts";
import type { Color, Event, Id, InputId, Stroke, Trace, Vec } from "./model.ts";
import { hitTest, local } from "./space.ts";
import type { Checked } from "./validate.ts";

const css = ([r, g, b, a]: Color) => `rgba(${r * 255}, ${g * 255}, ${b * 255}, ${a})`;

export function preload(motion: Checked): ReadonlyMap<string, HTMLImageElement> {
  const sources = Object.values(motion.nodes).flatMap((node) => (node.kind === "image" ? [node.src] : []));
  return new Map(
    sources.map((src) => {
      const image = new Image();
      image.src = src;
      return [src, image];
    }),
  );
}

export function draw(context: CanvasRenderingContext2D, motion: Checked, trace: Trace, images: ReadonlyMap<string, HTMLImageElement> = new Map()): void {
  const visit = (id: Id) => {
    const node = motion.nodes[id];
    if (node === undefined) return;
    const pose = poseAt(motion, id, trace);
    if (pose.opacity <= 0) return;
    context.save();
    context.transform(...local(pose));
    context.globalAlpha *= pose.opacity;
    const [w, h] = pose.size;
    context.fillStyle = css(pose.fill);
    const outline = (stroke: Stroke) => {
      if (stroke.kind === "none") return;
      context.strokeStyle = css(stroke.color);
      context.lineWidth = stroke.width;
      context.stroke();
    };
    switch (node.kind) {
      case "group":
        node.children.forEach(visit);
        break;
      case "rect":
        context.beginPath();
        context.roundRect(-w / 2, -h / 2, w, h, node.radius);
        context.fill();
        outline(node.stroke);
        break;
      case "ellipse":
        context.beginPath();
        context.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
        context.fill();
        outline(node.stroke);
        break;
      case "path": {
        context.beginPath();
        node.points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
        if (node.closed) {
          context.closePath();
          context.fill();
        }
        outline(node.stroke);
        break;
      }
      case "text":
        context.font = `${node.weight} ${node.fontSize}px ${node.font}`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(node.content, 0, 0);
        break;
      case "image": {
        const loaded = images.get(node.src);
        if (loaded?.complete) context.drawImage(loaded, -w / 2, -h / 2, w, h);
        break;
      }
      case "hole":
        context.setLineDash([6, 4]);
        context.strokeStyle = "rgba(127, 127, 127, 0.8)";
        context.strokeRect(-w / 2, -h / 2, w, h);
        break;
    }
    context.restore();
  };
  visit(motion.root);
}

export interface Player {
  readonly trace: () => Trace;
  readonly choose: (input: InputId, value: string) => void;
  readonly set: (input: InputId, value: number) => void;
  readonly hit: (point: Vec) => Id | undefined;
  readonly restart: () => void;
  readonly stop: () => void;
}

export function play(canvas: HTMLCanvasElement, motion: Checked, onFrame: (trace: Trace) => void = () => {}): Player {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  const images = preload(motion);
  const ratio = window.devicePixelRatio;
  canvas.width = motion.size[0] * ratio;
  canvas.height = motion.size[1] * ratio;
  canvas.style.width = `${motion.size[0]}px`;
  canvas.style.height = `${motion.size[1]}px`;
  let started = performance.now();
  let events: Event[] = [];
  let frame = 0;
  const now = () => (performance.now() - started) / 1000;
  const trace = (): Trace => ({ time: now(), events });
  const tick = () => {
    const current = trace();
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, motion.size[0], motion.size[1]);
    draw(context, motion, current, images);
    onFrame(current);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return {
    trace,
    choose: (input, value) => {
      events = [...events, { kind: "choose", at: now(), input, value }];
    },
    set: (input, value) => {
      events = [...events, { kind: "set", at: now(), input, value }];
    },
    hit: (point) => hitTest(motion, point, trace()),
    restart: () => {
      started = performance.now();
      events = [];
    },
    stop: () => cancelAnimationFrame(frame),
  };
}
