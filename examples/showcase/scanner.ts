import { easing, keyframes, linear, path, scene, time } from "motionir";
import { inside, legible, onStage } from "motionir/expr";
import { check } from "motionir/prove";

const qrModules: ReadonlyArray<readonly [number, number]> = [
  [-2, -2],
  [-1, -2],
  [0, -2],
  [2, -2],
  [-2, -1],
  [0, -1],
  [1, -1],
  [-2, 0],
  [-1, 0],
  [1, 0],
  [2, 0],
  [-1, 1],
  [0, 1],
  [2, 1],
  [-2, 2],
  [0, 2],
  [1, 2],
  [2, 2],
];

export const scanner = scene({ size: [340, 340], duration: 4 }, (s) => {
  const sweep = s.loop("sweep", { period: 2 });
  const verify = s.span("verify", { start: 2.2, duration: 0.6 });

  s.rect("bg", { size: [340, 340], offset: [170, 170], fill: "#020617" });

  const frame = s.group("frame", { offset: [170, 152] }, (g) => {
    const brackets = [
      path().move([-92, -62]).line([-92, -92]).line([-62, -92]),
      path().move([62, -92]).line([92, -92]).line([92, -62]),
      path().move([92, 62]).line([92, 92]).line([62, 92]),
      path().move([-62, 92]).line([-92, 92]).line([-92, 62]),
    ];
    brackets.forEach((seg, i) => {
      g.path(`corner-${i}`, {
        segments: seg,
        stroke: {
          width: 4,
          color: keyframes(verify, [0, "#38bdf8"], [0.6, "#22c55e"]),
        },
      });
    });

    g.clip("viewport", { size: [164, 164], radius: 14 }, (v) => {
      v.rect("pad", { size: [164, 164], radius: 14, fill: "#0f172a" });

      qrModules.forEach(([mx, my], i) => {
        v.rect(`qr-${i}`, {
          size: [18, 18],
          radius: 3,
          offset: [mx * 24, my * 24],
          fill: "#e2e8f0",
          opacity: keyframes(verify, [0, 0.9], [0.6, 0.2]),
        });
      });

      v.group(
        "laser",
        {
          offset: keyframes(
            sweep,
            [0, [0, -78], easing.inOut],
            [1, [0, 78], easing.inOut],
            [2, [0, -78]],
          ),
          opacity: keyframes(verify, [0, 1], [0.3, 0]),
        },
        (l) => {
          l.rect("trail", {
            size: [164, 34],
            offset: [0, -17],
            fill: linear(
              [0, 0],
              [0, 1],
              [
                [0, "#38bdf800"],
                [1, "#38bdf866"],
              ],
            ),
          });
          l.rect("beam", { size: [164, 3], fill: "#7dd3fc" });
        },
      );

      v.clip(
        "verified-reveal",
        {
          shape: "ellipse",
          size: keyframes(verify, [0, [0, 0], easing.out], [0.6, [240, 240]]),
        },
        (r) => {
          r.rect("ok-fill", {
            size: [164, 164],
            fill: linear(
              [0, 0],
              [1, 1],
              [
                [0, "#15803d"],
                [1, "#166534"],
              ],
            ),
          });
          r.ellipse("ok-ring", {
            size: [68, 68],
            stroke: { color: "#bbf7d0", width: 3.5 },
          });
          r.path("ok-check", {
            segments: path().move([-16, 1]).line([-4, 13]).line([18, -11]),
            stroke: { color: "#ffffff", width: 4.5 },
          });
        },
      );
    });
  });

  const status = s.group("status", { offset: [170, 294] }, (g) => {
    const pill = g.rect("pill", {
      size: [176, 32],
      radius: 16,
      fill: keyframes(verify, [0, "#1e293b"], [0.6, "#14532d"]),
    });
    const text = g.text("label", {
      content: keyframes(
        time,
        [0, "SCANNING CODE...", easing.step],
        [2.4, "IDENTITY VERIFIED", easing.step],
      ),
      fontSize: 12,
      weight: 700,
      fill: "#f8fafc",
    });
    return { pill, text };
  });

  return { frame, status };
});

export const scannerChecks = [
  check("Scanner frame stays on stage", onStage(scanner.refs.frame)),
  check(
    "Status label stays inside pill",
    inside(scanner.refs.status.text, scanner.refs.status.pill),
  ),
  check(
    "Status label is legible",
    legible({
      layers: [scanner.refs.status.text],
      background: scanner.refs.status.pill,
    }),
  ),
];
