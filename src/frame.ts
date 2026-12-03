import { clockTime, inputValue, valueOf, own, prepare, type Env, type Tracker } from "./evaluate.ts";
import type { Property, SceneIR, Trace, Values, Vec } from "./ir.ts";
import { apply, centered, covers, hull, intersects, invert, local, multiply, transform, union } from "./space.ts";
import type { Box, Frame, Matrix, NodeState } from "./types.ts";

export type { Tracker };

const idOf = (like: { readonly id: string } | string): string => (typeof like === "string" ? like : like.id);

const parentTables = new WeakMap<SceneIR, ReadonlyMap<string, string>>();

function parentsOf(ir: SceneIR): ReadonlyMap<string, string> {
  const found = parentTables.get(ir);
  if (found !== undefined) return found;
  const table = new Map<string, string>();
  for (const [id, node] of Object.entries(ir.nodes)) if (node.kind === "group") for (const child of node.children) table.set(child, id);
  parentTables.set(ir, table);
  return table;
}

export function frameOf(ir: SceneIR, trace: Trace, track?: Tracker): Frame {
  prepare(ir, trace.events);
  const env: Env = track === undefined ? { ir, trace } : { ir, trace, track };
  const t = trace.time;
  const parents = parentsOf(ir);
  const values = new Map<string, unknown>();
  const matrices = new Map<string, Matrix>();
  const locals = new Map<string, Matrix>();
  const alphas = new Map<string, number>();
  const shown = new Map<string, boolean>();
  const boxes = new Map<string, Box | undefined>();
  const states = new Map<string, NodeState>();

  const cached = <K, V>(store: Map<K, V>, key: K, make: () => V): V => {
    if (store.has(key)) return store.get(key) as V;
    const made = make();
    store.set(key, made);
    return made;
  };

  const nodeOf = (id: string) => {
    const node = own(ir.nodes, id);
    if (node === undefined) throw new Error(`unknown node ${id}`);
    track?.node(id);
    return node;
  };

  const value = <P extends Property>(id: string, property: P): Values[P] => {
    nodeOf(id);
    return cached(values, `${id}\u0000${property}`, () => valueOf(env, id, property, t)) as Values[P];
  };

  const localOf = (id: string): Matrix =>
    cached(locals, id, () => local({ offset: value(id, "offset"), rotate: value(id, "rotate"), scale: value(id, "scale") }));

  const worldOf = (id: string): Matrix =>
    cached(matrices, id, () => {
      const parent = parents.get(id);
      return parent === undefined ? localOf(id) : multiply(worldOf(parent), localOf(id));
    });

  const opacityOf = (id: string): number =>
    cached(alphas, id, () => {
      const parent = parents.get(id);
      return value(id, "opacity") * (parent === undefined ? 1 : opacityOf(parent));
    });

  const visibleOf = (id: string): boolean =>
    cached(shown, id, () => {
      const parent = parents.get(id);
      return value(id, "visible") && opacityOf(id) > 0 && (parent === undefined || visibleOf(parent));
    });

  const localBox = (id: string): Box | undefined => {
    const node = nodeOf(id);
    switch (node.kind) {
      case "group":
        return undefined;
      case "path":
        return hull(node.points);
      default:
        return centered(value(id, "size"));
    }
  };

  const boundsOf = (id: string): Box | undefined =>
    cached(boxes, id, () => {
      const node = nodeOf(id);
      if (node.kind === "group") {
        return union(
          node.children
            .filter(visibleOf)
            .map(boundsOf)
            .filter((box): box is Box => box !== undefined),
        );
      }
      const box = localBox(id);
      return box === undefined ? undefined : transform(worldOf(id), box);
    });

  const state = (id: string): NodeState =>
    cached(states, id, () => {
      const node = nodeOf(id);
      return {
        id,
        kind: node.kind,
        local: localOf(id),
        world: worldOf(id),
        bounds: boundsOf(id),
        localOpacity: value(id, "opacity"),
        opacity: opacityOf(id),
        visible: visibleOf(id),
        size: value(id, "size"),
        fill: value(id, "fill"),
        radius: value(id, "radius"),
        stroke: { width: value(id, "strokeWidth"), color: value(id, "strokeColor") },
        content: node.kind === "text" ? value(id, "content") : undefined,
      };
    });

  const leaves = (id: string): ReadonlyArray<string> => {
    const node = nodeOf(id);
    return node.kind === "group" ? node.children.flatMap(leaves) : [id];
  };

  const input = (like: { readonly id: string } | string): string | number => inputValue(env, idOf(like), t);

  const overlaps = (a: string, b: string): boolean => {
    if (!visibleOf(a) || !visibleOf(b)) return false;
    const boxA = boundsOf(a);
    const boxB = boundsOf(b);
    return boxA !== undefined && boxB !== undefined && intersects(boxA, boxB);
  };

  const hit = (point: Vec): string | undefined =>
    leaves(ir.root)
      .toReversed()
      .find((id) => {
        if (!visibleOf(id)) return false;
        const box = localBox(id);
        return box !== undefined && covers(box, apply(invert(worldOf(id)), point));
      });

  const frame: Frame = {
    scene: ir,
    time: t,
    trace,
    node: (id) => state(idOf(id)),
    bounds: (id) => boundsOf(idOf(id)),
    opacity: (id) => opacityOf(idOf(id)),
    visible: (id) => visibleOf(idOf(id)),
    value: (id, property) => value(idOf(id), property),
    clock: (id) => clockTime(env, idOf(id), t),
    input: input as Frame["input"],
    overlaps: (a, b) => overlaps(idOf(a), idOf(b)),
    hit,
    shift: (dt) => frameOf(ir, { ...trace, time: t + dt }, track),
  };
  return frame;
}
