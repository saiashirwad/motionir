import { describe, expect, test } from "bun:test";
import {
  easing,
  hex,
  keyframes,
  scene,
  time,
  type Event,
  type Scene,
  type SceneLike,
} from "motionir";
import { apart, inside, legible, within, type Predicate } from "motionir/expr";
import { check, prove, type Outcome } from "motionir/prove";
import { at } from "motionir/query";
import { checkout, checkoutChecks } from "../examples/checkout.ts";
import { deploy, deployChecks } from "../examples/deploy.ts";
import { launch, launchChecks } from "../examples/launch.ts";
import { arbitrary, nodeExpr, random } from "./support/arbitrary.ts";
import { enumerate } from "./support/enumerate.ts";
import { expr, horizonOf, motionOf, verdictAt } from "./support/internal.ts";

type Failed = Extract<Outcome, { status: "fail" }>;

const outcome = (target: SceneLike, spec: Predicate): Outcome =>
  prove(target, [check("c", spec)]).outcomes.at(-1)!;

const failure = (target: SceneLike, spec: Predicate): Failed => {
  const found = outcome(target, spec);
  if (found.status !== "fail")
    throw new Error(`expected a failure, got ${found.status}`);
  expect(at(target, found.counterexample!.trace).holds(spec)).toBe(false);
  return found;
};

const missedBefore = (target: Scene, spec: Predicate) =>
  expect(enumerate(target.ir, spec).status).toBe("pass");

describe("ranges are spans", () => {
  const slider = scene({ size: [300, 100], duration: 1 }, (s) => {
    const level = s.range("level", { min: 0, max: 10, initial: 0 });
    s.rect("post", { size: [10, 10], offset: [150, 50] });
    s.rect("knob", {
      size: [10, 10],
      offset: keyframes(level, [0, [0, 50]], [10, [300, 50]]),
    });
    return { level };
  });

  test("an overlap that exists only for mid-range values is caught with the failing value", () => {
    missedBefore(slider, apart("post", "knob"));
    const found = failure(slider, apart("post", "knob"));
    const value = found.counterexample!.trace.params["level"];
    expect(typeof value).toBe("number");
    expect(value as number).toBeGreaterThan(14 / 3);
    expect(value as number).toBeLessThan(16 / 3);
  });

  test("a range that never reaches the obstacle passes for every value", () => {
    const short = scene({ size: [300, 100], duration: 1 }, (s) => {
      const level = s.range("level", { min: 0, max: 4 });
      s.rect("post", { size: [10, 10], offset: [150, 50] });
      s.rect("knob", {
        size: [10, 10],
        offset: keyframes(level, [0, [0, 50]], [10, [300, 50]]),
      });
      return { level };
    });
    expect(outcome(short, apart("post", "knob"))).toMatchObject({
      status: "pass",
      scope: "all",
    });
  });
});

