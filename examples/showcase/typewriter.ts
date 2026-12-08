import { easing, keyframes, linear, path, scene, time } from "motionir";
import { legible, onStage } from "motionir/expr";
import { check } from "motionir/prove";

export const typewriter = scene({ size: [540, 260], duration: 5 }, (s) => {
  const ruleIn = s.span("rule-in", { start: 0.15, duration: 0.55 });
  const line1 = s.span("line-1", { start: 0.45, duration: 0.55 });
  const line2 = s.span("line-2", { start: 0.8, duration: 0.55 });
  const wipe = s.span("wipe", { start: 2.3, duration: 0.75 });
  const spin = s.loop("spin", { period: 4 });

  const canvas = s.rect("canvas", {
    size: [540, 260],
    offset: [270, 130],
    fill: "#fafaf9",
  });

  s.rect("accent-rule", {
    size: keyframes(ruleIn, [0, [0, 4], easing.out], [0.55, [440, 4]]),
    offset: keyframes(ruleIn, [0, [50, 62], easing.out], [0.55, [270, 62]]),
    fill: "#18181b",
  });

  s.group(
    "emblem",
    { offset: [472, 42], rotate: keyframes(spin, [0, 0], [4, 360]) },
    (g) => {
      g.path("star", {
        segments: path()
          .move([0, -12])
          .line([3.5, -3.5])
          .line([12, 0])
          .line([3.5, 3.5])
          .line([0, 12])
          .line([-3.5, 3.5])
          .line([-12, 0])
          .line([-3.5, -3.5])
          .close(),
        fill: "#ea580c",
      });
    },
  );

  s.text("eyebrow", {
    content: "ISSUE 04 · MOTION INTERMEDIATE REPRESENTATION",
    offset: [204, 42],
    fontSize: 11,
    weight: 700,
    fill: "#57534e",
  });

  const reveal1 = s.clip(
    "reveal-1",
    { offset: [270, 114], size: [440, 56] },
    (g) => {
      const word = g.text("line-1", {
        content: "PROVE EVERY FRAME.",
        offset: keyframes(line1, [0, [0, 58], easing.out], [0.55, [0, 0]]),
        fontSize: 38,
        weight: 800,
        fill: "#09090b",
      });
      return { word };
    },
  );

  const reveal2 = s.clip(
    "reveal-2",
    { offset: [270, 168], size: [440, 56] },
    (g) => {
      const word = g.text("line-2", {
        content: "SHIP ANY TARGET.",
        offset: keyframes(line2, [0, [0, 58], easing.out], [0.55, [0, 0]]),
        fontSize: 38,
        weight: 800,
        fill: "#ea580c",
      });
      return { word };
    },
  );

  const invertWipe = s.clip(
    "invert-wipe",
    {
      offset: keyframes(wipe, [0, [0, 130], easing.inOut], [0.75, [270, 130]]),
      size: keyframes(wipe, [0, [0, 260], easing.inOut], [0.75, [540, 260]]),
    },
    (g) => {
      const dark = g.rect("dark-bg", {
        size: [540, 260],
        offset: keyframes(wipe, [0, [270, 0], easing.inOut], [0.75, [0, 0]]),
        fill: linear(
          [0, 0],
          [1, 1],
          [
            [0, "#09090b"],
            [1, "#1c1917"],
          ],
        ),
      });
      const alt1 = g.text("alt-1", {
        content: "SVG · LOTTIE · CANVAS",
        offset: keyframes(
          wipe,
          [0, [270, -16], easing.inOut],
          [0.75, [0, -16]],
        ),
        fontSize: 34,
        weight: 800,
        fill: "#fafaf9",
      });
      const alt2 = g.text("alt-2", {
        content: keyframes(
          time,
          [0, "ONE PLAIN JSON IR", easing.step],
          [3.6, "ZERO RUNTIME LAYOUT", easing.step],
        ),
        offset: keyframes(wipe, [0, [270, 26], easing.inOut], [0.75, [0, 26]]),
        fontSize: 16,
        weight: 600,
        fill: "#fb923c",
      });
      return { dark, alt1, alt2 };
    },
  );

  return { canvas, reveal1, reveal2, invertWipe };
});

export const typewriterChecks = [
  check("Canvas stays on stage", onStage(typewriter.refs.canvas)),
  check(
    "Inverted text is legible",
    legible({
      layers: [
        typewriter.refs.invertWipe.alt1,
        typewriter.refs.invertWipe.alt2,
      ],
      background: typewriter.refs.invertWipe.dark,
    }),
  ),
];
