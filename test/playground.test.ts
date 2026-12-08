import { expect, test } from "bun:test";
import { Story } from "effect/ui/testing";
import { at } from "motionir/query";
import { checkoutChecks } from "../examples/checkout.ts";
import { load } from "../examples/playground/load.ts";
import {
  failingNow,
  liveProofs,
  marksOf,
  proofsOf,
  stepIndex,
  subtree,
  tonesOf,
  visibleProofs,
} from "../examples/playground/proofs.ts";
import { rowCount } from "../examples/playground/timeline.ts";
import { Act, Copy } from "../examples/playground/transport.ts";
import { playground } from "../examples/playground/ui/app.ts";
import { Message } from "../examples/playground/ui/message.ts";
import { sourceText } from "../examples/playground/ui/source.ts";

const loaded = load("?demo=checkout");

const selected = loaded.proofs.findIndex((item) => item.status === "fail");
if (selected < 0) throw new Error("checkout has no failing proof");
const item = loaded.proofs[selected]!;
if (item.status !== "fail" || item.counterexample === undefined)
  throw new Error("checkout has no counterexample");
const found = item.counterexample;

test("loading picks the demo by name and falls back to launch", () => {
  expect(load("?demo=deploy").title).toBe("Deploy · motionir");
  expect(load("?demo=nope").title).toBe(load("").title);
  expect(load("").title).toStartWith("Launch");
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
  expect(
    loaded.proofs.every((proof) => checkoutChecks.includes(proof.check)),
  ).toBe(true);
  expect(proofsOf({ ok: true, proved: true, outcomes: [] })).toEqual([]);
});

test("selecting a proof focuses its nodes, replays its counterexample, and closes cleanly", () => {
  const story = Story.start(playground(loaded), {});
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
  const story = Story.start(playground(loaded), {});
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
  const story = Story.start(playground(loaded), {});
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
  const story = Story.start(playground(loaded), {});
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
  const story = Story.start(playground(loaded), {});
  story.send(Message.SelectedProof({ index: selected }));
  story.keepPending(Act);
  story.send(Message.ToggledFilter({ filter: "passed" }));
  expect(story.model.filter).toBe("passed");
  expect(story.model.selected).toBe(null);
});

test("stepping walks the visible order and wraps", () => {
  const story = Story.start(playground(loaded), {});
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
  const story = Story.start(playground(loaded), {});
  story.send(Message.SelectOpened({ input: "screen" }));
  expect(story.model.openSelect).toBe("screen");
  expect(story.model.query).toBe("");
  story.send(Message.QueriedChoice({ input: "screen", query: "pay" }));
  expect(story.model.query).toBe("pay");
  story.send(Message.PickedChoice({ input: "screen", value: "paying" }));
  expect(story.model.openSelect).toBe(null);
  expect(story.model.query).toBe("");
  story.expectHas(
    Act.make({ action: { kind: "choose", param: "screen", value: "paying" } }),
  );
});

test("moving a range produces a set action", () => {
  const story = Story.start(playground(loaded), {});
  story.send(Message.SetRange({ input: "day", value: 3 }));
  story.expectHas(
    Act.make({ action: { kind: "set", param: "day", value: 3 } }),
  );
});

test("a value card focuses its source and can copy the path", () => {
  const story = Story.start(playground(loaded), {});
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
  const source = sourceText(loaded.sources.phone);
  if (source === null) throw new Error("phone has no source");
  story.expectHas(Copy.make({ text: source }));
  story.keepPending(Copy);
  story.send(Message.ClosedValue());
  expect(story.model.target).toBe(null);
  expect(story.model.focused).toEqual([]);
});

test("focusing a node selects its subtree using slash ids", () => {
  const story = Story.start(playground(loaded), {});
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
