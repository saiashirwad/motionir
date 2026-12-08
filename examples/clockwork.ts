import { easing, keyframes, linear, radial, scene, time } from "motionir";
import { inside, legible, onStage, within } from "motionir/expr";
import { check } from "motionir/prove";

export const clockwork = scene({ size: [300, 300], duration: 12 }, (s) => {
  const secLoop = s.loop("sec-loop", { period: 6 });
  const theme = s.choice("theme", ["obsidian", "ivory"]);

  s.rect("bg", {
    size: [300, 300],
    offset: [150, 150],
    fill: theme.match({ obsidian: "#09090b", ivory: "#f1f5f9" }),
  });

  const bezel = s.group("watch", { offset: [150, 150] }, (g) => {
    const rim = g.ellipse("rim", {
      size: [244, 244],
      fill: linear(
        [0, 0],
        [1, 1],
        [
          [0, "#94a3b8"],
          [0.5, "#e2e8f0"],
          [1, "#475569"],
        ],
      ),
    });
    const dial = g.ellipse("dial", {
      size: [224, 224],
      fill: theme.match({
        obsidian: radial([0.5, 0.45], 0.6, [
          [0, "#1e293b"],
          [1, "#020617"],
        ]),
        ivory: radial([0.5, 0.45], 0.6, [
          [0, "#ffffff"],
          [1, "#e2e8f0"],
        ]),
      }),
      stroke: { color: "#64748b44", width: 1 },
    });

    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      const angle = i * 6;
      g.group(`mark-${i}`, { rotate: angle }, (m) => {
        m.rect("tick", {
          size: major ? [3, 14] : [1.2, 6],
          radius: 1,
          offset: [0, major ? -96 : -100],
          fill: major
            ? theme.match({ obsidian: "#f8fafc", ivory: "#0f172a" })
            : theme.match({ obsidian: "#475569", ivory: "#94a3b8" }),
        });
      });
    }

    const dateWin = g.clip(
      "date-window",
      { offset: [54, 0], size: [28, 22], radius: 4 },
      (d) => {
        const card = d.rect("box", {
          size: [28, 22],
          radius: 4,
          fill: theme.match({ obsidian: "#0f172a", ivory: "#f8fafc" }),
          stroke: { color: "#64748b", width: 1 },
        });
        const day = d.text("day", {
          content: keyframes(
            time,
            [0, "07", easing.step],
            [6, "08", easing.step],
          ),
          fontSize: 12,
          weight: 700,
          fill: theme.match({ obsidian: "#f8fafc", ivory: "#0f172a" }),
        });
        return { card, day };
      },
    );

    const hourHand = g.group(
      "hour",
      { rotate: keyframes(time, [0, 300], [12, 330]) },
      (h) => {
        h.rect("blade", {
          size: [6, 58],
          radius: 3,
          offset: [0, -24],
          fill: theme.match({ obsidian: "#f8fafc", ivory: "#0f172a" }),
        });
      },
    );

    const minuteHand = g.group(
      "minute",
      { rotate: keyframes(time, [0, 30], [12, 102]) },
      (m) => {
        m.rect("blade", {
          size: [4, 82],
          radius: 2,
          offset: [0, -34],
          fill: theme.match({ obsidian: "#cbd5e1", ivory: "#334155" }),
        });
      },
    );

    const secondHand = g.group(
      "second",
      { rotate: keyframes(secLoop, [0, 0], [6, 360]) },
      (sec) => {
        sec.rect("needle", {
          size: [2, 108],
          radius: 1,
          offset: [0, -34],
          fill: "#ef4444",
        });
        sec.ellipse("counter", {
          size: [8, 8],
          offset: [0, 22],
          fill: "#ef4444",
        });
      },
    );

    g.ellipse("pin", {
      size: [10, 10],
      fill: "#ef4444",
      stroke: { color: "#ffffff", width: 2 },
    });

    return { rim, dial, dateWin, hourHand, minuteHand, secondHand };
  });

  return { bezel, theme };
});

export const clockworkChecks = [
  check("Watch stays on stage", onStage(clockwork.refs.bezel.rim)),
  check(
    "Date stays inside window",
    inside(clockwork.refs.bezel.dateWin.day, clockwork.refs.bezel.dateWin.card),
  ),
  check(
    "Date is legible",
    legible({
      layers: [clockwork.refs.bezel.dateWin.day],
      background: clockwork.refs.bezel.dateWin.card,
    }),
  ),
  check(
    "Second hand sweeps 0-360",
    within(clockwork.refs.bezel.secondHand, "rotate", [0, 360]),
  ),
];
