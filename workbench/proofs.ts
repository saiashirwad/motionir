import { Schema } from "effect";
import type { Scene, Trace } from "motionir";
import { at } from "motionir/query";
import {
  type Interval,
  type Outcome,
  type Report,
  type Severity,
} from "motionir/prove";

export const Tab = Schema.Literals(["proofs", "clocks", "properties"]);
export type Tab = typeof Tab.Type;

export const ProofFilter = Schema.Literals(["all", "failed", "passed"]);
export type ProofFilter = typeof ProofFilter.Type;

export type ProofItem = Outcome;

export const seconds = (t: number) => `${t.toFixed(2)}s`;

export const span = ({ from, to }: Interval) =>
  Math.abs(to - from) < 1e-6
    ? `at ${seconds(from)}`
    : `${from.toFixed(2)}–${to.toFixed(2)}s`;

export const primitives = (
  value: unknown,
): ReadonlyArray<readonly [string, number | string]> =>
  typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(
        ([key, entry]): ReadonlyArray<readonly [string, number | string]> =>
          typeof entry === "number" || typeof entry === "string"
            ? [[key, entry]]
            : [],
      )
    : [];

export const severityRank = (item: ProofItem) =>
  item.status === "pass" ? 2 : item.severity === "warning" ? 1 : 0;

export const proofsOf = (report: Report): ReadonlyArray<ProofItem> =>
  report.outcomes.toSorted((a, b) => severityRank(a) - severityRank(b));

export const failed = (item: ProofItem) => item.status !== "pass";

export const visibleProofs = (
  proofs: ReadonlyArray<ProofItem>,
  filter: ProofFilter,
): ReadonlyArray<number> =>
  proofs.flatMap((item, index) =>
    filter === "all" || (filter === "failed") === failed(item) ? [index] : [],
  );

export const stepIndex = (
  visible: ReadonlyArray<number>,
  selected: number | null,
  by: -1 | 1,
): number =>
  visible.length === 0
    ? -1
    : selected === null
      ? by > 0
        ? visible[0]!
        : visible.at(-1)!
      : visible[
          (visible.indexOf(selected) + by + visible.length) % visible.length
        ]!;

export const failingNow = (
  scene: Scene,
  item: ProofItem,
  trace: Trace,
): boolean => {
  if (item.status !== "fail" || item.counterexample === undefined) return false;
  try {
    return !at(scene, trace).holds(item.check.holds);
  } catch {
    return false;
  }
};

export const liveProofs = (
  scene: Scene,
  proofs: ReadonlyArray<ProofItem>,
  trace: Trace,
): ReadonlyArray<number> =>
  proofs.flatMap((item, index) =>
    failingNow(scene, item, trace) ? [index] : [],
  );

export const subtree = (scene: Scene, id: string): ReadonlyArray<string> => {
  const ids: string[] = [];
  const visit = (current: string) => {
    if (ids.includes(current)) return;
    ids.push(current);
    const found = scene.ir.layers[current];
    if (found?.kind === "group" || found?.kind === "clip")
      found.children.forEach(visit);
  };
  visit(id);
  return ids;
};

export const toneOf = (item: ProofItem) =>
  item.status === "pass" ? "pass" : item.severity;

export const tonesOf = (
  proofs: ReadonlyArray<ProofItem>,
): ReadonlyMap<string, Severity | "pass"> => {
  const tones = new Map<string, Severity | "pass">();
  for (const item of proofs) {
    const tone = toneOf(item);
    for (const layer of item.layers) {
      const prev = tones.get(layer);
      if (prev === "error") continue;
      if (prev === "warning" && tone === "pass") continue;
      tones.set(layer, tone);
    }
  }
  return tones;
};

export interface Selection {
  readonly selected: number | null;
  readonly hovered: number | null;
  readonly pointed: string | null;
  readonly live: ReadonlyArray<number>;
}

export interface Mark {
  readonly node: string;
  readonly kind: "selected" | "hovered" | "live";
  readonly box: readonly [x: number, y: number, w: number, h: number];
  readonly tone: Severity | "pass";
}

export const marksOf = (
  scene: Scene,
  proofs: ReadonlyArray<ProofItem>,
  selection: Selection,
  trace: Trace,
  unit: number,
): ReadonlyArray<Mark> => {
  const tones = tonesOf(proofs);
  const marks = new Map<string, Mark["kind"]>();
  const selected =
    selection.selected === null ? undefined : proofs[selection.selected];
  const hovered =
    selection.hovered === null ? undefined : proofs[selection.hovered];
  if (selected === undefined)
    for (const index of selection.live)
      for (const layer of proofs[index]?.layers ?? []) marks.set(layer, "live");
  for (const layer of hovered?.layers ?? []) marks.set(layer, "hovered");
  for (const layer of selected?.layers ?? []) marks.set(layer, "selected");
  if (selection.pointed !== null) marks.set(selection.pointed, "hovered");
  const selectedTone = selected === undefined ? undefined : toneOf(selected);
  const frame = at(scene, trace);
  const out: Mark[] = [];
  for (const [node, kind] of marks) {
    if (!Object.hasOwn(scene.ir.layers, node)) continue;
    const box = frame.bounds(node);
    if (box === undefined || !frame.visible(node)) continue;
    out.push({
      node,
      kind,
      box: [
        box.min[0] * unit,
        box.min[1] * unit,
        (box.max[0] - box.min[0]) * unit,
        (box.max[1] - box.min[1]) * unit,
      ],
      tone:
        kind === "selected"
          ? (selectedTone ?? "error")
          : (tones.get(node) ?? "error"),
    });
  }
  return out;
};

export const colorsOf = (token: (name: string) => string) => ({
  text: token("--text"),
  muted: token("--muted"),
  faint: token("--selected"),
  grid: token("--border"),
  stripe: token("--stripe"),
  accent: token("--accent"),
  second: token("--second"),
  danger: token("--danger"),
  success: token("--success"),
  font: token("--mono"),
});

export type Colors = ReturnType<typeof colorsOf>;
