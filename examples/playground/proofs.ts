import { Schema } from "effect";
import { inputValue } from "../../src/evaluate.ts";
import type { Diagnostic, Outcome, Severity } from "../../src/lint.ts";
import type { Id, Subject, Trace } from "../../src/model.ts";
import type { Interval } from "../../src/prove.ts";
import { boundsAt, opacityAt } from "../../src/space.ts";
import type { Checked } from "../../src/validate.ts";

export const Tab = Schema.Literals(["proofs", "clocks", "properties"]);
export type Tab = typeof Tab.Type;

export const ProofFilter = Schema.Literals(["all", "failed", "passed"]);
export type ProofFilter = typeof ProofFilter.Type;

type Counterexample = Extract<Diagnostic["evidence"], { kind: "counterexample" }>;

export type ProofItem =
  | {
      readonly kind: "counterexample";
      readonly label: string;
      readonly rule: string;
      readonly severity: Severity;
      readonly message: string;
      readonly data: unknown;
      readonly nodes: ReadonlyArray<Id>;
      readonly evidence: Counterexample;
    }
  | {
      readonly kind: "static";
      readonly label: string;
      readonly rule: string;
      readonly severity: Severity;
      readonly message: string;
      readonly options: unknown;
      readonly data: unknown;
      readonly nodes: ReadonlyArray<Id>;
      readonly related: ReadonlyArray<Subject>;
    }
  | {
      readonly kind: "pass";
      readonly label: string;
      readonly rule: string;
      readonly options: unknown;
      readonly nodes: ReadonlyArray<Id>;
    };

export const seconds = (t: number) => `${t.toFixed(2)}s`;

export const span = ({ from, to }: Interval) => (Math.abs(to - from) < 1e-6 ? `at ${seconds(from)}` : `${from.toFixed(2)}–${to.toFixed(2)}s`);

export const describe = (subject: Subject) =>
  subject.kind === "property" ? `${subject.node}.${subject.property}`
  : subject.kind === "node" ? subject.node
  : subject.kind === "choice" ? `${subject.input} = ${subject.value}`
  : subject.kind === "clock" ? subject.clock
  : subject.kind === "input" ? subject.input
  : "motion";

const nodesOf = (diagnostic: Diagnostic): ReadonlyArray<Id> =>
  [diagnostic.at, ...diagnostic.related].flatMap((subject) => (subject.kind === "node" || subject.kind === "property" ? [subject.node] : []));

const optionNodes = (scene: Checked, value: unknown): ReadonlyArray<Id> => {
  if (typeof value === "string") return Object.hasOwn(scene.nodes, value) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((entry) => optionNodes(scene, entry));
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap((entry) => optionNodes(scene, entry));
  return [];
};

export const primitives = (value: unknown): ReadonlyArray<readonly [string, number | string]> =>
  typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, entry]): ReadonlyArray<readonly [string, number | string]> => (typeof entry === "number" || typeof entry === "string" ? [[key, entry]] : []))
    : [];

export const proofsOf = (scene: Checked, outcome: Outcome): ReadonlyArray<ProofItem> => {
  if (outcome.diagnostics.length === 0) {
    return [{ kind: "pass", label: outcome.label, rule: outcome.rule, options: outcome.options, nodes: [...new Set(optionNodes(scene, outcome.options))] }];
  }
  const base = { label: outcome.label, rule: outcome.rule, severity: outcome.severity };
  const counterexamples = outcome.diagnostics.flatMap((diagnostic): ProofItem[] =>
    diagnostic.evidence.kind === "counterexample"
      ? [{ ...base, kind: "counterexample", message: diagnostic.message, data: diagnostic.data, nodes: [...new Set(nodesOf(diagnostic))], evidence: diagnostic.evidence }]
      : [],
  );
  const statics = outcome.diagnostics.filter((diagnostic) => diagnostic.evidence.kind === "static");
  const first = statics[0];
  if (first === undefined) return counterexamples;
  return [
    ...counterexamples,
    {
      ...base,
      kind: "static",
      message: statics.length > 1 ? `${first.message} (+${statics.length - 1} more)` : first.message,
      options: outcome.options,
      data: first.data,
      nodes: [...new Set(statics.flatMap(nodesOf))],
      related: first.related,
    },
  ];
};

export const severityRank = (item: ProofItem) => (item.kind === "pass" ? 2 : item.severity === "warning" ? 1 : 0);

