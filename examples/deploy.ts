import {
  after,
  choice,
  easing,
  ellipse,
  group,
  hex,
  hole,
  image,
  keys,
  loop,
  motion,
  path,
  range,
  rect,
  scope,
  span,
  stagger,
  text,
  time,
  when,
  type ChoiceRef,
  type ClockRef,
} from "../src/build.ts";
import { audit } from "../src/lint.ts";
import type { Vec } from "../src/model.ts";
import { apart, onStage, overlaps, visible, within, type Interval } from "../src/prove.ts";
import type { Demo } from "./demo.ts";
import { legible } from "./rules.ts";

const ink = hex("#171717");
const muted = hex("#8f8f8f");
const idle = hex("#d4d4d4");
const blue = hex("#0070f3");
const green = hex("#29a383");
const red = hex("#e5484d");
const white = hex("#ffffff");

const arc = (radius: number, degrees: number): ReadonlyArray<Vec> =>
  Array.from({ length: 13 }, (_, i) => {
    const angle = ((degrees * i) / 12 - 90) * (Math.PI / 180);
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });

const screenshot = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="100"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#0070f3"/><stop offset="1" stop-color="#7928ca"/></linearGradient></defs><rect width="240" height="100" fill="url(#g)"/><rect x="16" y="16" width="96" height="10" rx="5" fill="#fff" fill-opacity=".85"/><rect x="16" y="34" width="148" height="6" rx="3" fill="#fff" fill-opacity=".5"/><rect x="16" y="46" width="120" height="6" rx="3" fill="#fff" fill-opacity=".5"/></svg>',
)}`;

function* step(index: number, name: string, reveal: ClockRef, spin: ClockRef, outcome: ChoiceRef<"success" | "failure">, canFail: boolean) {
  const start = 0.6 + index * 1.2;
  yield* group(
    "step",
    function* () {
      yield* ellipse("dot", { size: [28, 28], fill: keys(time, [0, idle, easing.step], [start, blue, easing.step], [start + 1.2, green]) });
      if (canFail) yield* ellipse("failed", { size: [28, 28], fill: red, opacity: when(outcome, { success: 0, failure: 1 }) });
      yield* path("spinner", arc(19, 270), {
        stroke: { color: blue, width: 2 },
        rotate: keys(spin, [0, 0], [1, 360]),
        opacity: keys(time, [0, 0, easing.step], [start, 1, easing.step], [start + 1.2, 0]),
      });
      yield* text("label", name, { offset: [0, 36], fontSize: 13, fill: muted, opacity: keys(reveal, [0, 0], [0.3, 1]) });
    },
    { offset: [-240 + index * 160, 0] },
  );
}

const built = motion("stage", { size: [720, 440], duration: 8 }, function* () {
  const intro = yield* span("intro", 0, 0.6);
  const progress = yield* span("progress", after(intro), 4.8);
  const toastIn = yield* span("toast-in", after(progress), 0.5);
  const [install, build, check, ship] = yield* stagger("reveal", { count: 4, start: after(intro), duration: 0.3, step: 1.2 });
  const spin = yield* loop("spin", 1);
  const outcome = yield* choice("outcome", ["success", "failure"], 0.3);
  const env = yield* choice("env", ["preview", "production"], 0.25);
  const zoom = yield* range("zoom", 0.8, 1.5, 1);

  yield* rect("backdrop", { size: [720, 440], offset: [360, 220], fill: hex("#fafafa") });

  yield* text("title", "Deployments", { offset: [100, 40], fontSize: 20, weight: 600, fill: ink, opacity: keys(intro, [0, 0], [0.6, 1]) });
  yield* group(
    "env",
    function* () {
      yield* rect("chip", { size: [112, 28], radius: 14, fill: when(env, { preview: hex("#e8f2ff"), production: hex("#e6f6ef") }) });
      yield* text("preview-label", "Preview", { fontSize: 13, weight: 500, fill: blue, opacity: when(env, { preview: 1, production: 0 }) });
      yield* text("production-label", "Production", { fontSize: 13, weight: 500, fill: green, opacity: when(env, { preview: 0, production: 1 }) });
    },
    { offset: [624, 40] },
  );

  yield* group(
    "pipeline",
    function* () {
      yield* path("rail", [[-240, 0], [240, 0]], { stroke: { color: idle, width: 4 } });
      yield* rect("bar", { size: keys(progress, [0, [0, 4]], [4.8, [480, 4]]), offset: keys(progress, [0, [-240, 0]], [4.8, [0, 0]]), fill: blue });
      yield* scope("install", () => step(0, "Install", install, spin, outcome, false));
      yield* scope("build", () => step(1, "Build", build, spin, outcome, false));
      yield* scope("test", () => step(2, "Test", check, spin, outcome, true));
      yield* scope("deploy", () => step(3, "Deploy", ship, spin, outcome, false));
      yield* group(
        "banner",
        function* () {
          yield* rect("banner-bg", { size: [400, 40], radius: 8, fill: red });
          yield* text("banner-text", "Test failed · 3 snapshots changed", { fontSize: 13, weight: 500, fill: white });
        },
        { offset: when(outcome, { success: [0, 70], failure: [0, 0] }), opacity: when(outcome, { success: 0, failure: 1 }) },
      );
    },
    { offset: [360, 170], scale: keys(zoom, [0.8, [0.8, 0.8]], [1.5, [1.5, 1.5]]) },
  );

  yield* group(
    "preview",
    function* () {
      yield* image("screenshot", screenshot, { size: [240, 100] });
      yield* rect("frame", { size: [240, 100], radius: 6, stroke: { color: hex("#eaeaea"), width: 1 } });
      yield* group(
        "badge",
        function* () {
          yield* rect("badge-bg", { size: [44, 20], radius: 10, fill: green });
          yield* text("badge-text", "Live", { fontSize: 11, weight: 600, fill: white });
        },
        { offset: [88, -36], opacity: keys(toastIn, [0, 0, easing.back], [0.5, 1]) },
      );
    },
    { offset: [190, 330] },
  );
  yield* hole("logs", { size: [300, 100], offset: [520, 330] });

  yield* group(
    "toast",
    function* () {
      yield* rect("toast-bg", { size: [220, 40], radius: 8, fill: ink });
      yield* text("toast-text", "Deployed in 4.8s", { fontSize: 13, weight: 500, fill: white });
    },
    { offset: keys(toastIn, [0, [840, 410], easing.out], [0.5, [600, 410]]) },
  );
});

const { refs } = built;
const span_ = ({ from, to }: Interval) => `${from.toFixed(2)}–${to.toFixed(2)}s`;

export const demo: Demo = {
  title: "Deploy",
  motion: built.motion,
  audit: (scene) =>
    audit(scene, [
      [apart, { a: refs.install.step, b: refs.build.step }, { label: "Steps never overlap" }],
      [within, { node: refs.test.spinner, property: "rotate", min: 0, max: 360 }, { label: "Spinner turns within 0–360°" }],
      [onStage, { node: refs.toast }, { label: "Toast stays on stage" }],
      [apart, { a: refs.banner, b: refs.bar }, { label: "Banner clears the progress bar" }],
      [onStage, { node: refs.pipeline }, { label: "Pipeline fits at every zoom" }],
      [within, { node: refs.badge, property: "opacity", min: 0, max: 1 }, { label: "Badge opacity stays in 0–1" }],
      [legible, { background: refs.backdrop }, { label: "Text contrast" }],
    ]),
  facts: (scene) => [
    ["Toast visible", visible(scene, refs.toast).map(span_).join(", ") || "never"],
    ["Banner × bar on failure", overlaps(scene, refs.banner, refs.bar, [{ kind: "choose", at: 0, input: "outcome", value: "failure" }]).map(span_).join(", ") || "apart"],
    ["Inputs", Object.keys(scene.kind === "interactive" ? scene.inputs : {}).join(", ")],
    ["Nodes", String(Object.keys(scene.nodes).length)],
  ],
};
