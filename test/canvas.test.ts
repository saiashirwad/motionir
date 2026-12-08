import { describe, expect, test } from "bun:test";
import {
  linear,
  path,
  scene,
  solid,
  type Binding,
  type Layer,
  type Paint,
  type SceneIR,
  type Vec,
} from "motionir";
import { draw } from "motionir/canvas";

const lit = <T>(value: T): Binding<T> => ({ kind: "const", value });

type Call = readonly [string, ...ReadonlyArray<unknown>];

function recorder() {
  const calls: Call[] = [];
  const props: Record<string, unknown> = { globalAlpha: 1 };
  const makeGradient = (kind: string, args: unknown[]) => {
    const stops: Array<readonly [number, string]> = [];
    const gradient = {
      kind,
      args,
      stops,
      addColorStop: (at: number, color: string) => void stops.push([at, color]),
    };
    calls.push([kind, ...args]);
    return gradient;
  };
  const context = new Proxy(
    {},
    {
      get: (_, name: string) => {
        if (name in props) return props[name];
        if (
          name === "createLinearGradient" ||
          name === "createRadialGradient" ||
          name === "createConicGradient"
        ) {
          return (...args: unknown[]) => makeGradient(name, args);
        }
        return (...args: unknown[]) => void calls.push([name, ...args]);
      },
      set: (_, name: string, value) => {
        props[name] = value;
        calls.push(["set", name, value]);
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { context, calls };
}

const layers: Readonly<Record<string, Layer>> = {
  root: {
    kind: "group",
    children: ["box", "ghost", "label", "ring", "shape", "slot"],
  },
  box: { kind: "rect" },
  ghost: { kind: "rect" },
  label: {
    kind: "text",
    font: "serif",
    fontSize: 20,
    weight: 700,
    anchor: "middle",
    baseline: 7,
    metrics: {
      hello: { min: [-28, -12.5], max: [28, 12.5] },
      salut: { min: [-28, -12.5], max: [28, 12.5] },
    },
  },
  ring: { kind: "ellipse" },
  shape: {
    kind: "path",
    segments: [
      { kind: "move", to: [0, 0] },
      { kind: "line", to: [10, 0] },
      { kind: "line", to: [10, 10] },
      { kind: "close" },
    ],
  },
  slot: { kind: "hole" },
};

const ir: SceneIR = {
  size: [100, 100],
  duration: 1,
  root: "root",
  layers,
  bindings: {
    box: {
      offset: lit<Vec>([10, 20]),
      size: lit<Vec>([30, 40]),
      fill: lit<Paint>(solid([1, 0, 0, 1])),
      radius: lit(4),
      strokeWidth: lit(2),
      strokeColor: lit([0, 0, 1, 1] as const),
      opacity: lit(0.5),
    },
    ghost: { size: lit<Vec>([5, 5]), visible: lit(false) },
    label: {
      content: {
        kind: "match",
        param: "lang",
        cases: { en: lit("hello"), fr: lit("salut") },
      },
      fill: lit<Paint>(solid([0, 0, 0, 1])),
    },
    ring: {
      size: lit<Vec>([8, 6]),
      opacity: {
        kind: "keyframes",
        clock: "time",
        keyframes: [
          { at: 0, value: 0, ease: { kind: "linear" } },
          { at: 1, value: 1, ease: { kind: "linear" } },
        ],
      },
    },
    shape: { fill: lit<Paint>(solid([0, 1, 0, 1])) },
    slot: { size: lit<Vec>([10, 10]) },
  },
  clocks: {},
  params: {
    lang: {
      kind: "choice",
      values: ["en", "fr"],
      initial: "en",
      transition: 0,
      ease: { kind: "linear" },
    },
  },
};

const fixture = ir;
const names = (calls: ReadonlyArray<Call>) => calls.map((call) => call[0]);
const textOf = (calls: ReadonlyArray<Call>) =>
  calls.filter((call) => call[0] === "fillText").map((call) => call[1]);

describe("draw", () => {
  test("draws rects with transform, alpha, radius, fill and stroke", () => {
    const { context, calls } = recorder();
    draw(context, fixture, 0);
    const moved = calls.find(
      (call) => call[0] === "transform" && call[5] === 10,
    );
    expect(moved!.map((x) => (typeof x === "number" ? x + 0 : x))).toEqual([
      "transform",
      1,
      0,
      0,
      1,
      10,
      20,
    ]);
    expect(calls).toContainEqual(["set", "globalAlpha", 0.5]);
    expect(calls).toContainEqual(["roundRect", -15, -20, 30, 40, 4]);
    expect(calls).toContainEqual(["set", "fillStyle", "rgba(255, 0, 0, 1)"]);
    expect(calls).toContainEqual(["set", "strokeStyle", "rgba(0, 0, 255, 1)"]);
    expect(calls).toContainEqual(["set", "lineWidth", 2]);
    expect(names(calls)).toContain("stroke");
  });

  test("invisible layers and holes draw nothing", () => {
    const { context, calls } = recorder();
    draw(context, fixture, 0);
    expect(calls.filter((call) => call[0] === "roundRect")).toHaveLength(1);
    expect(names(calls)).not.toContain("strokeRect");
    expect(names(calls).filter((name) => name === "save")).toHaveLength(
      names(calls).filter((name) => name === "restore").length,
    );
  });

  test("zero opacity skips a layer, positive opacity draws it", () => {
    const hidden = recorder();
    draw(hidden.context, fixture, 0);
    expect(names(hidden.calls)).not.toContain("ellipse");
    const shown = recorder();
    draw(shown.context, fixture, 0.5);
    expect(names(shown.calls)).toContain("ellipse");
    expect(shown.calls).toContainEqual(["set", "globalAlpha", 0.5]);
  });

  test("text content follows the choice", () => {
    const en = recorder();
    draw(en.context, fixture, 0);
    expect(textOf(en.calls)).toEqual(["hello"]);
    expect(en.calls).toContainEqual(["set", "font", "700 20px serif"]);
    const fr = recorder();
    draw(fr.context, fixture, { params: { lang: "fr" } });
    expect(textOf(fr.calls)).toEqual(["salut"]);
    const switched = recorder();
    draw(switched.context, fixture, {
      time: 0.5,
      events: [{ kind: "choose", at: 0.25, param: "lang", value: "fr" }],
    });
    expect(textOf(switched.calls)).toEqual(["salut"]);
  });

  test("text is drawn from its anchor on its baseline, without kerning or ligatures", () => {
    const { context, calls } = recorder();
    draw(context, fixture, 0);
    expect(calls).toContainEqual(["set", "fontKerning", "none"]);
    expect(calls).toContainEqual(["set", "textRendering", "optimizeSpeed"]);
    expect(calls).toContainEqual(["set", "textAlign", "center"]);
    expect(calls).toContainEqual(["set", "textBaseline", "alphabetic"]);
    expect(calls).toContainEqual(["fillText", "hello", 0, 7]);
  });

  test("closed paths fill their segments", () => {
    const { context, calls } = recorder();
    draw(context, fixture, 0);
    expect(calls).toContainEqual(["moveTo", 0, 0]);
    expect(calls).toContainEqual(["lineTo", 10, 0]);
    expect(names(calls)).toContain("closePath");
  });

  test("a hidden group hides its subtree", () => {
    const grouped: SceneIR = {
      ...ir,
      layers: {
        ...layers,
        root: { kind: "group", children: ["g"] },
        g: { kind: "group", children: ["box"] },
      },
      bindings: { ...ir.bindings, g: { visible: lit(false) } },
    };
    const { context, calls } = recorder();
    draw(context, grouped, 0);
    expect(names(calls)).not.toContain("roundRect");
  });

  test("draws clip layers, cubic bezier paths and gradient fills", () => {
    const rich = scene({ size: [100, 100] }, (s) => {
      s.clip(
        "window",
        { shape: "rect", size: [60, 40], radius: 6, offset: [50, 50] },
        (g) => {
          g.rect("bg", {
            size: [60, 40],
            fill: linear(
              [0, 0],
              [1, 0],
              [
                [0, "#ff0000"],
                [1, "#0000ff"],
              ],
            ),
          });
          g.path("curve", {
            segments: path().move([0, 0]).cubic([5, 10], [15, 10], [20, 0]),
            stroke: { color: "#ffffff", width: 2 },
          });
        },
      );
    });
    const { context, calls } = recorder();
    draw(context, rich, 0);
    expect(names(calls)).toContain("clip");
    expect(names(calls)).toContain("bezierCurveTo");
    expect(calls).toContainEqual(["createLinearGradient", -30, -20, 30, -20]);
  });
});