describe("choices move at any time", () => {
  test("a failure that needs a choose during the intro animation is caught", () => {
    const intro = scene({ size: [300, 100], duration: 2 }, (s) => {
      const pos = s.choice("pos", ["left", "right"], { transition: 0.5 });
      s.rect("flash", {
        size: [20, 20],
        offset: [100, 50],
        visible: keyframes(
          time,
          [0, false, { kind: "step" }],
          [1, true, { kind: "step" }],
          [1.2, false],
        ),
      });
      s.rect("puck", {
        size: [20, 20],
        offset: pos.match({ left: [0, 50], right: [200, 50] }),
      });
      return { pos };
    });
    missedBefore(intro, apart("flash", "puck"));
    const { trace } = failure(intro, apart("flash", "puck")).counterexample!;
    expect(trace.events.length).toBe(1);
    expect(trace.events[0]!.at).toBeGreaterThan(0.5);
    expect(trace.events[0]!.at).toBeLessThan(1);
  });

  test("a failure that needs two inputs in transition at once is caught", () => {
    const diagonal = scene({ size: [300, 300], duration: 1 }, (s) => {
      const across = s.choice("across", ["left", "right"], { transition: 0.4 });
      const down = s.choice("down", ["top", "bottom"], { transition: 0.4 });
      s.rect("post", { size: [20, 20], offset: [100, 100] });
      s.group(
        "lane",
        { offset: across.match({ left: [0, 0], right: [200, 0] }) },
        (g) => {
          g.rect("puck", {
            size: [20, 20],
            offset: down.match({ top: [0, 0], bottom: [0, 200] }),
          });
        },
      );
      return { across, down };
    });
    missedBefore(diagonal, apart("post", "lane/puck"));
    const { trace } = failure(
      diagonal,
      apart("post", "lane/puck"),
    ).counterexample!;
    expect(new Set(trace.events.map((event) => event.param))).toEqual(
      new Set(["across", "down"]),
    );
  });

  test("an interrupted transition is caught at a non-midpoint time", () => {
    const corner = scene({ size: [300, 300], duration: 0 }, (s) => {
      const pos = s.choice("pos", ["a", "b", "c"], { transition: 1 });
      s.rect("post", { size: [20, 20], offset: [120, 40] });
      s.rect("puck", {
        size: [20, 20],
        offset: pos.match({ a: [0, 0], b: [200, 0], c: [0, 200] }),
      });
      return { pos };
    });
    missedBefore(corner, apart("post", "puck"));
    const { trace } = failure(corner, apart("post", "puck")).counterexample!;
    const chosen = trace.events.filter((event) => event.kind === "choose");
    expect(chosen.length).toBeGreaterThanOrEqual(2);
    const [first, second] = chosen.slice(-2);
    const fraction = second!.at - first!.at;
    expect(fraction).toBeGreaterThan(0.6);
    expect(fraction).toBeLessThan(0.9);
  });
});

const delayed = (holds: expr.Bool): boolean =>
  JSON.stringify(holds).includes('"delay"');

describe("frozen values remember other inputs", () => {
  test("a colour frozen in one theme and blended on the other theme's background is caught", () => {
    const ink = { light: hex("#0a0a0a"), dark: hex("#fafafa") };
    const green = { light: hex("#15803d"), dark: hex("#4ade80") };
    const build = (nested: boolean) =>
      scene({ size: [200, 100], duration: 1 }, (s) => {
        const theme = s.choice("theme", ["light", "dark"]);
        const promo = s.choice("promo", ["none", "applied"], {
          transition: 0.25,
        });
        s.rect("bg", {
          size: [200, 100],
          offset: [100, 50],
          fill: theme.match({ light: hex("#ffffff"), dark: hex("#18181b") }),
        });
        s.text("total", {
          content: "$96.00",
          fontSize: 16,
          offset: [100, 50],
          fill: nested
            ? theme.match({
                light: promo.match(
                  { applied: green.light },
                  { default: ink.light },
                ),
                dark: promo.match(
                  { applied: green.dark },
                  { default: ink.dark },
                ),
              })
            : promo.match(
                { applied: theme.match(green) },
                { default: theme.match(ink) },
              ),
        });
      });
    const spec = legible({ layers: ["total"], background: "bg" });
    const flat = build(false);
    missedBefore(flat, spec);
    const { trace } = failure(flat, spec).counterexample!;
    expect(new Set(trace.events.map((event) => event.param))).toEqual(
      new Set(["promo", "theme"]),
    );
    expect(outcome(build(true), spec)).toMatchObject({
      status: "pass",
      scope: "all",
    });
  });
});

