import { describe, expect, test } from "bun:test";
import { Effect, SchemaIssue } from "effect";
import {
  capabilities,
  easing,
  hex,
  keyframes,
  linear,
  path,
  scene,
} from "motionir";
import { decodeIR } from "@motionir/effect/schema";

const valid = () => ({
  size: [10, 10],
  duration: 1,
  root: "root",
  layers: { root: { kind: "group", children: ["a"] }, a: { kind: "rect" } },
  bindings: {},
  clocks: {},
  params: {},
});

const decode = (input: unknown) => Effect.runSync(decodeIR(input));

const issuesOf = (input: unknown) =>
  SchemaIssue.makeFormatterStandardSchemaV1()(
    Effect.runSync(Effect.flip(decodeIR(input))).issue,
  ).issues.map(({ path = [], message }) => ({
    path: path.join("."),
    message,
  }));

const mutate = (change: (draft: any) => void) => {
  const draft = valid();
  change(draft);
  return draft;
};

const demo = scene({ size: [100, 80], duration: 2 }, (s) => {
  const intro = s.span("intro", { duration: 1 });
  const spin = s.loop("spin", { period: 1 });
  const mode = s.choice("mode", ["a", "b"], {
    transition: 0.2,
    ease: easing.inOut,
  });
  const level = s.range("level", { min: 0, max: 5 });
  s.clip("g", { shape: "rect", size: [60, 40], radius: 4 }, (g) => {
    g.rect("r", {
      size: [4, 4],
      fill: mode.match(
        { a: hex("#fff") },
        {
          default: linear(
            [0, 0],
            [1, 1],
            [
              [0, "#000"],
              [1, "#333"],
            ],
          ),
        },
      ),
      opacity: keyframes(intro, [0, 0], [1, 1]),
    });
    g.ellipse("e", {
      rotate: keyframes(spin, [0, 0], [1, 360]),
      size: keyframes(level, [0, [1, 1]], [5, [5, 5]]),
    });
    g.path("p", { segments: path().arc([0, 0], 10, 0, 180) });
    g.text("t", { content: mode.match({ a: "A", b: "B" }) });
  });
});

describe("decodeIR", () => {
  test("decodes a valid scene IR", () => {
    const ir = decode(valid());
    expect(ir.root).toBe("root");
    expect(Object.isFrozen(ir)).toBe(true);
  });

  test("round trips a built scene with clip, paths, gradients and text metrics through JSON", () => {
    expect(decode(JSON.parse(JSON.stringify(demo.ir)))).toEqual(demo.ir);
  });

  test("capabilities works directly on decoded SceneIR", () => {
    const decoded = decode(JSON.parse(JSON.stringify(demo.ir)));
    expect(capabilities(decoded)).toEqual(capabilities(demo));
  });
});