export const allProofs = (outcomes: ReadonlyArray<Outcome>, scene: Checked): ReadonlyArray<ProofItem> =>
  outcomes.flatMap((outcome) => proofsOf(scene, outcome)).toSorted((a, b) => severityRank(a) - severityRank(b));

export const failed = (item: ProofItem) => item.kind !== "pass";

export const visibleProofs = (proofs: ReadonlyArray<ProofItem>, filter: ProofFilter): ReadonlyArray<number> =>
  proofs.flatMap((item, index) => (filter === "all" || (filter === "failed") === failed(item) ? [index] : []));

export const stepIndex = (visible: ReadonlyArray<number>, selected: number | null, by: -1 | 1): number =>
  visible.length === 0 ? -1
  : selected === null ? (by > 0 ? visible[0]! : visible.at(-1)!)
  : visible[(visible.indexOf(selected) + by + visible.length) % visible.length]!;

export const failingNow = (scene: Checked, item: ProofItem, trace: Trace, duration: number): boolean => {
  if (item.kind !== "counterexample") return false;
  const { evidence } = item;
  const conditions = evidence.trace.events.every((event) => {
    const current = inputValue(scene, event.input, trace);
    return typeof current === "number" ? Math.abs(current - Number(event.value)) < 1e-6 : current === event.value;
  });
  if (!conditions) return false;
  const t = Math.min(trace.time, duration);
  return evidence.during.some((interval) => t >= interval.from && t <= interval.to);
};

export const liveProofs = (scene: Checked, proofs: ReadonlyArray<ProofItem>, trace: Trace, duration: number): ReadonlyArray<number> =>
  proofs.flatMap((item, index) => (failingNow(scene, item, trace, duration) ? [index] : []));

export const subtree = (scene: Checked, id: Id): ReadonlyArray<Id> => {
  const ids: Id[] = [];
  const visit = (current: Id) => {
    if (ids.includes(current)) return;
    ids.push(current);
    const found = scene.nodes[current];
    if (found?.kind === "group") found.children.forEach(visit);
  };
  visit(id);
  return ids;
};

export const toneOf = (item: ProofItem) => (item.kind === "pass" ? "pass" : item.severity);

export const tonesOf = (proofs: ReadonlyArray<ProofItem>): ReadonlyMap<Id, Severity | "pass"> => {
  const tones = new Map<Id, Severity | "pass">();
  for (const item of proofs) {
    const tone = toneOf(item);
    for (const node of item.nodes) {
      const prev = tones.get(node);
      if (prev === "error") continue;
      if (prev === "warning" && tone === "pass") continue;
      tones.set(node, tone);
    }
  }
  return tones;
};

export interface Selection {
  readonly selected: number | null;
  readonly hovered: number | null;
  readonly pointed: Id | null;
  readonly live: ReadonlyArray<number>;
}

export interface Mark {
  readonly node: Id;
  readonly kind: "selected" | "hovered" | "live";
  readonly box: readonly [x: number, y: number, w: number, h: number];
  readonly tone: Severity | "pass";
}

export const marksOf = (scene: Checked, proofs: ReadonlyArray<ProofItem>, selection: Selection, trace: Trace, unit: number): ReadonlyArray<Mark> => {
  const tones = tonesOf(proofs);
  const marks = new Map<Id, Mark["kind"]>();
  const selected = selection.selected === null ? undefined : proofs[selection.selected];
  const hovered = selection.hovered === null ? undefined : proofs[selection.hovered];
  if (selected === undefined) for (const index of selection.live) for (const node of proofs[index]?.nodes ?? []) marks.set(node, "live");
  for (const node of hovered?.nodes ?? []) marks.set(node, "hovered");
  for (const node of selected?.nodes ?? []) marks.set(node, "selected");
  if (selection.pointed !== null) marks.set(selection.pointed, "hovered");
  const selectedTone = selected === undefined ? undefined : toneOf(selected);
  const out: Mark[] = [];
  for (const [node, kind] of marks) {
    const box = boundsAt(scene, node, trace);
    if (box === undefined || opacityAt(scene, node, trace) <= 0) continue;
    out.push({
      node,
      kind,
      box: [box.min[0] * unit, box.min[1] * unit, (box.max[0] - box.min[0]) * unit, (box.max[1] - box.min[1]) * unit],
      tone: kind === "selected" ? selectedTone ?? "error" : tones.get(node) ?? "error",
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
