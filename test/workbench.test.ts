import { BunServices } from "@effect/platform-bun";
import { SceneLoader } from "@motionir/effect";
import { expect, test } from "bun:test";
import { Effect, Option, Schema } from "effect";
import { Router } from "effect/ui";
import { Story } from "effect/ui/testing";
import { runChecks } from "motionir/check";
import { at } from "motionir/query";
import { telemetry } from "./fixtures/telemetry.ts";
import { Loaded, loadedOf } from "../workbench/load.ts";
import {
  failingNow,
  liveChecks,
  marksOf,
  checksOf,
  stepIndex,
  subtree,
  tonesOf,
  visibleChecks,
} from "../workbench/checks.ts";
import { rowCount } from "../workbench/timeline.ts";
import { Act, Copy } from "../workbench/transport.ts";
import { WorkbenchRoute } from "../workbench/routes.ts";
import { AppMessage, AppNoDeps } from "../workbench/ui/app.ts";
import { Playground } from "../workbench/ui/playground.ts";
import { Message } from "../workbench/ui/message.ts";
import { sourceText } from "../workbench/ui/source.ts";

const load = (file: string) =>
  Effect.gen(function* () {
    const found = yield* (yield* SceneLoader).load(file, Option.none());

    return loadedOf(
      found.name,
      found,
      runChecks(found.scene, found.checks).outcomes,
    );
  }).pipe(
    Effect.provide(SceneLoader.layer),
    Effect.provide(BunServices.layer),
    Effect.runPromise,
  );

const loaded = await load("test/fixtures/telemetry.ts");

const selected = loaded.checks.findIndex((item) => item.status === "fail");
if (selected < 0) throw new Error("telemetry has no failing check");
const item = loaded.checks[selected]!;
if (item.status !== "fail") throw new Error("telemetry has no failing check");
const found = item.counterexample;

test("loading finds the scene and its checks among the module's exports", async () => {
  expect(loaded.name).toBe("telemetry");
  expect(loaded.scene.ir).toEqual(telemetry.ir);
  expect(loaded.scene.refs).toEqual({});
  expect(loaded.scene.sources.cluster?.file).toBe("test/fixtures/telemetry.ts");
  expect((await load("examples/request-flow.ts")).facts[0]).toEqual([
    "File",
    "examples/request-flow.ts",
  ]);
});

test("a loaded example survives the trip through JSON with working checks", () => {
  const wire = JSON.parse(JSON.stringify(Schema.encodeSync(Loaded)(loaded)));
  const decoded = Schema.decodeUnknownSync(Loaded)(wire);
  expect(decoded).toEqual(loaded);
  const traces = [
    found.trace,
    { time: 0, params: {} },
    { time: loaded.duration / 2, params: found.trace.params },
    { ...found.trace, time: loaded.duration },
  ];
  for (const trace of traces)
    expect(liveChecks(decoded.scene, decoded.checks, trace)).toEqual(
      liveChecks(loaded.scene, loaded.checks, trace),
    );
  expect(
    failingNow(decoded.scene, decoded.checks[selected]!, found.trace),
  ).toBe(true);
  expect(() =>
    Schema.decodeUnknownSync(Loaded)({
      ...wire,
      scene: { ...wire.scene, ir: {} },
    }),
  ).toThrow();
  expect(() =>
    Schema.decodeUnknownSync(Loaded)({
      ...wire,
      checks: [{ ...wire.checks[0], check: { label: "x", holds: {} } }],
    }),
  ).toThrow();
});

test("checks come from the report, failures first, each with its check", () => {
  expect(loaded.checks.length).toBe(telemetry.checks.length);
  const failures = loaded.checks.filter((check) => check.status === "fail");
  expect(failures.length).toBeGreaterThan(0);
  expect(
    loaded.checks
      .slice(0, failures.length)
      .every((check) => check.status === "fail"),
  ).toBe(true);
  expect(loaded.checks.map((check) => check.label).toSorted()).toEqual(
    telemetry.checks.map((check) => check.label).toSorted(),
  );
  expect(checksOf([])).toEqual([]);
});