describe("decode errors", () => {
  test("non-object input", () => {
    expect(issuesOf(5)).toEqual([{ path: "", message: "Expected object" }]);
  });

  test("size with a missing component", () => {
    expect(issuesOf(mutate((d) => (d.size = [1])))).toEqual([
      { path: "size.1", message: "Missing key" },
    ]);
  });

  test("duration of the wrong type", () => {
    expect(issuesOf(mutate((d) => (d.duration = "x")))).toEqual([
      { path: "duration", message: "Expected number" },
    ]);
  });

  test("missing layers table", () => {
    expect(issuesOf(mutate((d) => delete d.layers))).toEqual([
      { path: "layers", message: "Missing key" },
    ]);
  });

  test("unknown layer kind", () => {
    const out = issuesOf(mutate((d) => (d.layers.a = { kind: "blob" })));
    expect(out).toHaveLength(1);
    expect(out[0]!.path).toBe("layers.a");
  });

  test("unknown binding kind", () => {
    const out = issuesOf(
      mutate((d) => (d.bindings.a = { opacity: { kind: "zzz" } })),
    );
    expect(out[0]!.path).toBe("bindings.a.opacity");
  });

  test("const binding with the wrong value type", () => {
    expect(
      issuesOf(
        mutate(
          (d) => (d.bindings.a = { visible: { kind: "const", value: 1 } }),
        ),
      ),
    ).toEqual([
      { path: "bindings.a.visible.value", message: "Expected boolean" },
    ]);
  });

  test("keyframe time of the wrong type", () => {
    const keysBinding = {
      kind: "keyframes",
      clock: "time",
      keyframes: [{ at: "z", value: 1, ease: { kind: "linear" } }],
    };
    expect(
      issuesOf(mutate((d) => (d.bindings.a = { opacity: keysBinding }))),
    ).toEqual([
      { path: "bindings.a.opacity.keyframes.0.at", message: "Expected number" },
    ]);
  });

  test("nested match case with the wrong type", () => {
    const match = {
      kind: "match",
      param: "i",
      cases: { a: { kind: "const", value: "x" } },
    };
    const out = issuesOf(
      mutate((d) => {
        d.params.i = {
          kind: "choice",
          values: ["a"],
          initial: "a",
          transition: 0,
          ease: { kind: "linear" },
        };
        d.bindings.a = { opacity: match };
      }),
    );
    expect(out).toEqual([
      { path: "bindings.a.opacity.cases.a.value", message: "Expected number" },
    ]);
  });

  test("bad choice ease", () => {
    const out = issuesOf(
      mutate(
        (d) =>
          (d.params.i = {
            kind: "choice",
            values: ["a"],
            initial: "a",
            transition: 0,
            ease: { kind: "bad" },
          }),
      ),
    );
    expect(out[0]!.path).toBe("params.i.ease");
  });

  test("structural problems from validateIR", () => {
    expect(issuesOf(mutate((d) => (d.bindings.zz = {})))).toEqual([
      { path: "bindings.zz", message: "binding for unknown layer" },
    ]);
    expect(issuesOf(mutate((d) => (d.root = "nope")))[0]).toEqual({
      path: "root",
      message: "unknown root nope",
    });
    expect(
      issuesOf(mutate((d) => d.layers.root.children.push("a")))[0],
    ).toEqual({ path: "layers.root", message: "duplicate child a" });
    expect(issuesOf(mutate((d) => (d.layers.b = { kind: "hole" })))).toEqual([
      { path: "layers.b", message: "is not reachable from the root" },
    ]);
    expect(
      issuesOf(
        mutate(
          (d) => (d.clocks.time = { kind: "loop", parent: "time", period: 1 }),
        ),
      )[0],
    ).toEqual({
      path: "clocks.time",
      message: "time is a reserved id",
    });
  });

  test("numeric constraints from validateIR", () => {
    expect(issuesOf(mutate((d) => (d.size = [0, 5])))[0]).toEqual({
      path: "size",
      message: "size must be two positive finite numbers",
    });
    expect(
      issuesOf(
        mutate(
          (d) => (d.clocks.l = { kind: "loop", parent: "time", period: 0 }),
        ),
      )[0]!.path,
    ).toBe("clocks.l");
    expect(
      issuesOf(
        mutate(
          (d) => (d.params.r = { kind: "range", min: 5, max: 1, initial: 3 }),
        ),
      )[0],
    ).toEqual({
      path: "params.r",
      message: "min must not exceed max",
    });
  });

  test("clock cycles and bad keyframes", () => {
    const cycle = mutate((d) => {
      d.clocks.x = { kind: "loop", parent: "y", period: 1 };
      d.clocks.y = { kind: "loop", parent: "x", period: 1 };
    });
    expect(issuesOf(cycle).map((i) => i.message)).toContain(
      "clock parents form a cycle",
    );
    const unsorted = {
      kind: "keyframes",
      clock: "time",
      keyframes: [1, 0].map((at) => ({
        at,
        value: 0,
        ease: { kind: "linear" },
      })),
    };
    expect(
      issuesOf(mutate((d) => (d.bindings.a = { opacity: unsorted }))),
    ).toEqual([
      {
        path: "bindings.a.opacity.keyframes.1",
        message: "keyframes must be sorted by at",
      },
    ]);
    const empty = { kind: "keyframes", clock: "time", keyframes: [] };
    expect(
      issuesOf(mutate((d) => (d.bindings.a = { opacity: empty }))),
    ).toEqual([
      { path: "bindings.a.opacity", message: "keyframes must not be empty" },
    ]);
  });

  test("match on a non-choice or with an unknown case", () => {
    const withMatch = (param: unknown, cases: object) =>
      mutate((d) => {
        d.params.c = {
          kind: "choice",
          values: ["a", "b"],
          initial: "a",
          transition: 0,
          ease: { kind: "linear" },
        };
        d.params.r = { kind: "range", min: 0, max: 1, initial: 0 };
        d.bindings.a = { opacity: { kind: "match", param, cases } };
      });
    expect(issuesOf(withMatch("r", {}))[0]).toEqual({
      path: "bindings.a.opacity",
      message: "match param r is not a choice",
    });
    expect(
      issuesOf(withMatch("c", { z: { kind: "const", value: 1 } }))[0],
    ).toEqual({
      path: "bindings.a.opacity.cases.z",
      message: "z is not a value of c",
    });
  });
});