describe("a pass over every scenario holds on random traces", () => {
  test("random traces of up to four events never violate an all-scope pass", () => {
    const problems: string[] = [];
    let covered = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { ir } = arbitrary(seed);
      for (let n = 0; n < 2; n++) {
        const stream = seed * 7919 + n;
        const holds = nodeExpr(random(stream), ir, 1e-6);
        const loose = nodeExpr(random(stream), ir, 2e-6);
        const found = prove(ir, [check("c", holds)]).outcomes[0]!;
        if (found.status !== "pass" || found.scope !== "all") continue;
        covered++;
        const end = horizonOf(ir, expr.reads(ir, holds).params);
        const r = random(stream * 13 + 5);
        const sets = !delayed(holds);
        for (let k = 0; k < 12; k++) {
          const params: Record<string, string | number> = {};
          for (const [id, param] of Object.entries(ir.params)) {
            if (r.chance(0.5))
              params[id] =
                param.kind === "choice"
                  ? r.pick(param.values)
                  : r.between(param.min - 1, param.max + 1);
          }
          const events: Event[] = [];
          let last = r.between(0, end);
          for (let j = r.int(0, 4); j > 0; j--) {
            const id = r.pick(Object.keys(ir.params));
            const param = ir.params[id]!;
            const atTime = r.chance(0.5)
              ? Math.max(0, last + r.between(-0.3, 0.3))
              : r.between(0, end);
            last = atTime;
            if (param.kind === "choice")
              events.push({
                kind: "choose",
                at: atTime,
                param: id,
                value: r.pick(param.values),
              });
            else if (sets)
              events.push({
                kind: "set",
                at: atTime,
                param: id,
                value: r.between(param.min - 1, param.max + 1),
              });
          }
          const timeline = motionOf(ir).timeline({ params, events }, end + 1);
          const times = [
            ...Array.from({ length: 160 }, (_, i) => (end * i) / 159),
            ...events.flatMap((event) => [
              event.at + 1e-4,
              event.at + 0.02,
              event.at + 0.1,
            ]),
          ];
          const bad = times.find(
            (t) =>
              t >= 0 && t <= end && !verdictAt(timeline.frame(t), loose).wt,
          );
          if (bad !== undefined)
            problems.push(
              `seed ${seed}/${n} at ${bad}: ${JSON.stringify({ params, events })}`,
            );
        }
      }
    }
    expect(problems.slice(0, 4)).toEqual([]);
    expect(covered).toBeGreaterThan(20);
  }, 60000);
});

describe("every failure the scenario enumeration finds is still found", () => {
  const black = hex("#000000");
  const fixtures: ReadonlyArray<
    readonly [string, SceneLike, ReadonlyArray<Predicate>]
  > = [
    ["launch", launch, launchChecks.map((item) => item.holds)],
    ["checkout", checkout, checkoutChecks.map((item) => item.holds)],
    ["deploy", deploy, deployChecks.map((item) => item.holds)],
    [
      "sliding",
      scene({ size: [300, 200] }, (s) => {
        const pos = s.choice("pos", ["left", "mid", "right"], {
          transition: 1,
          ease: easing.inOut,
        });
        s.rect("a", { size: [40, 40], offset: [100, 100] });
        s.rect("b", {
          size: [40, 40],
          offset: pos.match({
            left: [0, 100],
            mid: [100, 200],
            right: [200, 100],
          }),
        });
        s.text("t", {
          content: pos.match({ left: "hi" }, { default: "hello" }),
          fontSize: 12,
          fill: pos.match({ left: black }, { default: hex("#dddddd") }),
        });
      }),
      [
        apart("a", "b"),
        inside("t", "a"),
        legible(),
        within("b", "offset", [
          [0, 100],
          [200, 150],
        ]),
      ],
    ],
    ...Array.from({ length: 24 }, (_, i) => {
      const { ir } = arbitrary(500 + i);
      return [
        `random ${500 + i}`,
        ir,
        [0, 1, 2].map((n) => nodeExpr(random(i * 31 + n), ir, 1e-6)),
      ] as const;
    }),
  ];

  test.each(fixtures)(
    "%s",
    (_, target, specs) => {
      const ir = "ir" in target ? target.ir : target;
      const missed: string[] = [];
      let found = 0;
      for (const [index, spec] of specs.entries()) {
        if (enumerate(ir, spec).status !== "fail") continue;
        found++;
        const now = prove(ir, [check("c", spec)]).outcomes[0]!;
        if (now.status !== "fail")
          missed.push(`check ${index} (${spec.kind}) is ${now.status}`);
      }
      expect(missed).toEqual([]);
      if (_ === "sliding") expect(found).toBeGreaterThan(0);
    },
    30000,
  );
});