test("selecting a check focuses its nodes, replays its counterexample, and closes cleanly", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.SelectedCheck({ index: selected }));
  expect(story.model.selected).toBe(selected);
  expect(story.model.expanded).toBe(false);
  expect(story.model.focused).toEqual(item.layers);
  expect(story.pending.length).toBe(1);
  story
    .expectExact(Act.make({ action: { kind: "replay", trace: found.trace } }))
    .keepPending(Act);
  story.send(Message.SelectedCheck({ index: null }));
  expect(story.model.selected).toBe(null);
  expect(story.model.focused).toEqual([]);
});

test("the replayed trace carries params", () => {
  expect(Object.keys(found.trace.params).length).toBeGreaterThan(0);
  const story = Story.start(Playground, { loaded });
  story.send(
    Message.Moved({
      time: found.trace.time,
      playing: false,
      params: found.trace.params,
    }),
  );
  expect(story.model.params).toEqual(found.trace.params);
  expect(story.model.live).toContain(selected);
});

test("ticking updates the time and the checks failing right now", () => {
  const story = Story.start(Playground, { loaded });
  const trace = { time: 1, params: {} };
  story.send(Message.Ticked({ time: 1 }));
  expect(story.model.time).toBe(1);
  expect(story.model.live).toEqual(
    liveChecks(loaded.scene, loaded.checks, trace),
  );
  story.send(Message.Moved({ time: 1, playing: false, params: {} }));
  expect(story.model.playing).toBe(false);
});

test("a check is live only while its trace fails", () => {
  expect(failingNow(loaded.scene, item, found.trace)).toBe(true);
  expect(
    failingNow(loaded.scene, item, {
      time: found.trace.time,
      params: {},
    }),
  ).toBe(false);
  const passing = loaded.checks.find((check) => check.status === "pass")!;
  expect(failingNow(loaded.scene, passing, found.trace)).toBe(false);
});

test("restarting clears the selection and the restart counter advances", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.SelectedCheck({ index: selected }));
  story.keepPending(Act);
  story.send(Message.PressedRestart());
  expect(story.model.selected).toBe(null);
  expect(story.model.expanded).toBe(false);
  expect(story.model.focused).toEqual([]);
  expect(story.model.restarts).toBe(1);
  story.expectHas(Act.make({ action: { kind: "restart" } }));
});

test("filtering drops a selection that no longer matches", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.SelectedCheck({ index: selected }));
  story.keepPending(Act);
  story.send(Message.ToggledFilter({ filter: "passed" }));
  expect(story.model.filter).toBe("passed");
  expect(story.model.selected).toBe(null);
});

test("stepping walks the visible order and wraps", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.Stepped({ by: "previous" }));
  const last = loaded.checks.length - 1;
  expect(story.model.selected).toBe(last);
  story.send(Message.Stepped({ by: "next" }));
  expect(story.model.selected).toBe(0);
  expect(stepIndex([], null, 1)).toBe(-1);
  expect(visibleChecks(loaded.checks, "failed").length).toBe(
    loaded.checks.filter((check) => check.status === "fail").length,
  );
});

test("a searchable choice opens empty, keeps the query, and picks", () => {
  const view = loaded.scene.ir.params.view;
  expect(view?.kind).toBe("choice");
  const story = Story.start(Playground, { loaded });
  story.send(Message.SelectOpened({ input: "view" }));
  expect(story.model.openSelect).toBe("view");
  expect(story.model.query).toBe("");
  story.send(Message.QueriedChoice({ input: "view", query: "err" }));
  expect(story.model.query).toBe("err");
  story.send(Message.PickedChoice({ input: "view", value: "errors" }));
  expect(story.model.openSelect).toBe(null);
  expect(story.model.query).toBe("");
  story.expectHas(
    Act.make({
      action: {
        kind: "choose",
        param: "view",
        value: "errors",
      },
    }),
  );
});

test("moving a range produces a set action", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.SetRange({ input: "threshold", value: 30 }));
  story.expectHas(
    Act.make({ action: { kind: "set", param: "threshold", value: 30 } }),
  );
});

