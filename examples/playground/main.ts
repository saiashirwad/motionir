import { play } from "../../src/canvas.ts";
import { inputValue } from "../../src/evaluate.ts";
import { lint } from "../../src/lint.ts";
import type { Subject, Trace } from "../../src/model.ts";
import { prove, type Interval } from "../../src/prove.ts";
import { inputsOf } from "../../src/tables.ts";
import { createTimeline, type Timeline } from "../../src/timeline.ts";
import { validate } from "../../src/validate.ts";
import { demo } from "../deploy.ts";

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: Array<Node | string>) => {
  const made = document.createElement(tag);
  made.className = className;
  made.append(...children);
  return made;
};

document.title = `${demo.title} · motionir`;
byId("scene").textContent = demo.title;

const result = validate(demo.motion);
if (result.kind === "invalid") {
  byId("proofs").replaceChildren(...result.diagnostics.map((d) => element("li", "fail", element("span", "dot"), `${d.rule}: ${d.message}`)));
  throw new Error("invalid scene");
}
const scene = result.motion;

const stage = byId<HTMLCanvasElement>("stage");
const time = byId("time");
const toggle = byId<HTMLButtonElement>("toggle");
const pauseIcon = `<svg class="solid" viewBox="0 0 16 16"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>`;
const playIcon = `<svg class="solid" viewBox="0 0 16 16"><path d="M5 3.5v9a.5.5 0 0 0 .77.42l7-4.5a.5.5 0 0 0 0-.84l-7-4.5A.5.5 0 0 0 5 3.5z"/></svg>`;

const duration = scene.kind === "still" ? 0 : scene.duration;
const seconds = (t: number) => `${t.toFixed(2)}s`;
const span = ({ from, to }: Interval) => `${from.toFixed(2)}–${to.toFixed(2)}s`;
const describe = (subject: Subject) =>
  subject.kind === "property" ? `${subject.node}.${subject.property}`
  : subject.kind === "node" ? subject.node
  : subject.kind === "choice" ? `${subject.input}: ${subject.value}`
  : subject.kind === "clock" ? subject.clock
  : subject.kind === "input" ? subject.input
  : "motion";

let timeline: Timeline | undefined;
const sync: Array<(trace: Trace) => void> = [];
let shownEvents = -1;

const player = play(stage, scene, (trace) => {
  time.textContent = seconds(trace.time);
  timeline?.draw(trace);
  for (const update of sync) update(trace);
  if (trace.events.length !== shownEvents) {
    shownEvents = trace.events.length;
    const list = byId("events");
    list.replaceChildren(
      ...(trace.events.length === 0
        ? [element("li", "empty", "None yet")]
        : trace.events.toReversed().map((event) => element("li", "", element("span", "", seconds(event.at)), element("span", "", `${event.input} → ${event.value}`)))),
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

requestAnimationFrame(() =>
  setTimeout(() => {
    const proofs = demo.claims.map(([label, claim]) => [label, prove(scene, claim)] as const);
    byId("proofs").replaceChildren(
      ...proofs.map(([label, proof]) => {
        if (proof.kind === "holds") {
          return element("li", "", element("span", "dot"), label, element("span", "tag", proof.exact ? "exact" : ""));
        }
        const replay = element("button", "", "Replay");
        replay.addEventListener("click", () => {
          player.replay(proof.trace);
          showToggle();
        });
        const when = proof.trace.events.map((event) => `${event.input} = ${event.value}`).join(", ");
        const during = proof.during.map(span).join(", ");
        const detail = [proof.at.kind === "property" ? proof.message : during && `Fails ${during}`, when && `when ${when}`].filter(Boolean).join(" ");
        return element("li", "fail", element("span", "dot"), label, replay, element("span", "detail", detail));
      }),
    );

    const findings = lint(scene, demo.rules);
    byId("lint").replaceChildren(
      ...(findings.length === 0
        ? [element("li", "empty", "No findings")]
        : findings.map((finding) =>
            element(
              "li",
              "fail",
              element("span", "dot"),
              element("code", "", describe(finding.at)),
              element("span", "tag", finding.related.map(describe).join(", ")),
              element("span", "detail", finding.message.replace(/^contrast ([\d.]+) against (\S+) is below ([\d.]+)$/, "Contrast $1 on $2, needs $3")),
            ),
          )),
    );

    const facts = [...demo.facts(scene), ["Duration", seconds(duration)] as const];
    byId("facts").replaceChildren(...facts.flatMap(([key, value]) => [element("dt", "", key), element("dd", "", value)]));

    const style = getComputedStyle(document.documentElement);
    const token = (name: string) => style.getPropertyValue(name).trim();
    const footer = document.querySelector("footer")!;
    timeline = createTimeline(
      byId<HTMLCanvasElement>("ruler"),
      byId<HTMLCanvasElement>("rows"),
      scene,
      proofs.flatMap(([label, proof]) => (proof.kind === "fails" && proof.during.length > 0 ? [{ label, intervals: proof.during }] : [])),
      {
        text: token("--text"),
        muted: token("--muted"),
        faint: token("--surface"),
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
