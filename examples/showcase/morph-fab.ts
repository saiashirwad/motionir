import { easing, keyframes, linear, path, scene, time } from "motionir";
import { legible, onStage } from "motionir/expr";
import { check } from "motionir/prove";

export const morphFab = scene({ size: [360, 180], duration: 5 }, (s) => {
  const spin = s.loop("spin", { period: 0.8 });
  const phase = s.choice("phase", ["idle", "loading", "success", "error"], {
    transition: 0.35,
    ease: easing.out,
  });

  s.rect("bg", {
    size: [360, 180],
    offset: [180, 90],
    fill: linear(
      [0, 0],
      [1, 1],
      [
        [0, "#09090b"],
        [1, "#18181b"],
      ],
    ),
  });

  const button = s.clip(
    "button",
    {
      offset: [180, 90],
      size: phase.match({
        idle: [188, 52],
        loading: [52, 52],
        success: [164, 52],
        error: [172, 52],
      }),
      radius: phase.match({ idle: 14, loading: 26, success: 26, error: 12 }),
    },
    (g) => {
      const surface = g.rect("surface", {
        size: phase.match({
          idle: [188, 52],
          loading: [52, 52],
          success: [164, 52],
          error: [172, 52],
        }),
        radius: phase.match({ idle: 14, loading: 26, success: 26, error: 12 }),
        fill: phase.match({
          idle: linear(
            [0, 0],
            [1, 1],
            [
              [0, "#312e81"],
              [1, "#3730a3"],
            ],
          ),
          loading: "#1e293b",
          success: "#14532d",
          error: "#7f1d1d",
        }),
      });

      g.ellipse("ripple", {
        size: [220, 220],
        scale: keyframes(
          time,
          [0, [0.05, 0.05], easing.out],
          [0.65, [1.1, 1.1]],
          [5, [1.1, 1.1]],
        ),
        opacity: keyframes(time, [0, 0.4, easing.out], [0.65, 0], [5, 0]),
        fill: "#ffffff",
      });

      g.path("spinner", {
        segments: path().arc([0, 0], 13, -90, 170),
        stroke: { color: "#ffffff", width: 3 },
        rotate: keyframes(spin, [0, 0], [0.8, 360]),
        visible: phase.is("loading"),
      });

      g.path("check", {
        segments: path().move([-46, 0]).line([-40, 6]).line([-30, -6]),
        stroke: { color: "#ffffff", width: 3 },
        visible: phase.is("success"),
      });

      g.path("cross", {
        segments: path()
          .move([-50, -5])
          .line([-40, 5])
          .move([-40, -5])
          .line([-50, 5]),
        stroke: { color: "#ffffff", width: 3 },
        visible: phase.is("error"),
      });

      const label = g.text("label", {
        content: phase.match({
          idle: "Deploy Release",
          loading: "",
          success: "Published",
          error: "Retry Deploy",
        }),
        offset: phase.match({
          idle: [0, 0],
          loading: [0, 0],
          success: [12, 0],
          error: [12, 0],
        }),
        scale: keyframes(time, [0, [0.92, 0.92], easing.back], [0.45, [1, 1]]),
        fontSize: 15,
        weight: 600,
        fill: "#ffffff",
        visible: phase.is("idle", "success", "error"),
      });

      return { surface, label };
    },
  );

  return { button, phase };
});

export const morphFabChecks = [
  check("Button surface stays on stage", onStage(morphFab.refs.button.surface)),
  check(
    "Label is legible",
    legible({
      layers: [morphFab.refs.button.label],
      background: morphFab.refs.button.surface,
    }),
  ),
];
