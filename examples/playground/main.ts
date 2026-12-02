import { play } from "../../src/canvas.ts";
import { inputValue } from "../../src/evaluate.ts";
import type { Diagnostic, Outcome, Severity } from "../../src/lint.ts";
import type { Event, Id, Subject, Trace } from "../../src/model.ts";
import type { Interval } from "../../src/prove.ts";
import { boundsAt, opacityAt } from "../../src/space.ts";
import { inputsOf } from "../../src/tables.ts";
import { createTimeline, type Palette, type Timeline } from "../../src/timeline.ts";
import { validate } from "../../src/validate.ts";
import { demos } from "../demos.ts";

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: Array<Node | string>) => {
  const made = document.createElement(tag);
  made.className = className;
  made.append(...children);
  return made;
};

const chosen = new URLSearchParams(location.search).get("demo") ?? "launch";
const demo = demos[chosen] ?? demos.launch!;
document.title = `${demo.title} · motionir`;

const result = validate(demo.motion);
if (result.kind === "invalid") {
  byId("proofs-list").replaceChildren(
    ...result.diagnostics.map((d) => element("li", "proof-row error", element("span", "proof-name", element("span", "dot"), element("span", "label", `${d.rule}: ${d.message}`)))),
  );
  throw new Error("invalid scene");
}
const scene = result.motion;
const duration = scene.kind === "still" ? 0 : scene.duration;

const seconds = (t: number) => `${t.toFixed(2)}s`;
const span = ({ from, to }: Interval) => (Math.abs(to - from) < 1e-6 ? `at ${seconds(from)}` : `${from.toFixed(2)}–${to.toFixed(2)}s`);
const describe = (subject: Subject) =>
  subject.kind === "property" ? `${subject.node}.${subject.property}`
  : subject.kind === "node" ? subject.node
  : subject.kind === "choice" ? `${subject.input} = ${subject.value}`
  : subject.kind === "clock" ? subject.clock
  : subject.kind === "input" ? subject.input
  : "motion";

type Counterexample = Extract<Diagnostic["evidence"], { kind: "counterexample" }>;
type TabName = "proofs" | "clocks" | "properties";
type ProofFilter = "all" | "failed" | "passed";

type ProofItem =
  | {
      readonly kind: "counterexample";
      readonly label: string;
      readonly rule: string;
      readonly severity: Severity;
      readonly message: string;
      readonly data: unknown;
      readonly nodes: ReadonlyArray<Id>;
      readonly evidence: Counterexample;
    }
  | {
      readonly kind: "static";
      readonly label: string;
      readonly rule: string;
      readonly severity: Severity;
      readonly message: string;
      readonly options: unknown;
      readonly data: unknown;
      readonly nodes: ReadonlyArray<Id>;
      readonly related: ReadonlyArray<Subject>;
    }
  | {
      readonly kind: "pass";
      readonly label: string;
      readonly rule: string;
      readonly options: unknown;
      readonly nodes: ReadonlyArray<Id>;
    };

const nodesOf = (diagnostic: Diagnostic): ReadonlyArray<Id> =>
  [diagnostic.at, ...diagnostic.related].flatMap((subject) => (subject.kind === "node" || subject.kind === "property" ? [subject.node] : []));

const optionNodes = (value: unknown): ReadonlyArray<Id> => {
  if (typeof value === "string") return Object.hasOwn(scene.nodes, value) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(optionNodes);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(optionNodes);
  return [];
};

const primitives = (value: unknown) =>
  typeof value === "object" && value !== null ? Object.entries(value).filter(([, entry]) => typeof entry === "number" || typeof entry === "string") : [];

