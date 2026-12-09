import {
  apart,
  fits,
  legible,
  onStage,
  readableSize,
  type Rule,
} from "./ast.ts";
import { own } from "./evaluate.ts";
import type { SceneIR } from "./ir.ts";
import { leavesOf, parentsOf } from "./tree.ts";
import { irOf, type Check, type SceneLike } from "./types.ts";

const isRotated = (ir: SceneIR, id: string): boolean => {
  const binding = own(ir.bindings, id)?.rotate;
  return (
    binding !== undefined && !(binding.kind === "const" && binding.value === 0)
  );
};

const combineRules = (rules: ReadonlyArray<Rule>): Rule =>
  rules.length === 1 ? rules[0]! : rules[0]!.and(...rules.slice(1));

function hasBleedDescendant(ir: SceneIR, id: string): boolean {
  const layer = own(ir.layers, id);
  if (layer === undefined) return false;
  if (layer.bleed) return true;
  if (layer.kind !== "group") return false;
  return layer.children.some((child) => hasBleedDescendant(ir, child));
}

function stageTargets(
  ir: SceneIR,
  ids: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const out: string[] = [];
  for (const id of ids) {
    const layer = own(ir.layers, id);
    if (layer === undefined || layer.bleed) continue;
    if (layer.kind === "group" && hasBleedDescendant(ir, id)) {
      out.push(...stageTargets(ir, layer.children));
    } else {
      out.push(id);
    }
  }
  return out;
}

function enclosingRect(
  ir: SceneIR,
  parents: ReadonlyMap<string, string>,
  textId: string,
): string | undefined {
  const parentId = parents.get(textId);
  if (parentId === undefined || parentId === ir.root) return undefined;
  const parent = own(ir.layers, parentId);
  if (parent?.kind !== "group") return undefined;
  const index = parent.children.indexOf(textId);
  for (let i = index - 1; i >= 0; i--) {
    const siblingId = parent.children[i]!;
    if (own(ir.layers, siblingId)?.kind === "rect") return siblingId;
  }
  return undefined;
}

export function defaultChecks(scene: SceneLike): ReadonlyArray<Check> {
  const ir = irOf(scene);
  const checks: Check[] = [];
  const texts = leavesOf(ir).filter(
    (id) => own(ir.layers, id)?.kind === "text",
  );

  const overlapTexts = texts.filter((id) => {
    const layer = own(ir.layers, id);
    return layer?.kind === "text" && !layer.allowOverlap;
  });
  if (overlapTexts.length >= 2) {
    checks.push({
      label: "Text layers do not overlap",
      severity: "error",
      holds: apart(...overlapTexts),
    });
  }

  const legibleTexts = texts.filter((id) => {
    const layer = own(ir.layers, id);
    return layer?.kind === "text" && !layer.decorative;
  });
  if (legibleTexts.length > 0) {
    checks.push({
      label: "Text is legible",
      severity: "error",
      holds: legible({ layers: legibleTexts }),
    });
    checks.push({
      label: "Text is at least 12px",
      severity: "warning",
      holds: readableSize({ layers: legibleTexts }),
    });
  }

  const parents = parentsOf(ir);
  const fitRules: Rule[] = [];
  for (const textId of texts) {
    const boxId = enclosingRect(ir, parents, textId);
    if (boxId !== undefined && !isRotated(ir, textId) && !isRotated(ir, boxId))
      fitRules.push(fits(textId, boxId));
  }
  if (fitRules.length > 0) {
    checks.push({
      label: "Text fits inside its container",
      severity: "error",
      holds: combineRules(fitRules),
    });
  }

  const root = own(ir.layers, ir.root);
  const targets = root?.kind === "group" ? stageTargets(ir, root.children) : [];
  if (targets.length > 0) {
    checks.push({
      label: "Layers stay on stage",
      severity: "error",
      holds: combineRules(targets.map((id) => onStage(id))),
    });
  }

  return checks;
}
