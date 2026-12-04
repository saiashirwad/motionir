import { describe, expect, test } from "bun:test";
import { easing, hex, keys, scene, SceneError } from "motionir";
import { capabilities, decodeScene, encodeScene } from "motionir/schema";

const valid = () => ({
  size: [10, 10],
  duration: 1,
  root: "root",
  nodes: { root: { kind: "group", children: ["a"] }, a: { kind: "rect" } },
  bindings: {},
  clocks: {},
  inputs: {},
});

const issuesOf = (input: unknown) => {
  try {
    decodeScene(input);
  } catch (e) {
    expect(e).toBeInstanceOf(SceneError);
    return (e as SceneError).issues;
  }
  throw new Error("did not throw");
};

const mutate = (change: (draft: any) => void) => {
  const draft = valid();
  change(draft);
  return draft;
};

const demo = scene({ size: [100, 80], duration: 2 }, (s) => {
  const intro = s.span("intro", { duration: 1 });
  const spin = s.loop("spin", { period: 1 });
  const mode = s.choice("mode", ["a", "b"], { transition: 0.2, ease: easing.inOut });
  const level = s.range("level", { min: 0, max: 5 });
  s.group("g", (g) => {
    g.rect("r", { size: [4, 4], fill: mode.match({ a: hex("#fff") }, { default: hex("#000") }), opacity: keys(intro, [0, 0], [1, 1]) });
    g.ellipse("e", { rotate: keys(spin, [0, 0], [1, 360]), size: keys(level, [0, [1, 1]], [5, [5, 5]]) });
    g.text("t", { content: mode.match({ a: "A", b: "B" }) });
  });
});

describe("decodeScene", () => {
  test("decodes a valid scene", () => {
    const s = decodeScene(valid());
    expect(s.ir.root).toBe("root");
    expect(s.refs).toEqual({});
    expect(s.sources).toEqual({});
    expect(s.checks).toEqual([]);
  });

  test("round trips a built scene through JSON", () => {
    expect(decodeScene(JSON.parse(JSON.stringify(encodeScene(demo)))).ir).toEqual(demo.ir);
  });

  test("encodeScene is a plain copy", () => {
    const out = encodeScene(demo);
    expect(out).toEqual(demo.ir);
    expect(out).not.toBe(demo.ir);
    expect(Object.isFrozen(out)).toBe(false);
  });
});

