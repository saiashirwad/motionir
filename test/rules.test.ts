import { describe, expect, test } from "bun:test";
import {
  easing,
  hex,
  keyframes,
  scene,
  time,
  type Binding,
  type Scene,
} from "motionir";
import {
  apart,
  fits,
  inside,
  legible,
  onStage,
  readableSize,
  settled,
  speedLimit,
  within,
  type Predicate,
  type Rule,
} from "motionir/expr";
import { check, prove } from "motionir/prove";
import { checkout, checkoutChecks } from "./fixtures/checkout.ts";
import { deploy, deployChecks } from "./fixtures/deploy.ts";
import { launch, launchChecks } from "./fixtures/launch.ts";
import {
  expr,
  lower,
  motionOf,
  oracle,
  scenarios,
} from "./support/internal.ts";

type Classic = Extract<
  Rule,
  {
    readonly kind:
      | "apart"
      | "inside"
      | "onStage"
      | "within"
      | "legible"
      | "readableSize"
      | "speedLimit";
  }
>;

const classicKinds = new Set([
  "apart",
  "inside",
  "onStage",
  "within",
  "legible",
  "readableSize",
  "speedLimit",
]);
const isClassic = (spec: Predicate): spec is Classic =>
  classicKinds.has(spec.kind);

const verdict = (target: Scene, spec: Predicate) =>
  prove(target, [check("c", spec)]).outcomes[0]!.status;

function sampledOracle(target: Scene, spec: Classic): "pass" | "fail" {
  const params = new Set(
    lower(target.ir, spec).flatMap(
      (obligation) => expr.reads(target.ir, obligation.holds).params,
    ),
  );
  const testFrame = oracle(spec);
  for (const scenario of scenarios(target.ir, params)) {
    const timeline = motionOf(target.ir).timeline(scenario);
    const marks = timeline.moments();
    const times = marks.flatMap((mark, i) => {
      const next = marks[i + 1];
      return next === undefined
        ? [mark]
        : Array.from({ length: 8 }, (_, k) => mark + ((next - mark) * k) / 8);
    });
    if (times.some((t) => !testFrame(timeline.frame(t)))) return "fail";
  }
  return "pass";
}

const differences = (
  cases: ReadonlyArray<
    readonly [label: string, target: Scene, spec: Predicate]
  >,
) =>
  cases.flatMap(([label, target, spec]) => {
    if (!isClassic(spec)) return [];
    const [now, before] = [verdict(target, spec), sampledOracle(target, spec)];
    return now === before ? [] : [`${label}: ${before} -> ${now}`];
  });

