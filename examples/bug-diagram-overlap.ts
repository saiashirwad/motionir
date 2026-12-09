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

    const backdrop = s.rect("backdrop", {
      size: [520, 260],
      offset: [260, 130],
      fill: backdropFill,
    });

    const title = s.text("title", {
      content: "Service Pipeline",
      offset: [0, 32],
      fontSize: 18,
      weight: 700,
      fill: ink,
    });
    s.align([title], { x: "center" });

    const card = {
      padding: [20, 12] as const,
      radius: 10,
      fill: cardFill,
      stroke: { width: 1.5, color: strokeColor },
      labelFill: ink,
      fontSize: 13,
      weight: 600,
    };

    const nodes = s.stack(
      "nodes",
      { direction: "row", gap: 48, offset: [260, 86] },
      (row) => ({
        gateway: row.box("gateway", { ...card, label: "Gateway" }),
        worker: row.box("worker", {
          ...card,
          size: [108, 44],
          label: density.match({
            compact: "Worker",
            verbose: "Distributed Worker Pool",
          }),
        }),
        storage: row.box("storage", { ...card, label: "Storage" }),
      }),
    );

    const callout = s.attach(
      s.box("callout", {
        ...card,
        padding: [27, 12],
        label: "Queue active",
        fill: theme.match({ dark: "#1e293b", light: "#e2e8f0" }),
      }),
      nodes,
      { side: "bottom", gap: 48 },
    );

    const packet = s.rect("packet", {
      size: [28, 16],
      radius: 8,
      offset: keyframes(time, [0, [96, 0]], [4, [424, 0]]),
      fill: theme.match({ dark: "#38bdf8", light: "#0284c7" }),
    });
    s.align([packet], { y: "center", to: callout });

    return {
      theme,
      density,
      backdrop,
      title,
      gateway: nodes.gateway,
      worker: nodes.worker,
      storage: nodes.storage,
      callout,
      packet,
    };
  },
  ({ backdrop, title, gateway, worker, storage, callout, packet }) => [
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
  ],
);