const proofsOf = (outcome: Outcome): ReadonlyArray<ProofItem> => {
  if (outcome.diagnostics.length === 0) {
    return [{ kind: "pass", label: outcome.label, rule: outcome.rule, options: outcome.options, nodes: [...new Set(optionNodes(outcome.options))] }];
  }
  const base = { label: outcome.label, rule: outcome.rule, severity: outcome.severity };
  const counterexamples = outcome.diagnostics.flatMap((diagnostic): ProofItem[] =>
    diagnostic.evidence.kind === "counterexample"
      ? [{ ...base, kind: "counterexample", message: diagnostic.message, data: diagnostic.data, nodes: [...new Set(nodesOf(diagnostic))], evidence: diagnostic.evidence }]
      : [],
  );
  const statics = outcome.diagnostics.filter((diagnostic) => diagnostic.evidence.kind === "static");
  const first = statics[0];
  if (first === undefined) return counterexamples;
  return [
    ...counterexamples,
    {
      ...base,
      kind: "static",
      message: statics.length > 1 ? `${first.message} (+${statics.length - 1} more)` : first.message,
      options: outcome.options,
      data: first.data,
      nodes: [...new Set(statics.flatMap(nodesOf))],
      related: first.related,
    },
  ];
};

const severityRank = (item: ProofItem) => (item.kind === "pass" ? 2 : item.severity === "warning" ? 1 : 0);

const mainElement = document.querySelector("main")!;
const viewport = document.querySelector<HTMLElement>(".viewport")!;
const stage = byId<HTMLCanvasElement>("stage");
const overlay = byId<HTMLCanvasElement>("overlay");
const timeElement = byId("time");
const toggle = byId<HTMLButtonElement>("toggle");
const detail = byId("detail");
const proofsSplit = byId("proofs-split");
const proofsList = byId("proofs-list");
const proofsTicks = byId("proofs-ticks");
const proofsHead = byId("proofs-head");
const proofsPlayhead = byId("proofs-playhead");
const proofsControls = byId("proofs-controls");
const clocksScroller = byId("clocks-scroller");
const clocksSpacer = byId("clocks-spacer");
const propertiesScroller = byId("properties-scroller");
const propertiesSpacer = byId("properties-spacer");

const pauseIcon = `<svg class="solid" viewBox="0 0 16 16"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>`;
const playIcon = `<svg class="solid" viewBox="0 0 16 16"><path d="M5 3.5v9a.5.5 0 0 0 .77.42l7-4.5a.5.5 0 0 0 0-.84l-7-4.5A.5.5 0 0 0 5 3.5z"/></svg>`;
const closeIcon = `<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;
const chevronIcon = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5L8 10l3.5-3.5"/></svg>`;
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const palette: Palette = {
  text: token("--text"),
  muted: token("--muted"),
  faint: token("--selected"),
  grid: token("--border"),
  stripe: token("--stripe"),
  accent: token("--accent"),
  second: token("--second"),
  danger: token("--danger"),
  font: token("--mono"),
};

const clocksTimeline: Timeline = createTimeline(
  byId<HTMLCanvasElement>("clocks-ruler"),
  byId<HTMLCanvasElement>("clocks-rows"),
  scene,
  "clocks",
  palette,
  clocksScroller.clientWidth,
  clocksScroller.clientHeight,
);
const propertiesTimeline: Timeline = createTimeline(
  byId<HTMLCanvasElement>("properties-ruler"),
  byId<HTMLCanvasElement>("properties-rows"),
  scene,
  "properties",
  palette,
  propertiesScroller.clientWidth,
  propertiesScroller.clientHeight,
);

clocksSpacer.style.height = `${clocksTimeline.height}px`;
propertiesSpacer.style.height = `${propertiesTimeline.height}px`;
byId("clocks-count").textContent = String(clocksTimeline.count);
byId("properties-count").textContent = String(propertiesTimeline.count);