test("a value card focuses its source and can copy the path", () => {
  const story = Story.start(Playground, { loaded });
  story.send(
    Message.FocusedValue({
      target: { kind: "property", node: "cluster", property: "opacity" },
    }),
  );
  expect(story.model.target).toEqual({
    kind: "property",
    node: "cluster",
    property: "opacity",
  });
  expect(story.model.focused).toEqual(["cluster"]);
  story.send(Message.PressedCopyPath());
  const source = sourceText(loaded.scene.sources.cluster);
  if (source === null) throw new Error("cluster has no source");
  story.expectHas(Copy.make({ text: source }));
  story.keepPending(Copy);
  story.send(Message.ClosedValue());
  expect(story.model.target).toBe(null);
  expect(story.model.focused).toEqual([]);
});

test("focusing a node selects its subtree using slash ids", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.FocusedNode({ node: "cluster/alert" }));
  expect(story.model.tab).toBe("properties");
  expect(story.model.focused).toEqual(subtree(loaded.scene, "cluster/alert"));
  expect(story.model.focused).toContain("cluster/alert/hint");
  expect(
    story.model.focused.every(
      (id) => id === "cluster/alert" || id.startsWith("cluster/alert/"),
    ),
  ).toBe(true);
});

test("marks outline the selected check's visible nodes at the replayed trace", () => {
  const selection = { selected, hovered: null, pointed: null, live: [] };
  const marks = marksOf(loaded.scene, loaded.checks, selection, found.trace, 1);
  expect(marks.map((mark) => mark.node).sort()).toEqual(
    [...item.layers]
      .filter((id) => at(loaded.scene, found.trace).visible(id))
      .sort(),
  );
  expect(
    marks.every(
      (mark) => mark.kind === "selected" && mark.tone === item.severity,
    ),
  ).toBe(true);
  expect(tonesOf(loaded.checks).get(item.layers[0]!)).toBe("error");
});

test("timelines list animated clocks and properties", () => {
  expect(rowCount(loaded.scene, "clocks")).toBeGreaterThan(0);
  expect(rowCount(loaded.scene, "properties")).toBeGreaterThan(0);
});

test("picking an example pushes its route and follows the router", () => {
  const route = WorkbenchRoute.Example({ params: { name: "telemetry" } });
  const story = Story.start(AppNoDeps, { route });
  story.loaded("examples", ["telemetry", "architecture"]);
  story.send(AppMessage.OpenedPicker());
  story.send(AppMessage.QueriedPicker({ query: "arc" }));
  expect(story.model.open).toBe(true);
  expect(story.model.query).toBe("arc");
  story.send(AppMessage.PickedExample({ name: "architecture" }));
  expect(story.model.open).toBe(false);
  expect(story.model.query).toBe("");
  const next = WorkbenchRoute.Example({ params: { name: "architecture" } });
  story.expectExact(Router.Push);
  expect(story.pending[0]?.command.args).toMatchObject({ route: next });
  story.resolve(Router.Push, "navigated");
  expect(story.pending.length).toBe(0);
  story.send(AppMessage.ChangedRoute({ route: next }));
  expect(story.model.route).toEqual(next);
  story.send(AppMessage.PickedExample({ name: "architecture" }));
  expect(story.pending.length).toBe(0);
});

test("routes parse examples, redirect the index and catch the rest", () => {
  expect(WorkbenchRoute.parse("/solar")).toEqual(
    Option.some(WorkbenchRoute.Example({ params: { name: "solar" } })),
  );
  expect(WorkbenchRoute.parse("/")).toEqual(
    Option.some(WorkbenchRoute.Example({ params: { name: "request-flow" } })),
  );
  expect(
    Option.map(WorkbenchRoute.parse("/a/b"), (route) => route._tag),
  ).toEqual(Option.some("NotFound"));
  expect(
    WorkbenchRoute.printPath(
      WorkbenchRoute.Example({ params: { name: "solar" } }),
    ),
  ).toBe("/solar");
});
