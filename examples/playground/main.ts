import { play } from "../../src/canvas.ts";
import { inputValue } from "../../src/evaluate.ts";
import type { Diagnostic, Outcome, Severity } from "../../src/lint.ts";
import type { Id, Subject, Trace } from "../../src/model.ts";
import type { Interval } from "../../src/prove.ts";
import { boundsAt, opacityAt } from "../../src/space.ts";
import { inputsOf } from "../../src/tables.ts";
import { createTimeline, type Timeline } from "../../src/timeline.ts";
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
byId("demos").replaceChildren(
  ...Object.entries(demos).map(([key, each]) => {
    const link = element("a", "", each.title);
    link.href = `?demo=${key}`;
    if (each === demo) link.setAttribute("aria-current", "page");
    return link;
  }),
);

const result = validate(demo.motion);
if (result.kind === "invalid") {
  byId("issues").replaceChildren(...result.diagnostics.map((d) => element("li", "issue", element("span", "dot"), element("span", "label", `${d.rule}: ${d.message}`))));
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

type Issue =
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
    };

const nodesOf = (diagnostic: Diagnostic): ReadonlyArray<Id> =>
  [diagnostic.at, ...diagnostic.related].flatMap((subject) => (subject.kind === "node" || subject.kind === "property" ? [subject.node] : []));

const primitives = (value: unknown) =>
  typeof value === "object" && value !== null ? Object.entries(value).filter(([, entry]) => typeof entry === "number" || typeof entry === "string") : [];

