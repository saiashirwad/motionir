import { BunServices } from "@effect/platform-bun";
import { SceneLoader } from "@motionir/effect";
import { expect, test } from "bun:test";
import { Effect, Option, Schema } from "effect";
import { Router } from "effect/ui";
import { Story } from "effect/ui/testing";
import { prove } from "motionir/prove";
import { at } from "motionir/query";
import { checkout, checkoutChecks } from "./fixtures/checkout.ts";
import { Loaded, loadedOf } from "../workbench/load.ts";
import {
  failingNow,
  liveProofs,
  marksOf,
  proofsOf,
  stepIndex,
  subtree,
  tonesOf,
  visibleProofs,
} from "../workbench/proofs.ts";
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
      prove(found.scene, found.checks).outcomes,
    );
  }).pipe(
    Effect.provide(SceneLoader.layer),
    Effect.provide(BunServices.layer),
    Effect.runPromise,
  );

const loaded = await load("test/fixtures/checkout.ts");

const selected = loaded.proofs.findIndex((item) => item.status === "fail");
if (selected < 0) throw new Error("checkout has no failing proof");
const item = loaded.proofs[selected]!;
if (item.status !== "fail") throw new Error("checkout has no failing proof");
const found = item.counterexample;

test("loading finds the scene and its checks among the module's exports", async () => {
  expect(loaded.name).toBe("checkout");
  expect(loaded.scene.ir).toEqual(checkout.ir);
  expect(loaded.scene.refs).toEqual({});
  expect(loaded.scene.sources.phone?.file).toBe("test/fixtures/checkout.ts");
  expect((await load("examples/request-flow.ts")).facts[0]).toEqual([
    "File",
    "examples/request-flow.ts",
  ]);
});

test("a loaded example survives the trip through JSON with working proofs", () => {
  const wire = JSON.parse(JSON.stringify(Schema.encodeSync(Loaded)(loaded)));
  const decoded = Schema.decodeUnknownSync(Loaded)(wire);
  expect(decoded).toEqual(loaded);
  const traces = [
    found.trace,
    { time: 0, params: {}, events: [] },
    { time: loaded.duration / 2, params: found.trace.params, events: [] },
    { ...found.trace, time: loaded.duration },
  ];
  for (const trace of traces)
    expect(liveProofs(decoded.scene, decoded.proofs, trace)).toEqual(
      liveProofs(loaded.scene, loaded.proofs, trace),
    );
  expect(
    failingNow(decoded.scene, decoded.proofs[selected]!, found.trace),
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
      proofs: [{ ...wire.proofs[0], check: { label: "x", holds: {} } }],
    }),
  ).toThrow();
});

test("proofs come from the report, failures first, each with its check", () => {
  expect(loaded.proofs.length).toBe(checkoutChecks.length);
  const failures = loaded.proofs.filter((proof) => proof.status === "fail");
  expect(failures.length).toBeGreaterThan(0);
  expect(
    loaded.proofs
      .slice(0, failures.length)
      .every((proof) => proof.status === "fail"),
  ).toBe(true);
  expect(loaded.proofs.map((proof) => proof.label).toSorted()).toEqual(
    checkoutChecks.map((check) => check.label).toSorted(),
  );
  expect(proofsOf([])).toEqual([]);
});

test("selecting a proof focuses its nodes, replays its counterexample, and closes cleanly", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.SelectedProof({ index: selected }));
  expect(story.model.selected).toBe(selected);
  expect(story.model.expanded).toBe(false);
  expect(story.model.focused).toEqual(item.layers);
  expect(story.pending.length).toBe(1);
  story
    .expectExact(Act.make({ action: { kind: "replay", trace: found.trace } }))
    .keepPending(Act);
  story.send(Message.SelectedProof({ index: null }));
  expect(story.model.selected).toBe(null);
  expect(story.model.focused).toEqual([]);
});

test("the replayed trace carries settled params and events", () => {
  expect(
    Object.keys(found.trace.params).length + found.trace.events.length,
  ).toBeGreaterThan(0);
  const story = Story.start(Playground, { loaded });
  story.send(
    Message.Moved({
      time: found.trace.time,
      playing: false,
      params: found.trace.params,
      events: found.trace.events,
    }),
  );
  expect(story.model.params).toEqual(found.trace.params);
  expect(story.model.events).toEqual(found.trace.events);
  expect(story.model.live).toContain(selected);
});

test("ticking updates the time and the proofs failing right now", () => {
  const story = Story.start(Playground, { loaded });
  const trace = { time: 1, params: {}, events: [] };
  story.send(Message.Ticked({ time: 1 }));
  expect(story.model.time).toBe(1);
  expect(story.model.live).toEqual(
    liveProofs(loaded.scene, loaded.proofs, trace),
  );
  story.send(
    Message.Moved({ time: 1, playing: false, params: {}, events: [] }),
  );
  expect(story.model.playing).toBe(false);
  expect(story.model.events).toEqual([]);
});