describe("lowered checks agree with the reference oracle", () => {
  test.each([
    ["launch", launch, launchChecks],
    ["checkout", checkout, checkoutChecks],
    ["deploy", deploy, deployChecks],
  ] as const)(
    "%s",
    (_, target, checks) => {
      const kinds = new Map<string, number>();
      const sample = checks.filter((item) => {
        const seen = kinds.get(item.holds.kind) ?? 0;
        kinds.set(item.holds.kind, seen + 1);
        return seen < 2 || item.label.startsWith("INTENTIONAL BUG");
      });
      const cases = sample.map(
        (item) => [item.label, target, item.holds] as const,
      );
      expect(differences(cases)).toEqual([]);
      const failing = prove(target, checks)
        .outcomes.filter((outcome) => outcome.status !== "pass")
        .map((outcome) => outcome.label);
      expect(failing).toEqual(
        checks
          .map((item) => item.label)
          .filter((label) => label.startsWith("INTENTIONAL BUG")),
      );
    },
    30000,
  );

  const black = hex("#000000");
  const white = hex("#ffffff");

  const crossing = (end: number) =>
    scene({ size: [400, 200], duration: 2 }, (s) => {
      s.rect("a", { size: [100, 100], offset: [0, 100] });
      s.rect("b", {
        size: [100, 100],
        offset: keyframes(time, [0, [300, 100]], [2, [end, 100]]),
      });
    });

  const drifting = scene({ size: [200, 200], duration: 2 }, (s) => {
    s.rect("box", { size: [200, 200], offset: [100, 100] });
    s.rect("chip", {
      size: [40, 40],
      offset: keyframes(time, [0, [100, 100]], [2, [250, 100]]),
    });
    s.rect("gone", { size: [400, 40], visible: false });
  });

  const spin = scene({ size: [600, 600], duration: 2 }, (s) => {
    s.ellipse("spinner", {
      size: [10, 10],
      rotate: keyframes(time, [0, 0], [2, 400]),
    });
    s.rect("card", {
      size: [10, 10],
      offset: keyframes(time, [0, [0, 0]], [2, [500, 100]]),
    });
  });

  const plain = (
    fill: ReturnType<typeof hex>,
    opacity: Binding<number> = keyframes(time, [0, 1], [1, 1]),
  ) =>
    scene({ size: [200, 100], duration: 1 }, (s) => {
      s.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      s.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill,
        opacity,
      });
    });

  const grouped = scene({ size: [200, 100], duration: 1 }, (s) => {
    s.group("g", { opacity: keyframes(time, [0, 0], [1, 1]) }, (g) => {
      g.rect("bg", { size: [200, 100], offset: [100, 50], fill: white });
      g.text("label", {
        content: "Hello",
        fontSize: 16,
        offset: [100, 50],
        fill: black,
      });
    });
  });

  const themed = scene({ size: [200, 100] }, (s) => {
    const theme = s.choice("theme", ["light", "dark"], { initial: "light" });
    const mode = s.choice("mode", ["light", "dark"], { initial: "dark" });
    s.rect("bg", {
      size: [200, 100],
      offset: [100, 50],
      fill: mode.match({ light: white }, { default: hex("#767676") }),
    });
    s.text("label", {
      content: "Hello",
      fontSize: 16,
      offset: [100, 50],
      fill: theme.match({ light: black, dark: white }),
    });
  });

  const shrinking = scene({ size: [200, 100], duration: 2 }, (s) => {
    s.group(
      "g",
      { scale: keyframes(time, [0, [1, 1]], [2, [0.5, 0.5]]) },
      (g) => {
        g.text("t", { content: "Hi", fontSize: 20 });
      },
    );
  });

  const sprint = scene({ size: [400, 100], duration: 2 }, (s) => {
    s.ellipse("dot", {
      size: [10, 10],
      offset: keyframes(time, [0, [0, 50]], [1, [300, 50]]),
    });
  });

  const sliding = scene({ size: [300, 200] }, (s) => {
    const pos = s.choice("pos", ["left", "right"], { transition: 1 });
    s.rect("a", { size: [40, 40], offset: [100, 100] });
    s.rect("b", {
      size: [40, 40],
      offset: pos.match({ left: [0, 100], right: [200, 100] }),
    });
  });

  const interrupted = scene({ size: [300, 200] }, (s) => {
    const pos = s.choice("pos", ["left", "mid", "right"], { transition: 1 });
    s.rect("a", { size: [40, 40], offset: [100, 100] });
    s.rect("b", {
      size: [40, 40],
      offset: pos.match({ left: [0, 100], mid: [0, 200], right: [0, 300] }),
    });
  });

  test("on the prove fixtures, except where speedLimit is now windowed", () => {
    const cases = [
      ["apart passes", crossing(200), apart("a", "b")],
      ["apart fails", crossing(0), apart("a", "b")],
      ["inside fails", drifting, inside("chip", "box")],
      ["inside ignores hidden", drifting, inside("gone", "box")],
      ["onStage fails", drifting, onStage("chip")],
      ["onStage passes", drifting, onStage("box")],
      ["within scalar fails", spin, within("spinner", "rotate", [0, 360])],
      ["within scalar passes", spin, within("spinner", "rotate", [0, 400])],
      [
        "within vector fails",
        spin,
        within("card", "offset", [
          [0, 0],
          [480, 420],
        ]),
      ],
      [
        "within vector passes",
        spin,
        within("card", "offset", [
          [0, 0],
          [500, 420],
        ]),
      ],
      ["legible passes", plain(black), legible()],
      ["legible fails", plain(hex("#eeeeee")), legible()],
      [
        "legible min contrast",
        plain(hex("#767676")),
        legible({ minContrast: 7 }),
      ],
      [
        "legible explicit background",
        plain(hex("#767676")),
        legible({ background: "bg", layers: ["label"] }),
      ],
      [
        "legible while fading",
        plain(black, keyframes(time, [0, 0], [1, 1])),
        legible(),
      ],
      ["legible shared fade", grouped, legible()],
      ["legible choices", themed, legible()],
      ["readableSize fails", shrinking, readableSize()],
      ["readableSize min", shrinking, readableSize({ min: 10 })],
      ["speedLimit fails", sprint, speedLimit("dot", { max: 200 })],
      ["speedLimit passes", sprint, speedLimit("dot", { max: 400 })],
      ["speedLimit near the limit", sprint, speedLimit("dot", { max: 299 })],
      ["transition crossing", sliding, apart("a", "b")],
      ["interrupted transition", interrupted, apart("a", "b")],
    ] as const;
    expect(differences(cases)).toEqual([]);
  });

  test("speedLimit differs from the sampled central difference on a jump", () => {
    const hop = scene({ size: [400, 100], duration: 2 }, (s) => {
      s.ellipse("dot", {
        size: [10, 10],
        offset: keyframes(time, [0, [0, 50], easing.step], [1, [100, 50]]),
      });
    });
    const spec = speedLimit("dot", { max: 10000 });
    expect(differences([["jump of 100px", hop, spec]])).toEqual([
      "jump of 100px: fail -> pass",
    ]);
  });
});

