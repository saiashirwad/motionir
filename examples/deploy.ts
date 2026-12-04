import { easing, hex, keys, scene, time, type Driver, type Vec } from "motionir";
import { apart, inside, legible, onStage, overlaps, shown, within } from "motionir/prove";
import { at, curve, intervals } from "motionir/query";
import { capabilities } from "motionir/schema";
import type { Demo } from "./demo.ts";
import { box, spans } from "./format.ts";

const ink = hex("#171717");
const muted = hex("#666666");
const idle = hex("#d4d4d4");
const blue = hex("#0070f3");
const green = hex("#0b6b4f");
const red = hex("#c62828");
const white = hex("#ffffff");

const names = ["Install", "Build", "Test", "Deploy"] as const;
const failing = 2;
const pace = 1.2;
const lead = 0.6;

const arc = (radius: number, degrees: number): ReadonlyArray<Vec> =>
  Array.from({ length: 13 }, (_, i) => {
    const angle = ((degrees * i) / 12 - 90) * (Math.PI / 180);
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });

const screenshot = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="100"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#0070f3"/><stop offset="1" stop-color="#7928ca"/></linearGradient></defs><rect width="240" height="100" fill="url(#g)"/><rect x="16" y="16" width="96" height="10" rx="5" fill="#fff" fill-opacity=".85"/><rect x="16" y="34" width="148" height="6" rx="3" fill="#fff" fill-opacity=".5"/><rect x="16" y="46" width="120" height="6" rx="3" fill="#fff" fill-opacity=".5"/></svg>',
)}`;

const pop = (clock: Driver) => keys(clock, [0, false], [0.01, true]);

export const deploy = scene({ size: [720, 440], duration: 8 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.6 });
  const progress = s.span("progress", { start: { after: intro }, duration: 4.8 });
  const toastIn = s.span("toast-in", { start: { after: progress }, duration: 0.5 });
  const reveal = s.stagger("reveal", { count: 4, start: { after: intro }, duration: 0.3, step: pace });
  const spin = s.loop("spin", { period: 1 });
  const outcome = s.choice("outcome", ["success", "failure"], { transition: 0.3 });
  const env = s.choice("env", ["preview", "production"], { transition: 0.25 });
  const zoom = s.range("zoom", { min: 0.8, max: 1.3, initial: 1 });

  const backdrop = s.rect("backdrop", { size: [720, 440], offset: [360, 220], fill: hex("#fafafa") });
  const title = s.text("title", { content: "Deployments", offset: [100, 40], fontSize: 20, weight: 600, fill: ink, visible: pop(intro) });
  s.check("Title is legible", legible({ nodes: [title], background: backdrop }));

  const chip = s.group(
    "chip",
    (g) => {
      const bg = g.rect("bg", { size: [112, 28], radius: 14, fill: env.match({ preview: hex("#e8f2ff"), production: hex("#e6f6ef") }) });
      const label = g.text("label", {
        content: env.match({ preview: "Preview", production: "Production" }),
        fontSize: 13,
        weight: 500,
        fill: env.match({ preview: hex("#0050c8"), production: green }),
      });
      g.check("Environment label fits the chip", inside(label, bg));
      g.check("Environment label is legible", legible({ nodes: [label], background: bg }));
      return g.node;
    },
    { offset: [624, 40] },
  );

  const pipeline = s.group(
    "pipeline",
    (g) => {
      g.path("rail", { points: [[-240, 0], [240, 0]], stroke: { color: idle, width: 4 } });
      const bar = g.rect("bar", {
        size: keys(progress, [0, [0, 4]], [4.8, [480, 4]]),
        offset: keys(progress, [0, [-240, 0]], [4.8, [0, 0]]),
        fill: blue,
      });

      const steps = names.map((name, i) => {
        const start = lead + i * pace;
        const end = start + pace;
        const settled = i < failing ? green : i === failing ? red : idle;
        return g.group(
          `step${i}`,
          (t) => {
            const dot = t.rect("dot", {
              size: [28, 28],
              radius: i === failing ? outcome.match({ failure: keys(time, [0, 14, easing.step], [end, 6]) }, { default: 14 }) : 14,
              fill: outcome.match(
                { failure: keys(time, [0, idle, easing.step], [start, blue, easing.step], [end, settled]) },
                { default: keys(time, [0, idle, easing.step], [start, blue, easing.step], [end, green]) },
              ),
              stroke:
                i === failing
                  ? { width: outcome.match({ failure: keys(time, [0, 0, easing.step], [end, 3]) }, { default: 0 }), color: hex("#7f1d1d") }
                  : {},
            });
            const spinner = t.path("spinner", {
              points: arc(19, 270),
              stroke: { color: blue, width: 2 },
              rotate: keys(spin, [0, 0], [1, 360]),
              visible: keys(time, [0, false, easing.step], [start, true, easing.step], [end, false]),
            });
            const label = t.text("label", { content: name, offset: [0, 36], fontSize: 13, fill: muted, visible: pop(reveal[i]!) });
            t.check(`${name} spinner turns within 0–360°`, within(spinner, "rotate", [0, 360]));
            t.check(`${name} label clears its dot`, apart(dot, label));
            t.check(`${name} label is legible`, legible({ nodes: [label], background: backdrop }));
            return t.node;
          },
          { offset: [-240 + i * 160, 0] },
        );
      });
      g.check("Steps never overlap", apart(...steps));

      const banner = g.group(
        "banner",
        (b) => {
          const bg = b.rect("bg", { size: [400, 40], radius: 8, fill: red });
          const text = b.text("text", { content: "Test failed · 3 snapshots changed", fontSize: 13, weight: 500, fill: white });
          b.check("Banner text fits the banner", inside(text, bg));
          b.check("Banner text is legible", legible({ nodes: [text], background: bg }));
          return b.node;
        },
        { offset: outcome.match({ failure: [0, 0] }, { default: [0, 70] }), opacity: outcome.match({ failure: 1 }, { default: 0 }) },
      );
      g.check("INTENTIONAL BUG: failure banner lands on the progress bar", apart(banner, bar));
      return { group: g.node, bar, banner, steps };
    },
    { offset: [360, 170], scale: keys(zoom, [0.8, [0.8, 0.8]], [1.3, [1.3, 1.3]]) },
  );
  s.check("Pipeline fits at every zoom", onStage(pipeline.group));

  const preview = s.group(
    "preview",
    (g) => {
      g.image("screenshot", { src: screenshot, size: [240, 100] });
      g.rect("frame", { size: [240, 100], radius: 6, stroke: { color: hex("#eaeaea"), width: 1 } });
      const badge = g.group(
        "badge",
        (b) => {
          const bg = b.rect("bg", { size: [44, 20], radius: 10, fill: green });
          const text = b.text("text", { content: "Live", fontSize: 12, weight: 600, fill: white });
          b.check("Badge label fits the badge", inside(text, bg));
          b.check("Badge label is legible", legible({ nodes: [text], background: bg }));
          return b.node;
        },
        { offset: [88, -36], scale: keys(toastIn, [0, [0.5, 0.5], easing.back], [0.5, [1, 1]]), opacity: keys(toastIn, [0, 0], [0.5, 1]) },
      );
      g.check("Badge scale stays sane", within(badge, "scale", [[0.4, 0.4], [1.2, 1.2]]));
      return g.node;
    },
    { offset: [190, 330] },
  );
  const logs = s.hole("logs", { size: [300, 100], offset: [520, 330] });
  s.check("Preview clears the logs", apart(preview, logs));

  const toast = s.group(
    "toast",
    (g) => {
      const bg = g.rect("bg", { size: [220, 40], radius: 8, fill: ink });
      const text = g.text("text", { content: "Deployed in 4.8s", fontSize: 13, weight: 500, fill: white });
      g.check("Toast text fits the toast", inside(text, bg));
      g.check("Toast text is legible", legible({ nodes: [text], background: bg }));
      return g.node;
    },
    { offset: keys(toastIn, [0, [600, 420], easing.out], [0.5, [600, 410]]), visible: pop(toastIn) },
  );
  s.check("Toast stays on stage", onStage(toast));
  s.check("Toast clears the logs", apart(toast, logs));

  return { pipeline, preview, toast, chip, outcome, env, zoom };
});

const { refs } = deploy;

export const demo: Demo = {
  title: "Deploy",
  scene: deploy,
  facts: () => {
    const growth = curve(deploy, refs.pipeline.bar, "size");
    const failure = { inputs: { outcome: "failure" } };
    return [
      ["toast visible", spans(intervals(deploy, shown(refs.toast)).during)],
      ["banner overlaps bar on failure", spans(intervals(deploy, overlaps(refs.pipeline.banner, refs.pipeline.bar), failure).during)],
      ["banner visible on failure", spans(intervals(deploy, shown(refs.pipeline.banner), failure).during)],
      ["pipeline bounds at 4.0s, zoom 1.3", box(at(deploy, { time: 4, inputs: { zoom: 1.3 } }).bounds(refs.pipeline.group))],
      ["progress bar growth", `${growth.pieces.length} piece${growth.pieces.length === 1 ? "" : "s"}, exact ${growth.exact}`],
      ["capabilities", Object.entries(capabilities(deploy)).map(([k, v]) => `${k}=${v}`).join(" ")],
    ];
  },
};
