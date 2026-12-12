import { defaults } from "./evaluate.ts";
import type { Face } from "./font.ts";
import {
  own,
  type Binding,
  type Bindings,
  type Box,
  type Clock,
  type Layer,
  type Location,
  type Param,
  type Vec,
} from "./ir.ts";
import {
  centered,
  local,
  multiply,
  pathBounds,
  transform,
  union,
} from "./space.ts";
import {
  SceneError,
  type AlignOptions,
  type AttachOptions,
  type CrossAlign,
  type LayerRef,
  type Matrix,
  type Padding,
  type StackDirection,
} from "./types.ts";

export interface BuildState {
  readonly size: Vec;
  readonly duration: number;
  readonly layers: Record<string, Layer>;
  readonly children: Map<string, string[]>;
  readonly parents: Map<string, string>;
  readonly bindings: Record<string, Bindings>;
  readonly clocks: Record<string, Clock>;
  readonly params: Record<string, Param>;
  readonly sources: Record<string, Location>;
  readonly taken: Set<string>;
  readonly fonts: ReadonlyArray<Face>;
}

const zeroBox: Box = { min: [0, 0], max: [0, 0] };
const identityMatrix: Matrix = [1, 0, 0, 1, 0, 0];

export function normalizePadding(
  padding: Padding | undefined,
  fallback: Vec,
  path: string,
): Vec {
  let value: Vec;
  if (padding === undefined) value = fallback;
  else if (typeof padding === "number") value = [padding, padding];
  else value = padding;
  if (
    !Number.isFinite(value[0]) ||
    !Number.isFinite(value[1]) ||
    value[0] < 0 ||
    value[1] < 0
  ) {
    throw new SceneError([
      { path, message: "padding must be non-negative finite numbers" },
    ]);
  }
  return value;
}

export function mapVecBinding(
  binding: Binding<Vec>,
  map: (value: Vec) => Vec,
): Binding<Vec> {
  switch (binding.kind) {
    case "const":
      return { kind: "const", value: map(binding.value) };
    case "keyframes":
      return {
        kind: "keyframes",
        clock: binding.clock,
        keyframes: binding.keyframes.map((key) => ({
          ...key,
          value: map(key.value),
        })),
      };
    case "match": {
      const cases = Object.fromEntries(
        Object.entries(binding.cases).map(([key, each]) => [
          key,
          mapVecBinding(each, map),
        ]),
      );
      return binding.default === undefined
        ? { kind: "match", param: binding.param, cases }
        : {
            kind: "match",
            param: binding.param,
            cases,
            default: mapVecBinding(binding.default, map),
          };
    }
    case "vec":
    case "add": {
      const zero = map([0, 0]);
      if (zero[0] === 0 && zero[1] === 0) return binding;
      return {
        kind: "add",
        terms: [binding, { kind: "const", value: zero }],
      };
    }
  }
}

export function translateBinding(
  binding: Binding<Vec> | undefined,
  delta: Vec,
): Binding<Vec> {
  if (delta[0] === 0 && delta[1] === 0 && binding !== undefined) return binding;
  if (binding === undefined) return { kind: "const", value: delta };
  if (binding.kind === "vec" || binding.kind === "add") {
    const terms: ReadonlyArray<Binding<Vec>> =
      binding.kind === "add"
        ? [...binding.terms, { kind: "const", value: delta }]
        : [binding, { kind: "const", value: delta }];
    return { kind: "add", terms };
  }
  return mapVecBinding(binding, ([x, y]) => [x + delta[0], y + delta[1]]);
}

function restValue<T>(
  state: BuildState,
  binding: Binding<T> | undefined,
  fallback: T,
): T {
  if (binding === undefined) return fallback;
  const anyBinding = binding as Binding<unknown>;
  switch (anyBinding.kind) {
    case "const":
      return anyBinding.value as T;
    case "keyframes": {
      if (anyBinding.keyframes.length === 0) return fallback;
      const clock = own(state.clocks, anyBinding.clock);
      if (clock?.kind === "loop") return anyBinding.keyframes[0]!.value as T;
      return anyBinding.keyframes[anyBinding.keyframes.length - 1]!.value as T;
    }
    case "match": {
      const param = own(state.params, anyBinding.param);
      if (param?.kind !== "choice") return fallback;
      const branch = own(anyBinding.cases, param.initial) ?? anyBinding.default;
      return restValue(state, branch as Binding<T> | undefined, fallback);
    }
    case "vec": {
      const fb = Array.isArray(fallback) ? (fallback as Vec) : [0, 0];
      return [
        restValue(state, anyBinding.x, fb[0]!),
        restValue(state, anyBinding.y, fb[1]!),
      ] as T;
    }
    case "add": {
      if (anyBinding.terms.length === 0) return fallback;
      if (typeof fallback === "number") {
        let sum = 0;
        for (const term of anyBinding.terms)
          sum += restValue(state, term as Binding<number>, 0);
        return sum as T;
      }
      let x = 0;
      let y = 0;
      for (const term of anyBinding.terms) {
        const [tx, ty] = restValue(state, term as Binding<Vec>, [0, 0]);
        x += tx;
        y += ty;
      }
      return [x, y] as T;
    }
  }
}