let activeTab: TabName = "proofs";
let proofFilter: ProofFilter = "all";
let allProofs: ReadonlyArray<ProofItem> = demo.audit(scene).flatMap(proofsOf).toSorted((a, b) => severityRank(a) - severityRank(b));
let visibleProofs: ReadonlyArray<ProofItem> = allProofs;
let proofRows: ReadonlyArray<HTMLLIElement> = [];
let selectedProof: ProofItem | undefined;
let hoveredProof: ProofItem | undefined;
let pointed: Id | undefined;
let live = new Set<ProofItem>();
const sync: Array<(trace: Trace) => void> = [];
let shownEvents: ReadonlyArray<Event> | undefined;

const failingNow = (item: ProofItem, trace: Trace) => {
  if (item.kind !== "counterexample") return false;
  const { evidence } = item;
  const conditions = evidence.trace.events.every((event) => {
    const current = inputValue(scene, event.input, trace);
    return typeof current === "number" ? Math.abs(current - Number(event.value)) < 1e-6 : current === event.value;
  });
  if (!conditions) return false;
  const t = Math.min(trace.time, duration);
  return evidence.during.some((interval) => t >= interval.from && t <= interval.to);
};

const drawOverlay = (trace: Trace) => {
  const ratio = devicePixelRatio;
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (width <= 0 || height <= 0) return;
  if (overlay.width !== Math.round(width * ratio) || overlay.height !== Math.round(height * ratio)) {
    overlay.width = Math.round(width * ratio);
    overlay.height = Math.round(height * ratio);
  }
  const context = overlay.getContext("2d")!;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const unit = width / scene.size[0];
  const marks = new Map<Id, "selected" | "hovered" | "live">();
  const tones = new Map<Id, "error" | "warning" | "pass">();
  for (const item of allProofs) {
    const tone = item.kind === "pass" ? "pass" : item.severity;
    for (const node of item.nodes) {
      const prev = tones.get(node);
      if (prev === "error") continue;
      if (prev === "warning" && tone === "pass") continue;
      tones.set(node, tone);
    }
  }
  if (selectedProof === undefined) for (const item of live) for (const node of item.nodes) marks.set(node, "live");
  if (hoveredProof !== undefined) for (const node of hoveredProof.nodes) marks.set(node, "hovered");
  if (selectedProof !== undefined) for (const node of selectedProof.nodes) marks.set(node, "selected");
  if (pointed !== undefined) marks.set(pointed, "hovered");
  const selectedTone = selectedProof === undefined ? undefined : selectedProof.kind === "pass" ? "pass" : selectedProof.severity;
  context.font = `500 11px ${token("--mono")}`;
  for (const [node, mark] of marks) {
    const box = boundsAt(scene, node, trace);
    if (box === undefined || opacityAt(scene, node, trace) <= 0) continue;
    const [x, y] = [box.min[0] * unit, box.min[1] * unit];
    const [w, h] = [(box.max[0] - box.min[0]) * unit, (box.max[1] - box.min[1]) * unit];
    const tone = mark === "selected" ? selectedTone : tones.get(node);
    const color =
      mark === "hovered" ? token("--accent")
      : tone === "warning" ? token("--second")
      : tone === "pass" ? token("--success")
      : token("--danger");
    context.strokeStyle = color;
    context.lineWidth = mark === "selected" ? 1.5 : 1;
    context.setLineDash(mark === "live" ? [4, 3] : []);
    context.strokeRect(x + 0.5, y + 0.5, w, h);
    if (mark === "live") continue;
    const tag = context.measureText(node).width + 10;
    context.fillStyle = color;
    context.fillRect(x, y - 18, tag, 18);
    context.fillStyle = "#fff";
    context.fillText(node, x + 5, y - 6);
  }
};

const syncPlayhead = (trace: Trace) => {
  const pct = duration <= 0 ? "0%" : `${((Math.min(Math.max(trace.time, 0), duration) / duration) * 100).toFixed(4)}%`;
  const over = trace.time > duration;
  proofsPlayhead.style.left = pct;
  proofsHead.style.left = pct;
  proofsPlayhead.classList.toggle("over", over);
  proofsHead.classList.toggle("over", over);
};

