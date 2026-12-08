import { easing, keyframes, linear, scene, time } from "motionir";
import { apart, inside, legible, onStage } from "motionir/expr";
import { check } from "motionir/prove";

export const kanban = scene({ size: [520, 280], duration: 4.5 }, (s) => {
  const lift = s.span("lift", { start: 0.6, duration: 0.35 });
  const glide = s.span("glide", { after: lift, duration: 0.9 });
  const drop = s.span("drop", { after: glide, duration: 0.35 });
  const settle = s.span("settle", { start: 1.0, duration: 0.55 });

  s.rect("bg", {
    size: [520, 280],
    offset: [260, 140],
    fill: "#09090b",
  });

  const colA = s.group("col-todo", { offset: [138, 144] }, (g) => {
    const frame = g.rect("frame", {
      size: [224, 232],
      radius: 14,
      fill: "#18181b",
      stroke: { color: "#27272a", width: 1 },
    });
    const header = g.text("title", {
      content: "IN PROGRESS",
      offset: [-42, -94],
      fontSize: 11,
      weight: 700,
      fill: "#a1a1aa",
    });
    const countBg = g.rect("count-bg", {
      size: [24, 20],
      radius: 10,
      offset: [84, -94],
      fill: "#27272a",
    });
    const count = g.text("count", {
      content: keyframes(time, [0, "2", easing.step], [1.85, "1", easing.step]),
      offset: [84, -94],
      fontSize: 11,
      weight: 700,
      fill: "#f4f4f5",
    });

    const card2 = g.group(
      "card-2",
      {
        offset: keyframes(settle, [0, [0, 34], easing.inOut], [0.55, [0, -40]]),
      },
      (c) => {
        const surface = c.rect("surface", {
          size: [196, 62],
          radius: 10,
          fill: "#27272a",
          stroke: { color: "#3f3f46", width: 1 },
        });
        c.rect("pill", {
          size: [44, 6],
          radius: 3,
          offset: [-60, -14],
          fill: "#38bdf8",
        });
        const label = c.text("label", {
          content: "SVG SMIL lower",
          offset: [-14, 6],
          fontSize: 13,
          weight: 600,
          fill: "#f4f4f5",
        });
        return { surface, label };
      },
    );

    return { frame, header, countBg, count, card2 };
  });

  const colB = s.group("col-done", { offset: [382, 144] }, (g) => {
    const frame = g.rect("frame", {
      size: [224, 232],
      radius: 14,
      fill: "#18181b",
      stroke: { color: "#27272a", width: 1 },
    });
    const header = g.text("title", {
      content: "DONE",
      offset: [-68, -94],
      fontSize: 11,
      weight: 700,
      fill: "#4ade80",
    });
    const countBg = g.rect("count-bg", {
      size: [24, 20],
      radius: 10,
      offset: [84, -94],
      fill: "#14532d",
    });
    const count = g.text("count", {
      content: keyframes(time, [0, "1", easing.step], [1.85, "2", easing.step]),
      offset: [84, -94],
      fontSize: 11,
      weight: 700,
      fill: "#dcfce7",
    });

    g.rect("slot-ghost", {
      size: [196, 62],
      radius: 10,
      offset: [0, 34],
      stroke: { color: "#22c55e88", width: 1.5 },
      opacity: keyframes(
        time,
        [0, 0, easing.step],
        [0.95, 1, easing.out],
        [1.85, 1, easing.out],
        [2.1, 0],
      ),
    });

    const cardDone = g.group("card-done", { offset: [0, -40] }, (c) => {
      const surface = c.rect("surface", {
        size: [196, 62],
        radius: 10,
        fill: "#27272a",
        stroke: { color: "#3f3f46", width: 1 },
      });
      c.rect("pill", {
        size: [44, 6],
        radius: 3,
        offset: [-60, -14],
        fill: "#4ade80",
      });
      const label = c.text("label", {
        content: "Target contract",
        offset: [-14, 6],
        fontSize: 13,
        weight: 600,
        fill: "#f4f4f5",
      });
      return { surface, label };
    });

    return { frame, header, countBg, count, cardDone };
  });

  const dragged = s.group(
    "dragged-card",
    {
      offset: keyframes(
        time,
        [0, [138, 104], easing.step],
        [0.6, [138, 104], easing.out],
        [0.95, [144, 96], easing.inOut],
        [1.85, [388, 170], easing.out],
        [2.2, [382, 178]],
      ),
      rotate: keyframes(
        time,
        [0, 0, easing.step],
        [0.6, 0, easing.out],
        [0.95, -4, easing.inOut],
        [1.85, 3, easing.out],
        [2.2, 0],
      ),
      scale: keyframes(
        time,
        [0, [1, 1], easing.step],
        [0.6, [1, 1], easing.out],
        [0.95, [1.06, 1.06], easing.inOut],
        [1.85, [1.06, 1.06], easing.out],
        [2.2, [1, 1]],
      ),
    },
    (c) => {
      const surface = c.rect("surface", {
        size: [196, 62],
        radius: 10,
        fill: linear(
          [0, 0],
          [1, 1],
          [
            [0, "#312e81"],
            [1, "#1e1b4b"],
          ],
        ),
        stroke: { color: "#818cf8", width: 1.5 },
      });
      c.rect("pill", {
        size: [44, 6],
        radius: 3,
        offset: [-60, -14],
        fill: keyframes(drop, [0, "#a5b4fc"], [0.35, "#4ade80"]),
      });
      const label = c.text("label", {
        content: "Lottie compiler",
        offset: [-14, 6],
        fontSize: 13,
        weight: 600,
        fill: "#f8fafc",
      });
      return { surface, label };
    },
  );

  return { colA, colB, dragged };
});

export const kanbanChecks = [
  check(
    "Columns never overlap",
    apart(kanban.refs.colA.frame, kanban.refs.colB.frame),
  ),
  check("Dragged card stays on stage", onStage(kanban.refs.dragged)),
  check(
    "Dragged label stays inside card",
    inside(kanban.refs.dragged.label, kanban.refs.dragged.surface),
  ),
  check(
    "Dragged label is legible",
    legible({
      layers: [kanban.refs.dragged.label],
      background: kanban.refs.dragged.surface,
    }),
  ),
];