function vecValuesOf(
  state: BuildState,
  binding: Binding<Vec> | undefined,
  fallback: Vec,
): ReadonlyArray<Vec> {
  if (binding === undefined) return [fallback];
  switch (binding.kind) {
    case "const":
      return [binding.value];
    case "keyframes":
      return binding.keyframes.length === 0
        ? [fallback]
        : binding.keyframes.map((key) => key.value);
    case "match": {
      const param = own(state.params, binding.param);
      if (param?.kind !== "choice") return [fallback];
      return param.values.flatMap((value) =>
        vecValuesOf(
          state,
          own(binding.cases, value) ?? binding.default,
          fallback,
        ),
      );
    }
    case "vec":
    case "add":
      return [restValue(state, binding, fallback)];
  }
}

function maxSizeOf(state: BuildState, binding: Binding<Vec> | undefined): Vec {
  const values = vecValuesOf(state, binding, defaults.size);
  let w = 0;
  let h = 0;
  for (const [vx, vy] of values) {
    if (vx > w) w = vx;
    if (vy > h) h = vy;
  }
  return [w, h];
}

function localMatrixOf(state: BuildState, id: string): Matrix {
  const bound = own(state.bindings, id);
  return local({
    offset: restValue(state, bound?.offset, defaults.offset),
    pivot: restValue(state, bound?.pivot, defaults.pivot),
    rotate: restValue(state, bound?.rotate, defaults.rotate),
    scale: restValue(state, bound?.scale, defaults.scale),
  });
}

function rawBoundsOf(state: BuildState, id: string): Box {
  const layer = own(state.layers, id);
  if (layer === undefined) return zeroBox;
  switch (layer.kind) {
    case "rect":
    case "ellipse":
    case "image":
      return centered(maxSizeOf(state, own(state.bindings, id)?.size));
    case "text":
      return union(Object.values(layer.metrics)) ?? zeroBox;
    case "path":
      return (
        pathBounds(
          restValue(
            state,
            own(state.bindings, id)?.segments,
            defaults.segments,
          ),
        ) ?? zeroBox
      );
    case "group": {
      const children = state.children.get(id) ?? [];
      return (
        union(
          children.map((child) =>
            transform(localMatrixOf(state, child), rawBoundsOf(state, child)),
          ),
        ) ?? zeroBox
      );
    }
  }
}

function intrinsicBoundsOf(state: BuildState, id: string): Box {
  const bound = own(state.bindings, id);
  const matrix = local({
    offset: defaults.offset,
    pivot: restValue(state, bound?.pivot, defaults.pivot),
    rotate: restValue(state, bound?.rotate, defaults.rotate),
    scale: restValue(state, bound?.scale, defaults.scale),
  });
  return transform(matrix, rawBoundsOf(state, id));
}

export function parentMatrixOf(state: BuildState, id: string): Matrix {
  const chain: string[] = [];
  for (
    let parent = state.parents.get(id);
    parent !== undefined;
    parent = state.parents.get(parent)
  ) {
    chain.push(parent);
  }
  let matrix = identityMatrix;
  for (let i = chain.length - 1; i >= 0; i--) {
    matrix = multiply(matrix, localMatrixOf(state, chain[i]!));
  }
  return matrix;
}

export function worldMatrixOf(state: BuildState, id: string): Matrix {
  return multiply(parentMatrixOf(state, id), localMatrixOf(state, id));
}

export function worldBoundsOf(state: BuildState, id: string): Box {
  return transform(worldMatrixOf(state, id), rawBoundsOf(state, id));
}