test("a proof is live only while its trace fails", () => {
  expect(failingNow(loaded.scene, item, found.trace)).toBe(true);
  expect(
    failingNow(loaded.scene, item, {
      time: found.trace.time,
      params: {},
      events: [],
    }),
  ).toBe(false);
  const passing = loaded.proofs.find((proof) => proof.status === "pass")!;
  expect(failingNow(loaded.scene, passing, found.trace)).toBe(false);
});

test("restarting clears the selection and the restart counter advances", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.SelectedProof({ index: selected }));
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
  story.send(Message.SelectedProof({ index: selected }));
  story.keepPending(Act);
  story.send(Message.ToggledFilter({ filter: "passed" }));
  expect(story.model.filter).toBe("passed");
  expect(story.model.selected).toBe(null);
});

test("stepping walks the visible order and wraps", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.Stepped({ by: "previous" }));
  const last = loaded.proofs.length - 1;
  expect(story.model.selected).toBe(last);
  story.send(Message.Stepped({ by: "next" }));
  expect(story.model.selected).toBe(0);
  expect(stepIndex([], null, 1)).toBe(-1);
  expect(visibleProofs(loaded.proofs, "failed").length).toBe(
    loaded.proofs.filter((proof) => proof.status === "fail").length,
  );
});

test("a searchable choice opens empty, keeps the query, and picks", () => {
  const screen = loaded.scene.ir.params.screen;
  expect(screen?.kind).toBe("choice");
  const story = Story.start(Playground, { loaded });
  story.send(Message.SelectOpened({ input: "screen" }));
  expect(story.model.openSelect).toBe("screen");
  expect(story.model.query).toBe("");
  story.send(Message.QueriedChoice({ input: "screen", query: "pay" }));
  expect(story.model.query).toBe("pay");
  story.send(Message.PickedChoice({ input: "screen", value: "paying" }));
  expect(story.model.openSelect).toBe(null);
  expect(story.model.query).toBe("");
  story.expectHas(
    Act.make({
      action: {
        kind: "choose",
        param: "screen",
        value: "paying",
        transition: screen?.kind === "choice" ? screen.transition : -1,
      },
    }),
  );
});

test("moving a range produces a set action", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.SetRange({ input: "day", value: 3 }));
  story.expectHas(
    Act.make({ action: { kind: "set", param: "day", value: 3 } }),
  );
});

test("a value card focuses its source and can copy the path", () => {
  const story = Story.start(Playground, { loaded });
  story.send(
    Message.FocusedValue({
      target: { kind: "property", node: "phone", property: "opacity" },
    }),
  );
  expect(story.model.target).toEqual({
    kind: "property",
    node: "phone",
    property: "opacity",
  });
  expect(story.model.focused).toEqual(["phone"]);
  story.send(Message.PressedCopyPath());
  const source = sourceText(loaded.scene.sources.phone);
  if (source === null) throw new Error("phone has no source");
  story.expectHas(Copy.make({ text: source }));
  story.keepPending(Copy);
  story.send(Message.ClosedValue());
  expect(story.model.target).toBe(null);
  expect(story.model.focused).toEqual([]);
});

test("focusing a node selects its subtree using slash ids", () => {
  const story = Story.start(Playground, { loaded });
  story.send(Message.FocusedNode({ node: "phone/declined" }));
  expect(story.model.tab).toBe("properties");
  expect(story.model.focused).toEqual(subtree(loaded.scene, "phone/declined"));
  expect(story.model.focused).toContain("phone/declined/hint");
  expect(
    story.model.focused.every(
      (id) => id === "phone/declined" || id.startsWith("phone/declined/"),
    ),
  ).toBe(true);
});

test("marks outline the selected proof's visible nodes at the replayed trace", () => {
  const selection = { selected, hovered: null, pointed: null, live: [] };
  const marks = marksOf(loaded.scene, loaded.proofs, selection, found.trace, 1);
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
  expect(tonesOf(loaded.proofs).get(item.layers[0]!)).toBe("error");
});

test("timelines list animated clocks and properties", () => {
  expect(rowCount(loaded.scene, "clocks")).toBeGreaterThan(0);
  expect(rowCount(loaded.scene, "properties")).toBeGreaterThan(0);
});

test("picking an example pushes its route and follows the router", () => {
  const route = WorkbenchRoute.Example({ params: { name: "checkout" } });
  const story = Story.start(AppNoDeps, { route });
  story.loaded("examples", ["checkout", "launch"]);
  story.send(AppMessage.OpenedPicker());
  story.send(AppMessage.QueriedPicker({ query: "lau" }));
  expect(story.model.open).toBe(true);
  expect(story.model.query).toBe("lau");
  story.send(AppMessage.PickedExample({ name: "launch" }));
  expect(story.model.open).toBe(false);
  expect(story.model.query).toBe("");
  const next = WorkbenchRoute.Example({ params: { name: "launch" } });
  story.expectExact(Router.Push);
  expect(story.pending[0]?.command.args).toMatchObject({ route: next });
  story.resolve(Router.Push, "navigated");
  expect(story.pending.length).toBe(0);
  story.send(AppMessage.ChangedRoute({ route: next }));
  expect(story.model.route).toEqual(next);
  story.send(AppMessage.PickedExample({ name: "launch" }));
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
