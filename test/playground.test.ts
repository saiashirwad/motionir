import { expect, test } from "bun:test";
import { Story } from "effect/ui/testing";
import { load } from "../examples/playground/load.ts";
import { liveProofs } from "../examples/playground/proofs.ts";
import { sourceText } from "../examples/playground/ui/source.ts";
import { Act, Copy } from "../examples/playground/transport.ts";
import { playground } from "../examples/playground/ui/app.ts";
import { Message } from "../examples/playground/ui/message.ts";

const loaded = load("?demo=checkout");
if (loaded.kind !== "ready") throw new Error("checkout is invalid");

const selected = loaded.proofs.findIndex((item) => item.kind === "counterexample");
if (selected < 0) throw new Error("checkout has no counterexample");
const evidence = loaded.proofs[selected]!.kind === "counterexample" ? loaded.proofs[selected]!.evidence : undefined;
if (evidence === undefined) throw new Error("checkout has no counterexample");

test("selecting a proof focuses its nodes, replays it, and closes cleanly", () => {
  const story = Story.start(playground(loaded), {});
  story.send(Message.SelectedProof({ index: selected }));
  expect(story.model.selected).toBe(selected);
  expect(story.model.expanded).toBe(false);
  expect(story.model.focused).toEqual(loaded.proofs[selected]!.nodes);
  expect(story.pending.length).toBe(1);
  story.expectExact(Act.make({ action: { kind: "replay", trace: evidence.trace } })).keepPending(Act);
  story.send(Message.SelectedProof({ index: null }));
  expect(story.model.selected).toBe(null);
  expect(story.model.focused).toEqual([]);
});

test("ticking updates the time and the proofs failing right now", () => {
  const story = Story.start(playground(loaded), {});
  const trace = { time: 1, events: [] };
  story.send(Message.Ticked({ time: 1 }));
  expect(story.model.time).toBe(1);
  expect(story.model.live).toEqual(liveProofs(loaded.scene, loaded.proofs, trace, loaded.duration));
  story.send(Message.Moved({ time: 1, playing: false, events: [] }));
  expect(story.model.playing).toBe(false);
  expect(story.model.events).toEqual([]);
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
  story.expectHas(Act.make({ action: { kind: "choose", input: "screen", value: "paying" } }));
});

test("a value card focuses its source and can copy the path", () => {
  const story = Story.start(playground(loaded), {});
  story.send(Message.FocusedValue({ target: { kind: "property", node: "phone", property: "opacity" } }));
  expect(story.model.target).toEqual({ kind: "property", node: "phone", property: "opacity" });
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