function shiftLayerLocal(state: BuildState, id: string, delta: Vec): void {
  if (delta[0] === 0 && delta[1] === 0) return;
  const existing = own(state.bindings, id) ?? {};
  state.bindings[id] = {
    ...existing,
    offset: translateBinding(existing.offset, delta),
  };
}

function shiftLayerWorld(state: BuildState, id: string, worldDelta: Vec): void {
  if (worldDelta[0] === 0 && worldDelta[1] === 0) return;
  const parent = parentMatrixOf(state, id);
  const det = parent[0] * parent[3] - parent[1] * parent[2];
  const localDelta: Vec =
    Math.abs(det) < 1e-12
      ? worldDelta
      : [
          (parent[3] * worldDelta[0] - parent[2] * worldDelta[1]) / det,
          (-parent[1] * worldDelta[0] + parent[0] * worldDelta[1]) / det,
        ];
  shiftLayerLocal(state, id, localDelta);
}

const alignSpan = (
  lo: number,
  hi: number,
  extent: number,
  align: CrossAlign,
): number => {
  switch (align) {
    case "start":
      return lo;
    case "center":
      return (lo + hi - extent) / 2;
    case "end":
      return hi - extent;
  }
};

export function layoutStack(
  state: BuildState,
  groupId: string,
  direction: StackDirection,
  gap: number,
  align: CrossAlign,
): void {
  if (!Number.isFinite(gap) || gap < 0) {
    throw new SceneError([
      {
        path: `layers.${groupId}`,
        message: "stack gap must be a non-negative finite number",
      },
    ]);
  }
  const children = state.children.get(groupId) ?? [];
  if (children.length === 0) return;
  const boxes = children.map((child) => intrinsicBoundsOf(state, child));
  const widths = boxes.map((b) => b.max[0] - b.min[0]);
  const heights = boxes.map((b) => b.max[1] - b.min[1]);
  const isRow = direction === "row";
  const mainSizes = isRow ? widths : heights;
  const crossSizes = isRow ? heights : widths;
  const totalMain =
    mainSizes.reduce((acc, s) => acc + s, 0) +
    gap * Math.max(0, children.length - 1);
  const maxCross = Math.max(0, ...crossSizes);
  let cursor = -totalMain / 2;
  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    const box = boxes[i]!;
    const main = mainSizes[i]!;
    const cross = crossSizes[i]!;
    const crossPos = alignSpan(-maxCross / 2, maxCross / 2, cross, align);
    const targetX = isRow ? cursor : crossPos;
    const targetY = isRow ? crossPos : cursor;
    shiftLayerLocal(state, child, [targetX - box.min[0], targetY - box.min[1]]);
    cursor += main + gap;
  }
}

export function layoutGrid(
  state: BuildState,
  groupId: string,
  columns: number,
  gapInput: number | Vec,
  align: CrossAlign,
): void {
  if (!Number.isInteger(columns) || columns <= 0) {
    throw new SceneError([
      {
        path: `layers.${groupId}`,
        message: "grid columns must be a positive integer",
      },
    ]);
  }
  const [gapX, gapY]: Vec =
    typeof gapInput === "number" ? [gapInput, gapInput] : gapInput;
  if (
    !Number.isFinite(gapX) ||
    !Number.isFinite(gapY) ||
    gapX < 0 ||
    gapY < 0
  ) {
    throw new SceneError([
      {
        path: `layers.${groupId}`,
        message: "grid gap must be non-negative finite numbers",
      },
    ]);
  }
  const children = state.children.get(groupId) ?? [];
  if (children.length === 0) return;
  const boxes = children.map((child) => intrinsicBoundsOf(state, child));
  const rows = Math.ceil(children.length / columns);
  const colWidths = Array.from({ length: columns }, () => 0);
  const rowHeights = Array.from({ length: rows }, () => 0);
  for (let i = 0; i < children.length; i++) {
    const c = i % columns;
    const r = Math.floor(i / columns);
    const b = boxes[i]!;
    colWidths[c] = Math.max(colWidths[c]!, b.max[0] - b.min[0]);
    rowHeights[r] = Math.max(rowHeights[r]!, b.max[1] - b.min[1]);
  }
  const totalW =
    colWidths.reduce((acc, w) => acc + w, 0) + gapX * Math.max(0, columns - 1);
  const totalH =
    rowHeights.reduce((acc, h) => acc + h, 0) + gapY * Math.max(0, rows - 1);
  const colOffsets: number[] = [];
  let cx = -totalW / 2;
  for (let c = 0; c < columns; c++) {
    colOffsets.push(cx);
    cx += colWidths[c]! + gapX;
  }
  const rowOffsets: number[] = [];
  let cy = -totalH / 2;
  for (let r = 0; r < rows; r++) {
    rowOffsets.push(cy);
    cy += rowHeights[r]! + gapY;
  }
  for (let i = 0; i < children.length; i++) {
    const c = i % columns;
    const r = Math.floor(i / columns);
    const b = boxes[i]!;
    const bw = b.max[0] - b.min[0];
    const bh = b.max[1] - b.min[1];
    const tx = alignSpan(
      colOffsets[c]!,
      colOffsets[c]! + colWidths[c]!,
      bw,
      align,
    );
    const ty = alignSpan(
      rowOffsets[r]!,
      rowOffsets[r]! + rowHeights[r]!,
      bh,
      align,
    );
    shiftLayerLocal(state, children[i]!, [tx - b.min[0], ty - b.min[1]]);
  }
}