const issuesOf = (outcome: Outcome): ReadonlyArray<Issue> => {
  const base = { label: outcome.label, rule: outcome.rule, severity: outcome.severity };
  const counterexamples = outcome.diagnostics.flatMap((diagnostic): Issue[] =>
    diagnostic.evidence.kind === "counterexample"
      ? [{ ...base, kind: "counterexample", message: diagnostic.message, data: diagnostic.data, nodes: nodesOf(diagnostic), evidence: diagnostic.evidence }]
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

const stage = byId<HTMLCanvasElement>("stage");
const overlay = byId<HTMLCanvasElement>("overlay");
const time = byId("time");
const toggle = byId<HTMLButtonElement>("toggle");
const pauseIcon = `<svg class="solid" viewBox="0 0 16 16"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>`;
const playIcon = `<svg class="solid" viewBox="0 0 16 16"><path d="M5 3.5v9a.5.5 0 0 0 .77.42l7-4.5a.5.5 0 0 0 0-.84l-7-4.5A.5.5 0 0 0 5 3.5z"/></svg>`;
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

let timeline: Timeline | undefined;
let issues: ReadonlyArray<Issue> = [];
let rows: ReadonlyArray<HTMLLIElement> = [];
let selected: number | undefined;
let hovered: number | undefined;
let pointed: Id | undefined;
let live = new Set<number>();
const sync: Array<(trace: Trace) => void> = [];
let shownEvents = -1;

const failingNow = (issue: Issue, trace: Trace) => {
  if (issue.kind !== "counterexample") return false;
  const { evidence } = issue;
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
  if (overlay.width !== Math.round(width * ratio)) {
    overlay.width = Math.round(width * ratio);
    overlay.height = Math.round(height * ratio);
  }
  const context = overlay.getContext("2d")!;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const unit = width / scene.size[0];
  const marks = new Map<Id, "selected" | "hovered" | "live">();
  const severities = new Map<Id, Severity>();
  for (const issue of issues) for (const node of issue.nodes) if (severities.get(node) !== "error") severities.set(node, issue.severity);
  if (selected === undefined) for (const index of live) for (const node of issues[index]!.nodes) marks.set(node, "live");
  if (hovered !== undefined) for (const node of issues[hovered]!.nodes) marks.set(node, "hovered");
  if (selected !== undefined) for (const node of issues[selected]!.nodes) marks.set(node, "selected");
  if (pointed !== undefined) marks.set(pointed, "hovered");
  context.font = `500 11px ${token("--mono")}`;
  for (const [node, mark] of marks) {
    const box = boundsAt(scene, node, trace);
    if (box === undefined || opacityAt(scene, node, trace) <= 0) continue;
    const [x, y] = [box.min[0] * unit, box.min[1] * unit];
    const [w, h] = [(box.max[0] - box.min[0]) * unit, (box.max[1] - box.min[1]) * unit];
    const color = mark === "hovered" ? token("--accent") : token(severities.get(node) === "warning" ? "--second" : "--danger");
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

const player = play(stage, scene, (trace) => {
  time.textContent = seconds(trace.time);
  timeline?.draw(trace);
  for (const update of sync) update(trace);
  const now = new Set(issues.flatMap((issue, index) => (failingNow(issue, trace) ? [index] : [])));
  rows.forEach((row, index) => row.classList.toggle("now", now.has(index)));
  live = now;
  drawOverlay(trace);
  if (trace.events.length !== shownEvents) {
    shownEvents = trace.events.length;
    byId("events").replaceChildren(
      ...(trace.events.length === 0
        ? [element("li", "empty", "None yet")]
        : trace.events.toReversed().map((event) => element("li", "event", element("span", "", seconds(event.at)), element("span", "", `${event.input} → ${event.value}`)))),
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
  timeline?.reset();
  select(undefined);
  showToggle();
});

const inputs = byId("inputs");
for (const [id, input] of Object.entries(inputsOf(scene))) {
  const row = element("div", "control", element("label", "", id));
  if (input.kind === "choice") {
    const buttons = Object.keys(input.values).map((value) => {
      const button = element("button", "", value);
      button.addEventListener("click", () => player.choose(id, value));
      return button;
    });
    row.append(element("div", "segmented", ...buttons));
    sync.push((trace) => {
      const current = inputValue(scene, id, trace);
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.textContent === current));
    });
  } else {
    const slider = Object.assign(document.createElement("input"), { type: "range", min: String(input.min), max: String(input.max), step: "0.01" });
    const output = element("output", "");
    slider.addEventListener("input", () => player.set(id, Number(slider.value)));
    row.append(element("div", "slider", slider, output));
    sync.push((trace) => {
      const current = Number(inputValue(scene, id, trace));
      output.textContent = current.toFixed(2);
      if (document.activeElement !== slider) slider.value = String(current);
    });
  }
  inputs.append(row);
}

const detail = byId("detail");

const field = (name: string, ...values: Array<Node | string>) => [element("dt", "", name), element("dd", "", ...values)];

const action = (label: string, run: () => void, hover?: Id) => {
  const button = element("button", "value", label);
  button.addEventListener("click", run);
  if (hover !== undefined) {
    button.addEventListener("pointerenter", () => (pointed = hover));
    button.addEventListener("pointerleave", () => (pointed = undefined));
  }
  return button;
};

const focusNode = (node: Id) => {
  const top = timeline?.focus(new Set([node]), undefined);
  if (top !== undefined) document.querySelector(".scroller")?.scrollTo({ top: Math.max(0, top - 48), behavior: "smooth" });
};

const renderDetail = (issue: Issue | undefined) => {
  detail.hidden = issue === undefined;
  if (issue === undefined) return;
  const copy = element("button", "", "Copy");
  copy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(JSON.stringify(issue, null, 2));
    copy.textContent = "Copied";
    setTimeout(() => (copy.textContent = "Copy"), 1200);
  });
  const buttons: HTMLElement[] = [copy];
  const fields: HTMLElement[] = [];
  if (issue.kind === "counterexample") {
    const { evidence } = issue;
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
  } else {
    fields.push(...field("Message", element("span", "value", issue.message)));
    fields.push(...field("Rule", element("span", "value", issue.rule)));
    const settings = primitives(issue.options);
    if (settings.length > 0) fields.push(...field("Options", ...settings.map(([key, value]) => element("span", "value", `${key} ${value}`))));
    const states = issue.related.filter((subject) => subject.kind === "choice");
    if (states.length > 0) {
      fields.push(...field("When", ...states.map((subject) => action(describe(subject), () => subject.kind === "choice" && player.choose(subject.input, subject.value)))));
    }
  }
  const data = primitives(issue.data);
  if (data.length > 0) fields.push(...field("Data", ...data.map(([key, value]) => element("span", "value", `${key} ${typeof value === "number" ? Number(value.toFixed(3)) : value}`))));
  fields.push(...field("Nodes", ...issue.nodes.map((node) => action(node, () => focusNode(node), node))));
  detail.replaceChildren(
    element("div", "detail-head", element("h3", "", issue.label), element("div", "actions", ...buttons)),
    element("dl", "", ...fields),
  );
};

const select = (index: number | undefined) => {
  selected = index;
  rows.forEach((row, i) => row.classList.toggle("selected", i === index));
  byId("position").textContent = issues.length === 0 ? "" : `${index === undefined ? "–" : index + 1} / ${issues.length}`;
  const issue = index === undefined ? undefined : issues[index];
  renderDetail(issue);
  const top = timeline?.focus(new Set(issue?.nodes ?? []), issue?.kind === "counterexample" ? issue.label : undefined);
  if (issue === undefined) return;
  rows[index!]?.scrollIntoView({ block: "nearest" });
  if (top !== undefined) document.querySelector(".scroller")?.scrollTo({ top: Math.max(0, top - 48), behavior: "smooth" });
  if (issue.kind === "counterexample") player.replay(issue.evidence.trace);
  else for (const subject of issue.related) if (subject.kind === "choice") player.choose(subject.input, subject.value);
  showToggle();
};

const step = (by: number) => {
  if (issues.length === 0) return;
  select(selected === undefined ? (by > 0 ? 0 : issues.length - 1) : (selected + by + issues.length) % issues.length);
};
byId("previous").addEventListener("click", () => step(-1));
byId("next").addEventListener("click", () => step(1));

document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (event.key === "ArrowDown" || event.key === "j") step(1);
  else if (event.key === "ArrowUp" || event.key === "k") step(-1);
  else if (event.key === "Escape") select(undefined);
  else if (event.key === " ") toggle.click();
  else return;
  event.preventDefault();
});