const fitStage = () => {
  const rect = mainElement.getBoundingClientRect();
  const availW = Math.max(120, rect.width - 40);
  const availH = Math.max(120, rect.height - 40);
  const ratio = Math.min(1, availW / scene.size[0], availH / scene.size[1]);
  viewport.style.width = `${Math.floor(scene.size[0] * ratio)}px`;
  viewport.style.height = `${Math.floor(scene.size[1] * ratio)}px`;
};

fitStage();

const syncLive = (trace: Trace) => {
  const now = new Set(allProofs.filter((item) => failingNow(item, trace)));
  proofRows.forEach((row, index) => row.classList.toggle("now", now.has(visibleProofs[index]!)));
  live = now;
};

const player = play(stage, scene, (trace) => {
  timeElement.textContent = seconds(trace.time);
  for (const update of sync) update(trace);
  if (activeTab === "proofs") {
    syncPlayhead(trace);
    syncLive(trace);
  } else if (activeTab === "clocks") {
    clocksTimeline.draw(trace);
  } else {
    propertiesTimeline.draw(trace);
  }
  drawOverlay(trace);
  if (trace.events !== shownEvents) {
    shownEvents = trace.events;
    byId("events").replaceChildren(
      ...(trace.events.length === 0
        ? [element("li", "empty", "None yet")]
        : trace.events
            .toReversed()
            .map((event) => element("li", "event", element("span", "", seconds(Math.max(0, event.at))), element("span", "", `${event.input} → ${event.value}`)))),
    );
  }
});

const showToggle = () => {
  toggle.innerHTML = player.paused() ? playIcon : pauseIcon;
  toggle.setAttribute("aria-label", player.paused() ? "Play" : "Pause");
};
showToggle();
toggle.addEventListener("click", () => {
  if (player.paused()) player.resume();
  else player.pause();
  showToggle();
});
byId("restart").addEventListener("click", () => {
  player.restart();
  clocksTimeline.reset();
  propertiesTimeline.reset();
  select(undefined);
  showToggle();
});

const inputsContainer = byId("inputs");
const inputEntries = Object.entries(inputsOf(scene));
byId("inputs-section").hidden = inputEntries.length === 0;
for (const [id, input] of inputEntries) {
  const controlId = `input-${id}`;
  const label = element("label", "", id);
  label.htmlFor = controlId;
  const row = element("div", "control", label);
  if (input.kind === "choice") {
    const selectInput = element(
      "select",
      "choice",
      ...Object.keys(input.values).map((value) => {
        const option = element("option", "", value);
        option.value = value;
        return option;
      }),
    );
    selectInput.id = controlId;
    selectInput.addEventListener("change", () => player.choose(id, selectInput.value));
    const wrap = element("div", "select-wrap", selectInput);
    wrap.insertAdjacentHTML("beforeend", chevronIcon);
    row.append(wrap);
    sync.push((trace) => {
      const current = String(inputValue(scene, id, trace));
      if (selectInput.value !== current) selectInput.value = current;
    });
  } else {
    const slider = Object.assign(document.createElement("input"), { id: controlId, type: "range", min: String(input.min), max: String(input.max), step: "0.01" });
    const output = element("output", "");
    slider.addEventListener("input", () => player.set(id, Number(slider.value)));
    row.append(element("div", "slider", slider, output));
    sync.push((trace) => {
      const current = Number(inputValue(scene, id, trace));
      output.textContent = current.toFixed(2);
      if (document.activeElement !== slider) slider.value = String(current);
    });
  }
  inputsContainer.append(row);
}

