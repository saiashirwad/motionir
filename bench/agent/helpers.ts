import type { Box, LayerKind, Scene, SceneIR, Trace } from "motionir";
import type { Predicate } from "motionir/expr";
import { traceIssues } from "motionir/ir";
import { check } from "motionir/prove";
import { at } from "motionir/query";
import type { PlannedProveCheck, ShapeCheck } from "./types.ts";

export const findLayer = (ir: SceneIR, name: string): string | undefined => {
  if (Object.hasOwn(ir.layers, name)) return name;
  const suffix = `/${name}`;
  const matches = Object.keys(ir.layers).filter((id) => id.endsWith(suffix));
  return matches.length === 1 ? matches[0] : undefined;
};

export const safeFrame = (scene: Scene, trace: Trace) =>
  traceIssues(scene.ir, trace).length === 0 ? at(scene, trace) : undefined;

export const boxWidth = (box: Box | undefined): number | undefined =>
  box === undefined ? undefined : box.max[0] - box.min[0];

export const boxHeight = (box: Box | undefined): number | undefined =>
  box === undefined ? undefined : box.max[1] - box.min[1];

export const boxCenterX = (box: Box | undefined): number | undefined =>
  box === undefined ? undefined : (box.min[0] + box.max[0]) / 2;

export const boxCenterY = (box: Box | undefined): number | undefined =>
  box === undefined ? undefined : (box.min[1] + box.max[1]) / 2;

export const sizeCheck = (ir: SceneIR, w: number, h: number): ShapeCheck => {
  const pass = ir.size[0] === w && ir.size[1] === h;
  return {
    label: `Canvas size is ${w}x${h}`,
    pass,
    ...(pass ? {} : { message: `got ${ir.size[0]}x${ir.size[1]}` }),
  };
};

export const durationCheck = (ir: SceneIR, min: number): ShapeCheck => {
  const pass = ir.duration >= min;
  return {
    label: `Duration is at least ${min}s`,
    pass,
    ...(pass ? {} : { message: `got ${ir.duration}s` }),
  };
};

export const choiceCheck = (
  ir: SceneIR,
  id: string,
  values: ReadonlyArray<string>,
  minTransition = 0,
): ShapeCheck => {
  const param = ir.params[id];
  if (param?.kind !== "choice") {
    return {
      label: `Choice param "${id}" exists`,
      pass: false,
      message: `missing choice param "${id}"`,
    };
  }
  const missing = values.filter((v) => !param.values.includes(v));
  if (missing.length > 0) {
    return {
      label: `Choice param "${id}" has values [${values.join(", ")}]`,
      pass: false,
      message: `missing values: ${missing.join(", ")}`,
    };
  }
  if (param.transition < minTransition) {
    return {
      label: `Choice param "${id}" transitions smoothly`,
      pass: false,
      message: `transition is ${param.transition}s, expected >= ${minTransition}s`,
    };
  }
  return {
    label:
      minTransition > 0
        ? `Choice param "${id}" has values [${values.join(", ")}] with transition`
        : `Choice param "${id}" has values [${values.join(", ")}]`,
    pass: true,
  };
};

export const overshootEaseCheck = (ir: SceneIR, id: string): ShapeCheck => {
  const param = ir.params[id];
  if (param?.kind !== "choice") {
    return {
      label: `Choice "${id}" uses an overshooting cubic spring ease`,
      pass: false,
      message: `missing choice param "${id}"`,
    };
  }
  const pass =
    param.ease.kind === "cubic" &&
    (param.ease.y1 > 1 ||
      param.ease.y2 > 1 ||
      param.ease.y1 < 0 ||
      param.ease.y2 < 0);
  return {
    label: `Choice "${id}" uses an overshooting cubic spring ease`,
    pass,
    ...(pass ? {} : { message: `ease is ${JSON.stringify(param.ease)}` }),
  };
};

export const rangeCheck = (
  ir: SceneIR,
  id: string,
  min: number,
  max: number,
): ShapeCheck => {
  const param = ir.params[id];
  const pass = param?.kind === "range" && param.min <= min && param.max >= max;
  return {
    label: `Range param "${id}" spans [${min}, ${max}]`,
    pass,
    ...(pass
      ? {}
      : {
          message:
            param?.kind === "range"
              ? `got [${param.min}, ${param.max}]`
              : `missing range param "${id}"`,
        }),
  };
};

export const loopCheck = (ir: SceneIR, minDistinctPeriods = 1): ShapeCheck => {
  const periods = new Set(
    Object.values(ir.clocks)
      .filter((c) => c.kind === "loop")
      .map((c) => c.period),
  );
  const pass = periods.size >= minDistinctPeriods;
  return {
    label:
      minDistinctPeriods === 1
        ? "Scene defines a loop clock"
        : `Scene defines at least ${minDistinctPeriods} loop clocks with distinct periods`,
    pass,
    ...(pass
      ? {}
      : { message: `found ${periods.size} distinct loop period(s)` }),
  };
};

export const sinceCheck = (
  ir: SceneIR,
  param: string,
  edge: "enter" | "exit",
  value: string,
): ShapeCheck => {
  const pass = Object.values(ir.clocks).some(
    (c) =>
      c.kind === "since" &&
      c.param === param &&
      c.edge === edge &&
      c.value === value,
  );
  return {
    label: `Since trigger on ${edge} ${param}=${value}`,
    pass,
    ...(pass
      ? {}
      : { message: `missing since clock on ${edge} ${param}=${value}` }),
  };
};

export const layerCheck = (
  ir: SceneIR,
  name: string,
  kind?: LayerKind,
): { readonly id: string | undefined; readonly check: ShapeCheck } => {
  const id = findLayer(ir, name);
  if (id === undefined) {
    return {
      id: undefined,
      check: {
        label: `Layer "${name}" exists`,
        pass: false,
        message: `no layer matching "${name}"`,
      },
    };
  }
  const actual = ir.layers[id]!.kind;
  const pass = kind === undefined || actual === kind;
  return {
    id,
    check: {
      label:
        kind === undefined
          ? `Layer "${name}" exists`
          : `Layer "${name}" is a ${kind}`,
      pass,
      ...(pass ? {} : { message: `"${id}" has kind "${actual}"` }),
    },
  };
};

export const proveIf = (
  label: string,
  required: ReadonlyArray<readonly [string, string | undefined]>,
  build: () => Predicate,
): PlannedProveCheck => {
  const missing = required
    .filter(([, id]) => id === undefined)
    .map(([name]) => name);
  if (missing.length > 0) {
    return {
      kind: "missing",
      label,
      message: `missing required layer(s): ${missing.join(", ")}`,
    };
  }
  return { kind: "check", check: check(label, build()) };
};

export const proveIfParam = (
  ir: SceneIR,
  label: string,
  params: ReadonlyArray<string>,
  required: ReadonlyArray<readonly [string, string | undefined]>,
  build: () => Predicate,
): PlannedProveCheck => {
  const missingParams = params.filter((p) => !Object.hasOwn(ir.params, p));
  if (missingParams.length > 0) {
    return {
      kind: "missing",
      label,
      message: `missing required param(s): ${missingParams.join(", ")}`,
    };
  }
  return proveIf(label, required, build);
};

export const distinctValues = (
  values: ReadonlyArray<number | undefined>,
  minSpread: number,
): boolean => {
  const finite = values.filter(
    (v): v is number => v !== undefined && Number.isFinite(v),
  );
  if (finite.length < 2) return false;
  return Math.max(...finite) - Math.min(...finite) >= minSpread;
};
