import { own } from "./evaluate.ts";
import type { Layer, SceneIR } from "./ir.ts";

const painted = new Set(["rect", "ellipse", "path"]);
const parentTables = new WeakMap<SceneIR, ReadonlyMap<string, string>>();
const leafTables = new WeakMap<SceneIR, ReadonlyArray<string>>();

export const isContainer = (
  layer: Layer | undefined,
): layer is Extract<Layer, { readonly kind: "group" }> =>
  layer !== undefined && layer.kind === "group";

export function parentsOf(ir: SceneIR): ReadonlyMap<string, string> {
  const found = parentTables.get(ir);
  if (found !== undefined) return found;
  const table = new Map<string, string>();
  for (const [id, layer] of Object.entries(ir.layers))
    if (isContainer(layer))
      for (const child of layer.children) table.set(child, id);
  parentTables.set(ir, table);
  return table;
}

export function leavesOf(ir: SceneIR): ReadonlyArray<string> {
  const found = leafTables.get(ir);
  if (found !== undefined) return found;
  const walk = (id: string): ReadonlyArray<string> => {
    const layer = own(ir.layers, id);
    return isContainer(layer) ? layer.children.flatMap(walk) : [id];
  };
  const made = walk(ir.root);
  leafTables.set(ir, made);
  return made;
}

export function lineage(ir: SceneIR, id: string): ReadonlyArray<string> {
  const parents = parentsOf(ir);
  const out: string[] = [];
  for (let at: string | undefined = id; at !== undefined; at = parents.get(at))
    out.push(at);
  return out;
}

export function clipsOf(ir: SceneIR, id: string): ReadonlyArray<string> {
  return lineage(ir, id)
    .slice(1)
    .filter((ancestor) => {
      const layer = own(ir.layers, ancestor);
      return layer?.kind === "group" && layer.clip !== undefined;
    });
}

export function layersOf(
  ir: SceneIR,
  text: string,
  background: string | undefined,
): ReadonlyArray<string> {
  if (background !== undefined) return [background];
  const leaves = leavesOf(ir);
  return leaves
    .slice(0, leaves.indexOf(text))
    .filter((id) => painted.has(own(ir.layers, id)?.kind ?? ""));
}