const renderTicks = () => {
  const nodes: HTMLElement[] = [];
  if (duration <= 0) {
    const label = element("span", "tick-label first", "0s");
    label.style.left = "0%";
    const mark = element("span", "tick-mark");
    mark.style.left = "0%";
    nodes.push(mark, label);
    proofsTicks.replaceChildren(...nodes);
    return;
  }
  const minor = duration <= 2 ? 0.25 : 0.5;
  const major = duration <= 4 ? 0.5 : duration <= 12 ? 1 : 2;
  for (let t = 0; t <= duration + 1e-9; t += minor) {
    const pct = `${((Math.min(t, duration) / duration) * 100).toFixed(4)}%`;
    const mark = element("span", "tick-mark");
    mark.style.left = pct;
    nodes.push(mark);
    const isMajor = t === 0 || Math.abs(t / major - Math.round(t / major)) < 1e-6;
    const isEnd = Math.abs(t - duration) < 1e-6;
    if (isMajor && (isEnd || duration - t >= major * 0.35)) {
      const label = element("span", `tick-label${t === 0 ? " first" : isEnd ? " last" : ""}`, `${Number(t.toFixed(2))}s`);
      label.style.left = pct;
      nodes.push(label);
    }
  }
  if (Math.abs(duration / major - Math.round(duration / major)) >= 1e-6) {
    const label = element("span", "tick-label last", `${Number(duration.toFixed(2))}s`);
    label.style.left = "100%";
    nodes.push(label);
  }
  proofsTicks.replaceChildren(...nodes);
};

const field = (name: string, ...values: Array<Node | string>) => [element("dt", "", name), element("dd", "", ...values)];

const action = (label: string, run: () => void, hover?: Id) => {
  const button = element("button", "value", label);
  button.addEventListener("click", run);
  if (hover !== undefined) {
    button.addEventListener("pointerenter", () => {
      pointed = hover;
      drawOverlay(player.trace());
    });
    button.addEventListener("pointerleave", () => {
      pointed = undefined;
      drawOverlay(player.trace());
    });
  }
  return button;
};

const switchTab = (tab: TabName) => {
  activeTab = tab;
  for (const button of document.querySelectorAll<HTMLButtonElement>(".tab")) {
    button.setAttribute("aria-selected", String(button.dataset.tab === tab));
  }
  for (const panel of document.querySelectorAll<HTMLElement>(".tab-panel")) {
    panel.hidden = panel.dataset.panel !== tab;
  }
  proofsControls.hidden = tab !== "proofs";
  const trace = player.trace();
  if (tab === "clocks") {
    clocksTimeline.resize(clocksScroller.clientWidth, clocksScroller.clientHeight);
    clocksTimeline.scroll(clocksScroller.scrollTop);
    clocksTimeline.draw(trace);
  } else if (tab === "properties") {
    propertiesTimeline.resize(propertiesScroller.clientWidth, propertiesScroller.clientHeight);
    propertiesTimeline.scroll(propertiesScroller.scrollTop);
    propertiesTimeline.draw(trace);
  } else {
    syncPlayhead(trace);
  }
};

const subtree = (id: Id): ReadonlySet<Id> => {
  const ids = new Set<Id>();
  const visit = (current: Id) => {
    if (ids.has(current)) return;
    ids.add(current);
    const found = scene.nodes[current];
    if (found?.kind === "group") found.children.forEach(visit);
  };
  visit(id);
  return ids;
};

const focusNode = (node: Id) => {
  switchTab("properties");
  const top = propertiesTimeline.focus(subtree(node));
  propertiesTimeline.draw(player.trace());
  if (top !== undefined) propertiesScroller.scrollTo({ top: Math.max(0, top - 48), behavior: "smooth" });
};

