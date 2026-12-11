import { textBoxOf } from "./evaluate.ts";
import {
  own,
  type Property,
  type PropertyMap,
  type SceneIR,
  type Vec,
} from "./ir.ts";
import type { Timeline } from "./motion.ts";
import {
  apply,
  centered,
  covers,
  coversEllipse,
  coversRoundedRect,
  intersect,
  intersects,
  invert,
  local,
  multiply,
  pathBounds,
  transform,
  union,
} from "./space.ts";
import { clipsOf, isContainer, leavesOf, parentsOf } from "./tree.ts";
import {
  idOf,
  type Box,
  type FrameBase,
  type LayerState,
  type Matrix,
} from "./types.ts";

const shifters = new WeakMap<FrameBase, (dt: number) => FrameBase>();

export function shiftFrame(frame: FrameBase, dt: number): FrameBase {
  const shift = shifters.get(frame);
  if (shift === undefined) throw new Error("cannot shift frame");
  return shift(dt);
}

export function buildFrame(
  ir: SceneIR,
  timeline: Timeline,
  t: number,
): FrameBase {
  const parents = parentsOf(ir);
  const trace = { ...timeline.base, time: t };
  const matrices = new Map<string, Matrix>();
  const locals = new Map<string, Matrix>();
  const alphas = new Map<string, number>();
  const shown = new Map<string, boolean>();
  const boxes = new Map<string, Box | undefined>();
  const states = new Map<string, LayerState>();

  const cached = <K, V>(store: Map<K, V>, key: K, make: () => V): V => {
    if (store.has(key)) return store.get(key) as V;
    const made = make();
    store.set(key, made);
    return made;
  };

  const layerOf = (id: string) => {
    const layer = own(ir.layers, id);
    if (layer === undefined) throw new Error(`unknown layer ${id}`);
    return layer;
  };

  const value = <P extends Property>(
    id: string,
    property: P,
  ): PropertyMap[P] => {
    layerOf(id);
    return timeline.track(id, property).at(t);
  };

  const localOf = (id: string): Matrix =>
    cached(locals, id, () =>
      local({
        offset: value(id, "offset"),
        pivot: value(id, "pivot"),
        rotate: value(id, "rotate"),
        scale: value(id, "scale"),
      }),
    );

  const worldOf = (id: string): Matrix =>
    cached(matrices, id, () => {
      const parent = parents.get(id);
      return parent === undefined
        ? localOf(id)
        : multiply(worldOf(parent), localOf(id));
    });

  const opacityOf = (id: string): number =>
    cached(alphas, id, () => {
      const parent = parents.get(id);
      return (
        value(id, "opacity") * (parent === undefined ? 1 : opacityOf(parent))
      );
    });

  const visibleOf = (id: string): boolean =>
    cached(shown, id, () => {
      const parent = parents.get(id);
      return (
        value(id, "visible") &&
        opacityOf(id) > 0 &&
        (parent === undefined || visibleOf(parent))
      );
    });

  const localAperture = (id: string): Box | undefined => {
    const layer = layerOf(id);
    if (layer.kind !== "group" || layer.clip === undefined) return undefined;
    return layer.clip.kind === "path"
      ? pathBounds(layer.clip.segments)
      : centered(value(id, "size"));
  };

  const apertureWorld = (id: string): Box | undefined => {
    const box = localAperture(id);
    return box === undefined ? undefined : transform(worldOf(id), box);
  };

  const localBox = (id: string): Box | undefined => {
    const layer = layerOf(id);
    switch (layer.kind) {
      case "group":
        return undefined;
      case "path":
        return pathBounds(value(id, "segments"));
      case "text":
        return textBoxOf(ir, id, value(id, "content"));
      default:
        return centered(value(id, "size"));
    }
  };

  const boundsOf = (id: string): Box | undefined =>
    cached(boxes, id, () => {
      const layer = layerOf(id);
      if (isContainer(layer)) {
        return union(
          layer.children
            .filter(visibleOf)
            .map(boundsOf)
            .filter((box): box is Box => box !== undefined),
        );
      }
      const box = localBox(id);
      if (box === undefined) return undefined;
      let current: Box | undefined = transform(worldOf(id), box);
      for (const ancestor of clipsOf(ir, id)) {
        const aperture = apertureWorld(ancestor);
        if (aperture === undefined) return undefined;
        current = intersect(current, aperture);
        if (current === undefined) return undefined;
      }
      return current;
    });

  const insideClip = (clipId: string, point: Vec): boolean => {
    const layer = layerOf(clipId);
    if (layer.kind !== "group" || layer.clip === undefined) return true;
    const localPoint = apply(invert(worldOf(clipId)), point);
    switch (layer.clip.kind) {
      case "rect":
        return coversRoundedRect(
          value(clipId, "size"),
          value(clipId, "radius"),
          localPoint,
        );
      case "ellipse":
        return coversEllipse(value(clipId, "size"), localPoint);
      case "path": {
        const box = pathBounds(layer.clip.segments);
        return box !== undefined && covers(box, localPoint);
      }
    }
  };

  const state = (id: string): LayerState =>
    cached(states, id, () => {
      const layer = layerOf(id);
      const strokeStyle =
        layer.kind === "rect" ||
        layer.kind === "ellipse" ||
        layer.kind === "path"
          ? layer.stroke
          : undefined;
      return {
        id,
        kind: layer.kind,
        local: localOf(id),
        world: worldOf(id),
        bounds: boundsOf(id),
        localOpacity: value(id, "opacity"),
        opacity: opacityOf(id),
        visible: visibleOf(id),
        size: value(id, "size"),
        fill: value(id, "fill"),
        radius: value(id, "radius"),
        stroke: {
          width: value(id, "strokeWidth"),
          color: value(id, "strokeColor"),
          trim: value(id, "strokeTrim"),
          cap: strokeStyle?.cap ?? "butt",
          join: strokeStyle?.join ?? "miter",
          dash: strokeStyle?.dash ?? [],
        },
        content: layer.kind === "text" ? value(id, "content") : undefined,
      };
    });

  const param = (like: { readonly id: string } | string): string | number => {
    const id = idOf(like);
    return timeline.param(id);
  };

  const clock = (like: { readonly id: string } | string): number => {
    return timeline.timing(idOf(like)).at(t);
  };

  const overlaps = (a: string, b: string): boolean => {
    if (!visibleOf(a) || !visibleOf(b)) return false;
    const boxA = boundsOf(a);
    const boxB = boundsOf(b);
    return boxA !== undefined && boxB !== undefined && intersects(boxA, boxB);
  };

  const hit = (point: Vec): string | undefined =>
    leavesOf(ir)
      .toReversed()
      .find((id) => {
        if (!visibleOf(id)) return false;
        const box = localBox(id);
        if (
          box === undefined ||
          !covers(box, apply(invert(worldOf(id)), point))
        )
          return false;
        return clipsOf(ir, id).every((ancestor) => insideClip(ancestor, point));
      });

  const frame: FrameBase = {
    scene: ir,
    time: t,
    trace,
    layer: (id) => state(idOf(id)),
    bounds: (id) => boundsOf(idOf(id)),
    opacity: (id) => opacityOf(idOf(id)),
    visible: (id) => visibleOf(idOf(id)),
    value: (id, property) => value(idOf(id), property),
    clock,
    param: param as FrameBase["param"],
    overlaps: (a, b) => overlaps(idOf(a), idOf(b)),
    hit,
  };
  shifters.set(frame, (dt) => timeline.frame(t + dt));
  return frame;
}