requestAnimationFrame(() =>
  setTimeout(() => {
    const outcomes = demo.audit(scene);
    issues = outcomes.flatMap(issuesOf);

    rows = issues.map((issue, index) => {
      const row = element(
        "li",
        "issue",
        element("span", "dot"),
        element("span", "label", issue.label),
        element("span", "badge", issue.rule),
      );
      row.classList.toggle("warning", issue.severity === "warning");
      row.addEventListener("click", () => select(selected === index ? undefined : index));
      row.addEventListener("pointerenter", () => (hovered = index));
      row.addEventListener("pointerleave", () => (hovered = undefined));
      return row;
    });
    byId("issues").replaceChildren(...(rows.length === 0 ? [element("li", "empty", "No issues")] : rows));
    byId("issue-count").textContent = String(issues.length);
    byId("position").textContent = `– / ${issues.length}`;

    const passing = outcomes.filter((outcome) => outcome.diagnostics.length === 0);
    byId("passing-count").textContent = String(passing.length);
    byId("passing").replaceChildren(...passing.map((outcome) => element("li", "pass", element("span", "dot"), element("span", "label", outcome.label), element("span", "badge", outcome.rule))));

    const facts = [...demo.facts(scene), ["Duration", seconds(duration)] as const];
    byId("facts").replaceChildren(...facts.flatMap(([key, value]) => [element("dt", "", key), element("dd", "", value)]));

    const footer = document.querySelector("footer")!;
    timeline = createTimeline(
      byId<HTMLCanvasElement>("ruler"),
      byId<HTMLCanvasElement>("rows"),
      scene,
      issues.flatMap((issue) => (issue.kind === "counterexample" ? [{ label: issue.label, intervals: issue.evidence.during }] : [])),
      {
        text: token("--text"),
        muted: token("--muted"),
        faint: token("--selected"),
        grid: token("--border"),
        stripe: token("--stripe"),
        accent: token("--accent"),
        second: token("--second"),
        danger: token("--danger"),
        font: token("--mono"),
      },
      footer.clientWidth,
    );
    new ResizeObserver(() => timeline?.resize(footer.clientWidth)).observe(footer);
    const scrub = (event: PointerEvent) => {
      if (event.buttons !== 1 && event.type !== "pointerdown") return;
      const at = timeline?.timeAt(event.offsetX);
      if (at === undefined) return;
      player.pause();
      player.seek(at);
      showToggle();
    };
    for (const target of [byId("ruler"), byId("rows")]) {
      target.addEventListener("pointerdown", scrub);
      target.addEventListener("pointermove", scrub);
    }
  }, 0),
);