const renderDetail = (item: ProofItem | undefined) => {
  detail.hidden = item === undefined;
  proofsSplit.classList.toggle("has-detail", item !== undefined);
  if (item === undefined) return;
  const copy = element("button", "", "Copy");
  copy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(JSON.stringify(item, null, 2));
    copy.textContent = "Copied";
    setTimeout(() => (copy.textContent = "Copy"), 1200);
  });
  const close = element("button", "icon", "");
  close.innerHTML = closeIcon;
  close.setAttribute("aria-label", "Close detail");
  close.addEventListener("click", () => select(undefined));
  const buttons: HTMLElement[] = [copy, close];
  const fields: HTMLElement[] = [];
  if (item.kind === "counterexample") {
    const { evidence } = item;
    const replay = element("button", "primary", "Replay");
    replay.addEventListener("click", () => {
      player.replay(evidence.trace);
      showToggle();
    });
    buttons.unshift(replay);
    fields.push(
      ...field(
        "Fails",
        ...evidence.during.map((interval) =>
          action(span(interval), () => {
            player.replay({ time: interval.from + (interval.to - interval.from) / 2, events: evidence.trace.events });
            showToggle();
          }),
        ),
      ),
    );
    if (evidence.trace.events.length > 0) {
      fields.push(
        ...field(
          "When",
          ...evidence.trace.events.map((event) =>
            action(`${event.input} = ${event.value}`, () => (event.kind === "choose" ? player.choose(event.input, event.value) : player.set(event.input, event.value))),
          ),
        ),
      );
    }
    const data = primitives(item.data);
    if (data.length > 0) fields.push(...field("Data", ...data.map(([key, value]) => element("span", "value", `${key} ${typeof value === "number" ? Number(value.toFixed(3)) : value}`))));
  } else if (item.kind === "static") {
    fields.push(...field("Message", element("span", "value", item.message)));
    fields.push(...field("Rule", element("span", "value", item.rule)));
    const settings = primitives(item.options);
    if (settings.length > 0) fields.push(...field("Options", ...settings.map(([key, value]) => element("span", "value", `${key} ${value}`))));
    const states = item.related.filter((subject) => subject.kind === "choice");
    if (states.length > 0) {
      fields.push(...field("When", ...states.map((subject) => action(describe(subject), () => subject.kind === "choice" && player.choose(subject.input, subject.value)))));
    }
    const data = primitives(item.data);
    if (data.length > 0) fields.push(...field("Data", ...data.map(([key, value]) => element("span", "value", `${key} ${typeof value === "number" ? Number(value.toFixed(3)) : value}`))));
  } else {
    fields.push(...field("Status", element("span", "value ok", "Holds across all scenarios")));
    fields.push(...field("Rule", element("span", "value", item.rule)));
    const settings = primitives(item.options);
    if (settings.length > 0) fields.push(...field("Options", ...settings.map(([key, value]) => element("span", "value", `${key} ${value}`))));
  }
  if (item.nodes.length > 0) {
    const limit = 8;
    const nodeButton = (node: Id) => action(node, () => focusNode(node), node);
    const initial = item.nodes.slice(0, limit).map(nodeButton);
    if (item.nodes.length > limit) {
      const more = element("button", "value more", `+${item.nodes.length - limit} more`);
      more.addEventListener("click", () => more.replaceWith(...item.nodes.slice(limit).map(nodeButton)));
      initial.push(more);
    }
    fields.push(...field("Nodes", ...initial));
  }
  detail.replaceChildren(
    element("div", "detail-head", element("h3", "", item.label), element("div", "actions", ...buttons)),
    element("dl", "", ...fields),
  );
};

const updateSelectionUI = () => {
  const index = selectedProof === undefined ? -1 : visibleProofs.indexOf(selectedProof);
  proofRows.forEach((row, i) => row.classList.toggle("selected", i === index));
  byId("position").textContent = visibleProofs.length === 0 ? "" : `${index < 0 ? "–" : index + 1} / ${visibleProofs.length}`;
};

const select = (item: ProofItem | undefined) => {
  selectedProof = item;
  updateSelectionUI();
  renderDetail(item);
  propertiesTimeline.focus(new Set(item?.nodes ?? []));
  if (activeTab === "properties") propertiesTimeline.draw(player.trace());
  const index = item === undefined ? -1 : visibleProofs.indexOf(item);
  if (index >= 0) proofRows[index]?.scrollIntoView({ block: "nearest" });
  if (item?.kind === "counterexample") {
    player.replay(item.evidence.trace);
    showToggle();
  } else if (item?.kind === "static") {
    for (const subject of item.related) if (subject.kind === "choice") player.choose(subject.input, subject.value);
  }
  drawOverlay(player.trace());
};