describe("decode errors", () => {
  test("non-object input", () => {
    expect(issuesOf(5)).toEqual([{ path: "", message: "Expected object" }]);
  });

  test("size with a missing component", () => {
    expect(issuesOf(mutate((d) => (d.size = [1])))).toEqual([{ path: "size.1", message: "Missing key" }]);
  });

  test("duration of the wrong type", () => {
    expect(issuesOf(mutate((d) => (d.duration = "x")))).toEqual([{ path: "duration", message: "Expected number" }]);
  });

  test("missing nodes table", () => {
    expect(issuesOf(mutate((d) => delete d.nodes))).toEqual([{ path: "nodes", message: "Missing key" }]);
  });

  test("unknown node kind", () => {
    const out = issuesOf(mutate((d) => (d.nodes.a = { kind: "blob" })));
    expect(out).toHaveLength(1);
    expect(out[0]!.path).toBe("nodes.a");
  });

  test("unknown binding kind", () => {
    const out = issuesOf(mutate((d) => (d.bindings.a = { opacity: { kind: "zzz" } })));
    expect(out[0]!.path).toBe("bindings.a.opacity");
  });

  test("const binding with the wrong value type", () => {
    expect(issuesOf(mutate((d) => (d.bindings.a = { visible: { kind: "const", value: 1 } })))).toEqual([
      { path: "bindings.a.visible.value", message: "Expected boolean" },
    ]);
  });

  test("key time of the wrong type", () => {
    const keysBinding = { kind: "keys", clock: "time", keys: [{ at: "z", value: 1, ease: { kind: "linear" } }] };
    expect(issuesOf(mutate((d) => (d.bindings.a = { opacity: keysBinding })))).toEqual([
      { path: "bindings.a.opacity.keys.0.at", message: "Expected number" },
    ]);
  });

  test("nested match case with the wrong type", () => {
    const match = { kind: "match", input: "i", cases: { a: { kind: "const", value: "x" } } };
    const out = issuesOf(
      mutate((d) => {
        d.inputs.i = { kind: "choice", values: ["a"], initial: "a", transition: 0, ease: { kind: "linear" } };
        d.bindings.a = { opacity: match };
      }),
    );
    expect(out).toEqual([{ path: "bindings.a.opacity.cases.a.value", message: "Expected number" }]);
  });

  test("bad choice ease", () => {
    const out = issuesOf(mutate((d) => (d.inputs.i = { kind: "choice", values: ["a"], initial: "a", transition: 0, ease: { kind: "bad" } })));
    expect(out[0]!.path).toBe("inputs.i.ease");
  });

  test("structural problems from validateIR", () => {
    expect(issuesOf(mutate((d) => (d.bindings.zz = {})))).toEqual([{ path: "bindings.zz", message: "binding for unknown node" }]);
    expect(issuesOf(mutate((d) => (d.root = "nope")))[0]).toEqual({ path: "root", message: "unknown root nope" });
    expect(issuesOf(mutate((d) => d.nodes.root.children.push("a")))[0]).toEqual({ path: "nodes.root", message: "duplicate child a" });
    expect(issuesOf(mutate((d) => (d.nodes.b = { kind: "hole" })))).toEqual([{ path: "nodes.b", message: "is not reachable from the root" }]);
    expect(issuesOf(mutate((d) => (d.clocks.time = { kind: "loop", parent: "time", period: 1 })))[0]).toEqual({
      path: "clocks.time",
      message: "time is a reserved id",
    });
  });

  test("numeric constraints from validateIR", () => {
    expect(issuesOf(mutate((d) => (d.size = [0, 5])))[0]).toEqual({ path: "size", message: "size must be two positive finite numbers" });
    expect(issuesOf(mutate((d) => (d.clocks.l = { kind: "loop", parent: "time", period: 0 })))[0]!.path).toBe("clocks.l");
    expect(issuesOf(mutate((d) => (d.inputs.r = { kind: "range", min: 5, max: 1, initial: 3 })))[0]).toEqual({
      path: "inputs.r",
      message: "min must not exceed max",
    });
  });

  test("clock cycles and bad keys", () => {
    const cycle = mutate((d) => {
      d.clocks.x = { kind: "loop", parent: "y", period: 1 };
      d.clocks.y = { kind: "loop", parent: "x", period: 1 };
    });
    expect(issuesOf(cycle).map((i) => i.message)).toContain("clock parents form a cycle");
    const unsorted = { kind: "keys", clock: "time", keys: [1, 0].map((at) => ({ at, value: 0, ease: { kind: "linear" } })) };
    expect(issuesOf(mutate((d) => (d.bindings.a = { opacity: unsorted })))).toEqual([{ path: "bindings.a.opacity.keys.1", message: "keys must be sorted by at" }]);
    const empty = { kind: "keys", clock: "time", keys: [] };
    expect(issuesOf(mutate((d) => (d.bindings.a = { opacity: empty })))).toEqual([{ path: "bindings.a.opacity", message: "keys must not be empty" }]);
  });

  test("match on a non-choice or with an unknown case", () => {
    const withMatch = (input: unknown, cases: object) =>
      mutate((d) => {
        d.inputs.c = { kind: "choice", values: ["a", "b"], initial: "a", transition: 0, ease: { kind: "linear" } };
        d.inputs.r = { kind: "range", min: 0, max: 1, initial: 0 };
        d.bindings.a = { opacity: { kind: "match", input, cases } };
      });
    expect(issuesOf(withMatch("r", {}))[0]).toEqual({ path: "bindings.a.opacity", message: "match input r is not a choice" });
    expect(issuesOf(withMatch("c", { z: { kind: "const", value: 1 } }))[0]).toEqual({
      path: "bindings.a.opacity.cases.z",
      message: "z is not a value of c",
    });
  });
});

describe("capabilities", () => {
  test("flags for a rich scene", () => {
    expect(capabilities(demo)).toEqual({ animated: true, interactive: true, loops: true, holes: false, images: false });
  });

  test("static scene", () => {
    expect(capabilities(scene({ size: [5, 5] }, (s) => { s.rect("r", { size: [1, 1] }); }))).toEqual({
      animated: false,
      interactive: false,
      loops: false,
      holes: false,
      images: false,
    });
  });

  test("animated needs duration and a time-driven keys binding", () => {
    const build = (duration: number) =>
      scene({ size: [5, 5], duration }, (s) => {
        const c = s.span("c", { duration: 1 });
        s.rect("r", { opacity: keys(c, [0, 0], [1, 1]) });
      });
    expect(capabilities(build(1)).animated).toBe(true);
    expect(capabilities(build(0)).animated).toBe(false);
    const rangeOnly = scene({ size: [5, 5], duration: 3 }, (s) => {
      const r = s.range("r", { min: 0, max: 1 });
      s.rect("x", { opacity: keys(r, [0, 0], [1, 1]) });
    });
    expect(capabilities(rangeOnly)).toMatchObject({ animated: false, interactive: true });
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
});
