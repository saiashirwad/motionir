import { own } from "./evaluate.ts";
import type { SceneIR } from "./ir.ts";

const painted = new Set(["rect", "ellipse", "path"]);
const parentTables = new WeakMap<SceneIR, ReadonlyMap<string, string>>();
const leafTables = new WeakMap<SceneIR, ReadonlyArray<string>>();

export function parentsOf(ir: SceneIR): ReadonlyMap<string, string> {
  const found = parentTables.get(ir);
  if (found !== undefined) return found;
  const table = new Map<string, string>();
  for (const [id, node] of Object.entries(ir.nodes)) if (node.kind === "group") for (const child of node.children) table.set(child, id);
  parentTables.set(ir, table);
  return table;
}

export function leavesOf(ir: SceneIR): ReadonlyArray<string> {
  const found = leafTables.get(ir);
  if (found !== undefined) return found;
  const walk = (id: string): ReadonlyArray<string> => {
    const node = own(ir.nodes, id);
    return node?.kind === "group" ? node.children.flatMap(walk) : [id];
  };
  const made = walk(ir.root);
  leafTables.set(ir, made);
  return made;
}

export function lineage(ir: SceneIR, id: string): ReadonlyArray<string> {
  const parents = parentsOf(ir);
  const out: string[] = [];
  for (let at: string | undefined = id; at !== undefined; at = parents.get(at)) out.push(at);
  return out;
}

export function layersOf(ir: SceneIR, text: string, background: string | undefined): ReadonlyArray<string> {
  if (background !== undefined) return [background];
  const leaves = leavesOf(ir);
  return leaves.slice(0, leaves.indexOf(text)).filter((id) => painted.has(own(ir.nodes, id)?.kind ?? ""));
}
