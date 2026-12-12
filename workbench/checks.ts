import { Predicate, Schema } from "effect";
import type { Scene, Trace } from "motionir";
import { at } from "motionir/query";
import type { Interval, Outcome, Severity } from "motionir/check";

export const Tab = Schema.Literals(["checks", "clocks", "properties"]);
export type Tab = typeof Tab.Type;

export const CheckFilter = Schema.Literals(["all", "failed", "passed"]);
export type CheckFilter = typeof CheckFilter.Type;

export type CheckItem = Outcome;

export const seconds = (t: number) => `${t.toFixed(2)}s`;

export const span = ({ from, to }: Interval) =>
  Math.abs(to - from) < 1e-6
    ? `at ${seconds(from)}`
    : `${from.toFixed(2)}–${to.toFixed(2)}s`;

export const primitives = (value: unknown) =>
  Predicate.isObject(value)
    ? Object.entries(value).filter(
        Schema.is(
          Schema.Tuple([
            Schema.String,
            Schema.Union([Schema.Number, Schema.String]),
          ]),
        ),
      )
    : [];

export const severityRank = (item: CheckItem): number => {
  if (item.status === "pass") return 2;
  return item.severity === "warning" ? 1 : 0;
};

export const checksOf = (
  outcomes: ReadonlyArray<Outcome>,
): ReadonlyArray<CheckItem> =>
  outcomes.toSorted((a, b) => severityRank(a) - severityRank(b));

export const failed = (item: CheckItem) => item.status !== "pass";

export const visibleChecks = (
  checks: ReadonlyArray<CheckItem>,
  filter: CheckFilter,
): ReadonlyArray<number> =>
  checks.flatMap((item, index) =>
    filter === "all" || (filter === "failed") === failed(item) ? [index] : [],
  );

export const stepIndex = (
  visible: ReadonlyArray<number>,
  selected: number | null,
  by: -1 | 1,
): number => {
  if (visible.length === 0) return -1;
  if (selected === null) return by > 0 ? visible[0]! : visible.at(-1)!;
  return visible[
    (visible.indexOf(selected) + by + visible.length) % visible.length
  ]!;
};

export const failingNow = (
  scene: Scene,
  item: CheckItem,
  trace: Trace,
): boolean =>
  item.status === "fail" && !at(scene, trace).holds(item.check.holds);

export const liveChecks = (
  scene: Scene,
  checks: ReadonlyArray<CheckItem>,
  trace: Trace,
): ReadonlyArray<number> =>
  checks.flatMap((item, index) =>
    failingNow(scene, item, trace) ? [index] : [],
  );

export const subtree = (scene: Scene, id: string): ReadonlyArray<string> => {
  const ids: string[] = [];
  const visit = (current: string) => {
    if (ids.includes(current)) return;
    ids.push(current);
    const found = scene.ir.layers[current];
    if (found?.kind === "group") found.children.forEach(visit);
  };
  visit(id);
  return ids;
};

export const toneOf = (item: CheckItem) =>
  item.status === "pass" ? "pass" : item.severity;

export const tonesOf = (
  checks: ReadonlyArray<CheckItem>,
): ReadonlyMap<string, Severity | "pass"> => {
  const tones = new Map<string, Severity | "pass">();
  for (const item of checks) {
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
  checks: ReadonlyArray<CheckItem>,
  selection: Selection,
  trace: Trace,
  unit: number,
): ReadonlyArray<Mark> => {
  const tones = tonesOf(checks);
  const marks = new Map<string, Mark["kind"]>();
  const selected =
    selection.selected === null ? undefined : checks[selection.selected];
  const hovered =
    selection.hovered === null ? undefined : checks[selection.hovered];
  if (selected === undefined)
    for (const index of selection.live)
      for (const layer of checks[index]?.layers ?? []) marks.set(layer, "live");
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
