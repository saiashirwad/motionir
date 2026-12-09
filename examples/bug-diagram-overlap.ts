import { keyframes, scene, time } from "motionir";
import { apart, fits, legible, onStage, readableSize } from "motionir/expr";
import { check } from "motionir/prove";

export const bugDiagramOverlap = scene(
  { size: [520, 260], duration: 4 },
  (s) => {
    const theme = s.choice("theme", ["dark", "light"]);
    const density = s.choice("density", ["compact", "verbose"]);

    const backdropFill = theme.match({ dark: "#09090b", light: "#f1f5f9" });
    const cardFill = theme.match({ dark: "#18181b", light: "#ffffff" });
    const strokeColor = theme.match({ dark: "#3f3f46", light: "#cbd5e1" });
    const ink = theme.match({ dark: "#fafafa", light: "#0f172a" });
    const linkColor = theme.match({ dark: "#52525b", light: "#94a3b8" });

    const backdrop = s.rect("backdrop", {
      size: [520, 260],
      offset: [260, 130],
      fill: backdropFill,
    });

    const title = s.text("title", {
      content: "Service Pipeline",
      offset: [260, 32],
      fontSize: 18,
      weight: 700,
      fill: ink,
    });

    const gateway = s.group("gateway", { offset: [96, 86] }, (g) => {
      const box = g.rect("box", {
        size: [108, 44],
        radius: 10,
        fill: cardFill,
        stroke: { width: 1.5, color: strokeColor },
      });
      const label = g.text("label", {
        content: "Gateway",
        fontSize: 13,
        weight: 600,
        fill: ink,
      });
      return { box, label };
    });

    const worker = s.group("worker", { offset: [260, 86] }, (g) => {
      const box = g.rect("box", {
        size: [108, 44],
        radius: 10,
        fill: cardFill,
        stroke: { width: 1.5, color: strokeColor },
      });
      const label = g.text("label", {
        content: density.match({
          compact: "Worker",
          verbose: "Distributed Worker Pool",
        }),
        fontSize: 13,
        weight: 600,
        fill: ink,
      });
      return { box, label };
    });

    const storage = s.group("storage", { offset: [424, 86] }, (g) => {
      const box = g.rect("box", {
        size: [108, 44],
        radius: 10,
        fill: cardFill,
        stroke: { width: 1.5, color: strokeColor },
      });
      const label = g.text("label", {
        content: "Storage",
        fontSize: 13,
        weight: 600,
        fill: ink,
      });
      return { box, label };
    });

    s.path("linkGw", {
      points: [
        [150, 86],
        [206, 86],
      ],
      stroke: { width: 2, color: linkColor },
    });
    s.path("linkWs", {
      points: [
        [314, 86],
        [370, 86],
      ],
      stroke: { width: 2, color: linkColor },
    });

    const callout = s.group("callout", { offset: [260, 178] }, (g) => {
      const box = g.rect("box", {
        size: [136, 42],
        radius: 10,
        fill: theme.match({ dark: "#1e293b", light: "#e2e8f0" }),
        stroke: { width: 1.5, color: strokeColor },
      });
      const label = g.text("label", {
        content: "Queue active",
        fontSize: 13,
        weight: 600,
        fill: ink,
      });
      return { box, label };
    });

    const packet = s.rect("packet", {
      size: [28, 16],
      radius: 8,
      offset: keyframes(time, [0, [96, 178]], [4, [424, 178]]),
      fill: theme.match({ dark: "#38bdf8", light: "#0284c7" }),
    });

    return {
      theme,
      density,
      backdrop,
      title,
      gateway,
      worker,
      storage,
      callout,
      packet,
    };
  },
);

const { backdrop, title, gateway, worker, storage, callout, packet } =
  bugDiagramOverlap.refs;

export const bugDiagramOverlapChecks = [
  check(
    "BUG: packet badge never overlaps callout box",
    apart(packet, callout.box),
  ),
  check(
    "BUG: worker label fits inside worker box",
    fits(worker.label, worker.box),
  ),
  check(
    "All diagram nodes and packet stay on stage",
    onStage(gateway.box)
      .and(onStage(worker.box))
      .and(onStage(storage.box))
      .and(onStage(callout.box))
      .and(onStage(packet)),
  ),
  check(
    "All diagram text is legible in both themes",
    legible({ layers: [title], background: backdrop })
      .and(legible({ layers: [gateway.label], background: gateway.box }))
      .and(legible({ layers: [worker.label], background: worker.box }))
      .and(legible({ layers: [storage.label], background: storage.box }))
      .and(legible({ layers: [callout.label], background: callout.box })),
  ),
  check(
    "Service nodes and callout box never collide",
    apart(gateway.box, worker.box, storage.box, callout.box),
  ),
  check("All text is at least 12px", readableSize()),
];