const renderProofList = () => {
  visibleProofs =
    proofFilter === "all" ? allProofs
    : proofFilter === "failed" ? allProofs.filter((item) => item.kind !== "pass")
    : allProofs.filter((item) => item.kind === "pass");
  proofRows = visibleProofs.map((item) => {
    const tone = item.kind === "pass" ? "pass" : item.severity;
    const track = element("div", "track-rail");
    if (item.kind === "counterexample") {
      for (const interval of item.evidence.during) {
        const left = duration <= 0 ? 0 : (Math.max(0, interval.from) / duration) * 100;
        const right = duration <= 0 ? 0 : (Math.min(duration, interval.to) / duration) * 100;
        const band = element("span", "band");
        band.style.left = `${left.toFixed(4)}%`;
        band.style.width = `${Math.max(0, right - left).toFixed(4)}%`;
        track.append(band);
      }
    } else if (item.kind === "pass") {
      track.append(element("span", "pass-rail"));
    } else {
      track.append(element("span", "static-msg", item.message));
    }
    const row = element(
      "li",
      `proof-row ${tone}${item === selectedProof ? " selected" : ""}`,
      element("span", "proof-name", element("span", "dot"), element("span", "label", item.label)),
      element("div", "proof-col-track", track),
      element("span", "proof-col-rule badge", item.rule),
    );
    row.addEventListener("click", () => select(selectedProof === item ? undefined : item));
    row.addEventListener("pointerenter", () => {
      hoveredProof = item;
      drawOverlay(player.trace());
    });
    row.addEventListener("pointerleave", () => {
      hoveredProof = undefined;
      drawOverlay(player.trace());
    });
    return row;
  });
  proofsList.replaceChildren(...(proofRows.length === 0 ? [element("li", "empty", "No proofs")] : proofRows));
  syncLive(player.trace());
  updateSelectionUI();
};

const step = (by: number) => {
  if (visibleProofs.length === 0) return;
  const current = selectedProof === undefined ? -1 : visibleProofs.indexOf(selectedProof);
  const next = current < 0 ? (by > 0 ? 0 : visibleProofs.length - 1) : (current + by + visibleProofs.length) % visibleProofs.length;
  select(visibleProofs[next]);
};

byId("previous").addEventListener("click", () => step(-1));
byId("next").addEventListener("click", () => step(1));

for (const button of document.querySelectorAll<HTMLButtonElement>(".tab")) {
  button.addEventListener("click", () => switchTab(button.dataset.tab as TabName));
}

for (const pill of document.querySelectorAll<HTMLButtonElement>("#proof-filters .pill")) {
  pill.addEventListener("click", () => {
    proofFilter = pill.dataset.filter as ProofFilter;
    for (const each of document.querySelectorAll<HTMLButtonElement>("#proof-filters .pill")) {
      each.setAttribute("aria-pressed", String(each === pill));
    }
    if (selectedProof !== undefined) {
      const keep =
        proofFilter === "all"
        || (proofFilter === "failed" && selectedProof.kind !== "pass")
        || (proofFilter === "passed" && selectedProof.kind === "pass");
      if (!keep) select(undefined);
    }
    renderProofList();
  });
}

document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (event.key === " " && event.target instanceof HTMLButtonElement) return;
  if (event.key === "ArrowDown" || event.key === "j") step(1);
  else if (event.key === "ArrowUp" || event.key === "k") step(-1);
  else if (event.key === "Escape") select(undefined);
  else if (event.key === " ") toggle.click();
  else return;
  event.preventDefault();
});

const failedCount = allProofs.filter((item) => item.kind !== "pass").length;
const passedCount = allProofs.length - failedCount;
byId("proofs-count").textContent = String(allProofs.length);
byId("filter-all-count").textContent = String(allProofs.length);
byId("filter-failed-count").textContent = String(failedCount);
byId("filter-passed-count").textContent = String(passedCount);