describe("show", () => {
  const { show, width, gap, centerX, is, shown, not, or, and, now, clock } =
    expr;

  test("prints expressions the way they are written, with shorthands", () => {
    expect(
      [
        width("label").le(width("button").sub(32)),
        gap("tag", "panel").ge(8),
        centerX("a").sub(centerX("b")).abs().lt(2),
        now.mul(2).add(1).mul(clock("c")),
        is("mode", "a").implies(inside("n", "box")),
        or(is("mode", "a"), not(shown("n"))),
        and(shown("a"), or(shown("b"), shown("c"))),
        within("bar", "size", [
          [0, 0],
          [100, 10],
        ]),
        speedLimit("dot", { max: 300 }),
        settled("mode"),
        fits("label", "pill"),
        fits("label", "pill", { padding: 8 }),
        fits("label", "pill", { padding: [16, 0] }),
      ].map(show),
    ).toEqual([
      "width(button) - 32 >= width(label)",
      "gap(tag, panel) >= 8",
      "abs(centerX(a) - centerX(b)) < 2",
      "(now * 2 + 1) * clock(c)",
      'is(mode, "a") implies inside(n, box)',
      'is(mode, "a") or not(shown(n))',
      "shown(a) and (shown(b) or shown(c))",
      "within(bar, size, [[0, 0], [100, 10]])",
      "speedLimit(dot, 300)",
      "settled(mode)",
      "fits(label, pill)",
      "fits(label, pill, 8)",
      "fits(label, pill, [16, 0])",
    ]);
  });

  test("names each obligation after the rule it comes from", () => {
    const names = (pred: Predicate) =>
      lower(checkout.ir, pred).map((obligation) => obligation.name);
    const [first, second, third] = Object.keys(checkout.ir.layers).filter(
      (id) => checkout.ir.layers[id]!.kind === "rect",
    );
    expect(names(apart(first!, second!, third!))).toEqual([
      `apart(${first}, ${second})`,
      `apart(${first}, ${third})`,
      `apart(${second}, ${third})`,
    ]);
    expect(names(is("screen", "paying").implies(onStage(first!)))).toEqual([
      `is(screen, "paying") implies onStage(${first})`,
    ]);
    expect(
      names(readableSize()).every((name) =>
        name.startsWith("readableSize(12) on "),
      ),
    ).toBe(true);
  });
});
