import {
  capabilities,
  easing,
  keyframes,
  linear,
  path,
  scene,
  time,
} from "motionir";
import {
  apart,
  inside,
  legible,
  onStage,
  overlaps,
  shown,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";
import { at, intervals, track } from "motionir/query";
import type { Demo } from "./demo.ts";
import { box, spans } from "./format.ts";

const ink = "#171717" as const;
const muted = "#666666" as const;
const idle = "#d4d4d4" as const;
const blue = "#0070f3" as const;
const green = "#0b6b4f" as const;
const red = "#c62828" as const;
const white = "#ffffff" as const;

const names = ["Install", "Build", "Test", "Deploy"] as const;
const failing = 2;
const pace = 1.2;
const lead = 0.6;

const screenshot = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="100"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#0070f3"/><stop offset="1" stop-color="#7928ca"/></linearGradient></defs><rect width="240" height="100" fill="url(#g)"/><rect x="16" y="16" width="96" height="10" rx="5" fill="#fff" fill-opacity=".85"/><rect x="16" y="34" width="148" height="6" rx="3" fill="#fff" fill-opacity=".5"/><rect x="16" y="46" width="120" height="6" rx="3" fill="#fff" fill-opacity=".5"/></svg>',
)}`;

export const deploy = scene({ size: [720, 440], duration: 8 }, (s) => {
  const intro = s.span("intro", { start: 0, duration: 0.6 });
  const progress = s.span("progress", { after: intro, duration: 4.8 });
  const toastIn = s.span("toast-in", { after: progress, duration: 0.5 });
  const reveal = s.stagger("reveal", {
    count: 4,
    after: intro,
    duration: 0.3,
    step: pace,
  });
  const spin = s.loop("spin", { period: 1 });
  const outcome = s.choice("outcome", ["success", "failure"], {
    transition: 0.3,
  });
  const env = s.choice("env", ["preview", "production"], { transition: 0.25 });
  const zoom = s.range("zoom", { min: 0.8, max: 1.3, initial: 1 });

  const backdrop = s.rect("backdrop", {
    size: [720, 440],
    offset: [360, 220],
    fill: "#fafafa",
  });
  const title = s.text("title", {
    content: "Deployments",
    offset: [100, 40],
    fontSize: 20,
    weight: 600,
    fill: ink,
    visible: intro.started,
  });

  const chip = s.group("chip", { offset: [624, 40] }, (g) => {
    const bg = g.rect("bg", {
      size: [112, 28],
      radius: 14,
      fill: env.match({ preview: "#e8f2ff", production: "#e6f6ef" }),
    });
    const label = g.text("label", {
      content: env.match({ preview: "Preview", production: "Production" }),
      fontSize: 13,
      weight: 500,
      fill: env.match({ preview: "#0050c8", production: green }),
    });
    return { bg, label };
  });

  const pipeline = s.group(
    "pipeline",
    {
      offset: [360, 170],
      scale: keyframes(zoom, [0.8, [0.8, 0.8]], [1.3, [1.3, 1.3]]),
    },
    (g) => {
      g.path("rail", {
        points: [
          [-240, 0],
          [240, 0],
        ],
        stroke: { color: idle, width: 4 },
      });
      const bar = g.rect("bar", {
        size: keyframes(progress, [0, [0, 4]], [4.8, [480, 4]]),
        offset: keyframes(progress, [0, [-240, 0]], [4.8, [0, 0]]),
        fill: linear(
          [0, 0],
          [1, 0],
          [
            [0, blue],
            [1, "#7928ca"],
          ],
        ),
      });

      const steps = names.map((name, i) => {
        const start = lead + i * pace;
        const end = start + pace;
        const settled = i < failing ? green : i === failing ? red : idle;
        return g.group(`step${i}`, { offset: [-240 + i * 160, 0] }, (t) => {
          const dot = t.rect("dot", {
            size: [28, 28],
            radius:
              i === failing
                ? outcome.match(
                    {
                      failure: keyframes(time, [0, 14, easing.step], [end, 6]),
                    },
                    { default: 14 },
                  )
                : 14,
            fill: outcome.match(
              {
                failure: keyframes(
                  time,
                  [0, idle, easing.step],
                  [start, blue, easing.step],
                  [end, settled],
                ),
              },
              {
                default: keyframes(
                  time,
                  [0, idle, easing.step],
                  [start, blue, easing.step],
                  [end, green],
                ),
              },
            ),
            stroke:
              i === failing
                ? {
                    width: outcome.match(
                      {
                        failure: keyframes(time, [0, 0, easing.step], [end, 3]),
                      },
                      { default: 0 },
                    ),
                    color: "#7f1d1d",
                  }
                : {},
          });
          const spinner = t.path("spinner", {
            segments: path().arc([0, 0], 19, -90, 180),
            stroke: { color: blue, width: 2 },
            rotate: keyframes(spin, [0, 0], [1, 360]),
            visible: keyframes(
              time,
              [0, false, easing.step],
              [start, true, easing.step],
              [end, false],
            ),
          });
          const label = t.text("label", {
            content: name,
            offset: [0, 36],
            fontSize: 13,
            fill: muted,
            visible: reveal[i]!.started,
          });
          return { dot, spinner, label, name };
        });
      });

      const banner = g.group(
        "banner",
        {
          offset: outcome.match({ failure: [0, 0] }, { default: [0, 70] }),
          opacity: outcome.match({ failure: 1 }, { default: 0 }),
        },
        (b) => {
          const bg = b.rect("bg", { size: [400, 40], radius: 8, fill: red });
          const text = b.text("text", {
            content: "Test failed · 3 snapshots changed",
            fontSize: 13,
            weight: 500,
            fill: white,
          });
          return { bg, text };
        },
      );
      return { bar, banner, steps };
    },
  );

  const preview = s.group("preview", { offset: [190, 330] }, (g) => {
    g.image("screenshot", { src: screenshot, size: [240, 100] });
    g.rect("frame", {
      size: [240, 100],
      radius: 6,
      stroke: { color: "#eaeaea", width: 1 },
    });
    const badge = g.group(
      "badge",
      {
        offset: [88, -36],
        scale: keyframes(toastIn, [0, [0.5, 0.5], easing.back], [0.5, [1, 1]]),
        opacity: keyframes(toastIn, [0, 0], [0.5, 1]),
      },
      (b) => {
        const bg = b.rect("bg", { size: [44, 20], radius: 10, fill: green });
        const text = b.text("text", {
          content: "Live",
          fontSize: 12,
          weight: 600,
          fill: white,
        });
        return { bg, text };
      },
    );
    return { badge };
  });

  const logs = s.hole("logs", { size: [300, 100], offset: [520, 330] });

  const toast = s.group(
    "toast",
    {
      offset: keyframes(
        toastIn,
        [0, [600, 420], easing.out],
        [0.5, [600, 410]],
      ),
      visible: toastIn.started,
    },
    (g) => {
      const bg = g.rect("bg", { size: [220, 40], radius: 8, fill: ink });
      const text = g.text("text", {
        content: "Deployed in 4.8s",
        fontSize: 13,
        weight: 500,
        fill: white,
      });
      return { bg, text };
    },
  );

  return {
    backdrop,
    title,
    pipeline,
    preview,
    logs,
    toast,
    chip,
    outcome,
    env,
    zoom,
  };
});

const { refs } = deploy;

export const deployChecks = [
  check(
    "Title is legible",
    legible({ layers: [refs.title], background: refs.backdrop }),
  ),
  check(
    "Environment label fits the chip",
    inside(refs.chip.label, refs.chip.bg),
  ),
  check(
    "Environment label is legible",
    legible({ layers: [refs.chip.label], background: refs.chip.bg }),
  ),
  ...refs.pipeline.steps.flatMap((step) => [
    check(
      `${step.name} spinner turns within 0–360°`,
      within(step.spinner, "rotate", [0, 360]),
    ),
    check(`${step.name} label clears its dot`, apart(step.dot, step.label)),
    check(
      `${step.name} label is legible`,
      legible({ layers: [step.label], background: refs.backdrop }),
    ),
  ]),
  check("Steps never overlap", apart(...refs.pipeline.steps)),
  check(
    "Banner text fits the banner",
    inside(refs.pipeline.banner.text, refs.pipeline.banner.bg),
  ),
  check(
    "Banner text is legible",
    legible({
      layers: [refs.pipeline.banner.text],
      background: refs.pipeline.banner.bg,
    }),
  ),
  check(
    "INTENTIONAL BUG: failure banner lands on the progress bar",
    apart(refs.pipeline.banner, refs.pipeline.bar),
  ),
  check("Pipeline fits at every zoom", onStage(refs.pipeline)),
  check(
    "Badge label fits the badge",
    inside(refs.preview.badge.text, refs.preview.badge.bg),
  ),
  check(
    "Badge label is legible",
    legible({
      layers: [refs.preview.badge.text],
      background: refs.preview.badge.bg,
    }),
  ),
  check(
    "Badge scale stays sane",
    within(refs.preview.badge, "scale", [
      [0.4, 0.4],
      [1.2, 1.2],
    ]),
  ),
  check("Preview clears the logs", apart(refs.preview, refs.logs)),
  check("Toast text fits the toast", inside(refs.toast.text, refs.toast.bg)),
  check(
    "Toast text is legible",
    legible({ layers: [refs.toast.text], background: refs.toast.bg }),
  ),
  check("Toast stays on stage", onStage(refs.toast)),
  check("Toast clears the logs", apart(refs.toast, refs.logs)),
];

export const demo: Demo = {
  title: "Deploy",
  scene: deploy,
  checks: deployChecks,
  facts: () => {
    const growth = track(deploy, refs.pipeline.bar, "size");
    const failure = { params: { outcome: "failure" } };
    return [
      ["toast visible", spans(intervals(deploy, shown(refs.toast)).during)],
      [
        "banner overlaps bar on failure",
        spans(
          intervals(
            deploy,
            overlaps(refs.pipeline.banner, refs.pipeline.bar),
            failure,
          ).during,
        ),
      ],
      [
        "banner visible on failure",
        spans(intervals(deploy, shown(refs.pipeline.banner), failure).during),
      ],
      [
        "pipeline bounds at 4.0s, zoom 1.3",
        box(
          at(deploy, { time: 4, params: { zoom: 1.3 } }).bounds(refs.pipeline),
        ),
      ],
      [
        "progress bar growth",
        `${growth.segments.length} segment${growth.segments.length === 1 ? "" : "s"}, exact ${growth.exact}`,
      ],
      [
        "capabilities",
        Object.entries(capabilities(deploy))
          .map(([k, v]) => `${k}=${v}`)
          .join(" "),
      ],
    ];
  },
};
