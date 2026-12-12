import {
  easing,
  keyframes,
  path,
  scene,
  type Binding,
  type ColorInput,
} from "motionir";
import {
  apart,
  fits,
  inside,
  legible,
  onStage,
  readableSize,
} from "motionir/expr";
import { check } from "motionir/check";

const metrics = [
  { label: "Ingress 12ms", value: 120, color: "#0284c7" },
  { label: "Compute 48ms", value: 164, color: "#16a34a" },
  { label: "Store 94ms", value: 92, color: "#f59e0b" },
  { label: "Queue 7ms", value: 138, color: "#7c3aed" },
] as const;

export const telemetry = scene(
  { size: [760, 440], duration: 6 },
  (s) => {
    const view = s.choice("view", ["overview", "latency", "errors"]);
    const theme = s.choice("theme", ["light", "dark"]);
    const threshold = s.range("threshold", { min: 10, max: 90, initial: 50 });

    const intro = s.span("intro", { start: 0, duration: 0.5 });
    const bars = s.stagger("bars", {
      count: 4,
      after: intro,
      duration: 0.5,
      step: 0.15,
    });
    const spinner = s.loop("spinner", { period: 1 });

    const themed = (colors: {
      readonly light: ColorInput;
      readonly dark: ColorInput;
    }): Binding<ColorInput> => theme.match(colors);

    const ink = themed({ light: "#0f172a", dark: "#f8fafc" });
    const surface = themed({ light: "#ffffff", dark: "#18181b" });
    const border = themed({ light: "#e2e8f0", dark: "#3f3f46" });

    const backdrop = s.rect("backdrop", {
      size: [760, 440],
      offset: [380, 220],
      fill: themed({ light: "#f1f5f9", dark: "#09090b" }),
    });

    const cluster = s.group(
      "cluster",
      {
        offset: [250, 220],
        opacity: keyframes(intro, [0, 0], [0.5, 1]),
      },
      (g) => {
        const panel = g.rect("panel", {
          size: [440, 396],
          radius: 16,
          fill: surface,
          stroke: { width: 1.5, color: border },
        });
        const header = g.text("header", {
          content: view.match({
            overview: "Cluster Overview",
            latency: "Latency p99",
            errors: "Error Budget",
          }),
          offset: [-92, -162],
          fontSize: 18,
          weight: 700,
          fill: ink,
        });
        const spin = g.path("spinner", {
          segments: path().arc([0, 0], 11, -90, 180),
          offset: [176, -162],
          stroke: {
            width: 2.5,
            color: themed({ light: "#0284c7", dark: "#38bdf8" }),
          },
          rotate: keyframes(spinner, [0, 0], [1, 360]),
          visible: view.is("overview", "latency"),
        });
        const alert = g.group("alert", { offset: [0, -104] }, (a) => {
          const bg = a.rect("bg", {
            size: [396, 48],
            radius: 10,
            fill: themed({ light: "#fef2f2", dark: "#7f1d1d" }),
            stroke: {
              width: 1,
              color: themed({ light: "#fecaca", dark: "#991b1b" }),
            },
          });
          const title = a.text("title", {
            content: "High p99 latency",
            offset: [0, -9],
            fontSize: 13,
            weight: 600,
            fill: themed({ light: "#b91c1c", dark: "#fecaca" }),
          });
          const hint = a.text("hint", {
            content: "Inspect us-east-1 pool",
            offset: [0, 10],
            fontSize: 12,
            fill: themed({ light: "#991b1b", dark: "#f87171" }),
          });
          return { bg, title, hint };
        });
        const chart = g.group(
          "chart",
          { offset: [0, 62], clip: { size: [396, 224], radius: 10 } },
          (c) => {
            const bg = c.rect("bg", {
              size: [396, 224],
              radius: 10,
              fill: themed({ light: "#f8fafc", dark: "#27272a" }),
            });
            const columns = metrics.map((m, i) => {
              const x = -120 + i * 80;
              return c.rect(`bar${i}`, {
                size: keyframes(
                  bars[i]!,
                  [0, [36, 0], easing.out],
                  [0.5, [36, m.value]],
                ),
                offset: keyframes(
                  bars[i]!,
                  [0, [x, 96], easing.out],
                  [0.5, [x, 96 - m.value / 2]],
                ),
                radius: 6,
                fill: m.color,
              });
            });
            const thresholdLine = c.path("threshold", {
              points: [
                [-180, 0],
                [180, 0],
              ],
              offset: keyframes(threshold, [10, [0, 72]], [90, [0, -72]]),
              stroke: { width: 1.5, color: "#0284c7" },
            });
            return { bg, columns, thresholdLine };
          },
        );
        return { panel, header, spinner: spin, alert, chart };
      },
    );

    const legend = s.group("legend", { offset: [606, 220] }, (g) => {
      const panel = g.rect("panel", {
        size: [236, 396],
        radius: 16,
        fill: surface,
        stroke: { width: 1.5, color: border },
      });
      const items = metrics.map((m, i) =>
        g.text(`item${i}`, {
          content: m.label,
          offset: [0, -110 + i * 54],
          fontSize: 13,
          weight: 500,
          fill: themed({ light: "#075985", dark: "#e2e8f0" }),
        }),
      );
      const callout = g.rect("callout", {
        size: [196, 40],
        radius: 8,
        offset: view.match({ errors: [0, -2] }, { default: [0, 132] }),
        fill: themed({ light: "#eff6ff", dark: "#1e3a8a" }),
        stroke: {
          width: 1.5,
          color: themed({ light: "#93c5fd", dark: "#60a5fa" }),
        },
      });
      return { panel, items, callout };
    });

    return { view, theme, threshold, backdrop, cluster, legend };
  },
  (refs) => [
    check(
      "INTENTIONAL BUG: alert hint is unreadable in dark theme",
      legible({
        layers: [refs.cluster.alert.hint],
        background: refs.cluster.alert.bg,
      }),
    ),
    check(
      "INTENTIONAL BUG: callout overlaps legend item in errors view",
      apart(refs.legend.callout, refs.legend.items[2]!),
    ),
    check(
      "Cluster and legend panels stay on stage",
      onStage(refs.cluster.panel).and(onStage(refs.legend.panel)),
    ),
    check(
      "Alert title fits inside banner",
      inside(refs.cluster.alert.title, refs.cluster.alert.bg),
    ),
    check(
      "Alert hint fits inside banner",
      fits(refs.cluster.alert.hint, refs.cluster.alert.bg),
    ),
    check(
      "Cluster header fits inside panel",
      fits(refs.cluster.header, refs.cluster.panel),
    ),
    check(
      "Alert title is legible",
      legible({
        layers: [refs.cluster.alert.title],
        background: refs.cluster.alert.bg,
      }),
    ),
    check(
      "Legend items are legible",
      legible({ layers: refs.legend.items, background: refs.legend.panel }),
    ),
    check(
      "Cluster clears legend and spinner clears header",
      apart(refs.cluster.panel, refs.legend.panel).and(
        apart(refs.cluster.spinner, refs.cluster.header),
      ),
    ),
    check("All text is at least 12px", readableSize()),
  ],
);