const facts = [...demo.facts(scene), ["Duration", seconds(duration)] as const];
byId("facts").replaceChildren(...facts.flatMap(([key, value]) => [element("dt", "", key), element("dd", "", value)]));

renderTicks();
renderProofList();
syncPlayhead(player.trace());
for (const update of sync) update(player.trace());
drawOverlay(player.trace());

const rulerTrack = byId("proofs-ruler-track");
const scrubProofs = (event: PointerEvent) => {
  if (event.buttons !== 1 && event.type !== "pointerdown") return;
  const rect = proofsTicks.getBoundingClientRect();
  if (rect.width <= 0) return;
  const clamped = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
  player.pause();
  player.seek(clamped * duration);
  showToggle();
};
rulerTrack.addEventListener("pointerdown", (event) => {
  rulerTrack.setPointerCapture(event.pointerId);
  scrubProofs(event);
});
rulerTrack.addEventListener("pointermove", scrubProofs);

const wireCanvasScrub = (ruler: HTMLElement, rowsCanvas: HTMLElement, timeline: Timeline) => {
  const scrub = (event: PointerEvent) => {
    if (event.buttons !== 1 && event.type !== "pointerdown") return;
    const at = timeline.timeAt(event.offsetX);
    if (at === undefined) return;
    player.pause();
    player.seek(at);
    showToggle();
  };
  const stopPin = () => {
    timeline.pin(false);
    timeline.draw(player.trace());
  };
  for (const target of [ruler, rowsCanvas]) {
    target.addEventListener("pointerdown", (event) => {
      timeline.pin(true);
      target.setPointerCapture(event.pointerId);
      scrub(event);
    });
    target.addEventListener("pointermove", scrub);
    target.addEventListener("pointerup", stopPin);
    target.addEventListener("pointercancel", stopPin);
  }
};
wireCanvasScrub(byId("clocks-ruler"), byId("clocks-rows"), clocksTimeline);
wireCanvasScrub(byId("properties-ruler"), byId("properties-rows"), propertiesTimeline);

clocksScroller.addEventListener("scroll", () => {
  clocksTimeline.scroll(clocksScroller.scrollTop);
  clocksTimeline.draw(player.trace());
});
propertiesScroller.addEventListener("scroll", () => {
  propertiesTimeline.scroll(propertiesScroller.scrollTop);
  propertiesTimeline.draw(player.trace());
});

const resizeHandle = byId("resize-handle");
resizeHandle.addEventListener("pointerdown", (event) => {
  resizeHandle.setPointerCapture(event.pointerId);
  document.body.classList.add("resizing");
});
resizeHandle.addEventListener("pointermove", (event) => {
  if (event.buttons !== 1) return;
  const next = Math.min(Math.max(160, window.innerHeight - event.clientY), Math.round(window.innerHeight * 0.65));
  document.body.style.setProperty("--panel-height", `${next}px`);
});
const stopResize = () => document.body.classList.remove("resizing");
resizeHandle.addEventListener("pointerup", stopResize);
resizeHandle.addEventListener("pointercancel", stopResize);

new ResizeObserver(() => {
  fitStage();
  drawOverlay(player.trace());
}).observe(mainElement);

new ResizeObserver(() => {
  const trace = player.trace();
  if (activeTab === "clocks") {
    clocksTimeline.resize(clocksScroller.clientWidth, clocksScroller.clientHeight);
    clocksTimeline.scroll(clocksScroller.scrollTop);
    clocksTimeline.draw(trace);
  } else if (activeTab === "properties") {
    propertiesTimeline.resize(propertiesScroller.clientWidth, propertiesScroller.clientHeight);
    propertiesTimeline.scroll(propertiesScroller.scrollTop);
    propertiesTimeline.draw(trace);
  }
}).observe(document.querySelector("footer")!);