function assertLayer(state: BuildState, ref: LayerRef, path: string): void {
  if (own(state.layers, ref.id) === undefined) {
    throw new SceneError([{ path, message: `unknown layer ${ref.id}` }]);
  }
}

export function alignLayers(
  state: BuildState,
  targets: ReadonlyArray<LayerRef>,
  options: AlignOptions,
): void {
  if (targets.length === 0) return;
  for (const target of targets)
    assertLayer(state, target, `align.${target.id}`);
  let refBox: Box;
  if (options.to === undefined) {
    refBox =
      targets.length === 1
        ? { min: [0, 0], max: state.size }
        : worldBoundsOf(state, targets[0]!.id);
  } else if (Array.isArray(options.to)) {
    const [px, py] = options.to;
    if (!Number.isFinite(px) || !Number.isFinite(py)) {
      throw new SceneError([
        {
          path: "align.to",
          message: "align target must be two finite numbers",
        },
      ]);
    }
    refBox = { min: [px, py], max: [px, py] };
  } else {
    const toRef = options.to as LayerRef;
    assertLayer(state, toRef, `align.to.${toRef.id}`);
    refBox = worldBoundsOf(state, toRef.id);
  }
  for (const target of targets) {
    const box = worldBoundsOf(state, target.id);
    const bw = box.max[0] - box.min[0];
    const bh = box.max[1] - box.min[1];
    let dx = 0;
    let dy = 0;
    if (options.x === "left") dx = refBox.min[0] - box.min[0];
    else if (options.x === "center")
      dx = (refBox.min[0] + refBox.max[0] - bw) / 2 - box.min[0];
    else if (options.x === "right") dx = refBox.max[0] - box.max[0];
    if (options.y === "top") dy = refBox.min[1] - box.min[1];
    else if (options.y === "center")
      dy = (refBox.min[1] + refBox.max[1] - bh) / 2 - box.min[1];
    else if (options.y === "bottom") dy = refBox.max[1] - box.max[1];
    shiftLayerWorld(state, target.id, [dx, dy]);
  }
}

export function attachLayer(
  state: BuildState,
  target: LayerRef,
  anchor: LayerRef,
  options: AttachOptions,
): void {
  assertLayer(state, target, `attach.${target.id}`);
  assertLayer(state, anchor, `attach.${anchor.id}`);
  const gap = options.gap ?? 0;
  if (!Number.isFinite(gap)) {
    throw new SceneError([
      { path: `attach.${target.id}`, message: "attach gap must be finite" },
    ]);
  }
  const align = options.align ?? "center";
  const a = worldBoundsOf(state, anchor.id);
  const t = worldBoundsOf(state, target.id);
  const tw = t.max[0] - t.min[0];
  const th = t.max[1] - t.min[1];
  let tx = t.min[0];
  let ty = t.min[1];
  switch (options.side) {
    case "right":
      tx = a.max[0] + gap;
      ty = alignSpan(a.min[1], a.max[1], th, align);
      break;
    case "left":
      tx = a.min[0] - gap - tw;
      ty = alignSpan(a.min[1], a.max[1], th, align);
      break;
    case "bottom":
      ty = a.max[1] + gap;
      tx = alignSpan(a.min[0], a.max[0], tw, align);
      break;
    case "top":
      ty = a.min[1] - gap - th;
      tx = alignSpan(a.min[0], a.max[0], tw, align);
      break;
  }
  shiftLayerWorld(state, target.id, [tx - t.min[0], ty - t.min[1]]);
}