describe("capabilities", () => {
  test("flags for a rich scene", () => {
    expect(capabilities(demo)).toEqual({
      animated: true,
      interactive: true,
      loops: true,
      triggers: false,
      holes: false,
      images: false,
    });
  });

  test("static scene", () => {
    expect(
      capabilities(
        scene({ size: [5, 5] }, (s) => {
          s.rect("r", { size: [1, 1] });
        }),
      ),
    ).toEqual({
      animated: false,
      interactive: false,
      loops: false,
      triggers: false,
      holes: false,
      images: false,
    });
  });

  test("animated needs duration and a time-driven keyframes binding", () => {
    const build = (duration: number) =>
      scene({ size: [5, 5], duration }, (s) => {
        const c = s.span("c", { duration: 1 });
        s.rect("r", { opacity: keyframes(c, [0, 0], [1, 1]) });
      });
    expect(capabilities(build(1)).animated).toBe(true);
    expect(capabilities(build(0)).animated).toBe(false);
    const rangeOnly = scene({ size: [5, 5], duration: 3 }, (s) => {
      const r = s.range("r", { min: 0, max: 1 });
      s.rect("x", { opacity: keyframes(r, [0, 0], [1, 1]) });
    });
    expect(capabilities(rangeOnly)).toMatchObject({
      animated: false,
      interactive: true,
    });
  });

  test("holes and images", () => {
    const s = scene({ size: [5, 5] }, (r) => {
      r.hole("h");
      r.image("i", { src: "a.png" });
    });
    expect(capabilities(s)).toMatchObject({ holes: true, images: true });
  });

  test("unused loops do not count", () => {
    const s = scene({ size: [5, 5], duration: 1 }, (r) => {
      r.loop("l", { period: 1 });
    });
    expect(capabilities(s).loops).toBe(false);
  });

  test("since triggers round-trip through decodeIR and validate", () => {
    const triggered = scene({ size: [100, 100], duration: 1 }, (s) => {
      const mode = s.choice("mode", ["off", "on"], { transition: 0.3 });
      const pop = s.since("pop", mode, {
        edge: "enter",
        value: "on",
        duration: 0.6,
      });
      const fade = s.since("fade", mode, {
        edge: "exit",
        value: "on",
        duration: 0.4,
      });
      s.rect("r", {
        size: [20, 20],
        opacity: keyframes(pop, [0, 1], [0.6, 0]),
        rotate: keyframes(fade, [0, 0], [0.4, 90]),
      });
    });
    const decoded = decode(JSON.parse(JSON.stringify(triggered.ir)));
    expect(decoded).toEqual(triggered.ir);
    expect(capabilities(decoded).triggers).toBe(true);
    expect(
      issuesOf({
        ...triggered.ir,
        clocks: {
          bad: {
            kind: "since",
            param: "mode",
            edge: "enter",
            value: "nope",
            duration: 0,
          },
        },
      }),
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "clocks.bad" })]),
    );
  });
});
