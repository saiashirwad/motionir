import { apart, fits, legible, onStage, readableSize } from "motionir/expr";
import { check } from "motionir/prove";
import {
  choiceCheck,
  durationCheck,
  layerCheck,
  proveIf,
  sizeCheck,
} from "./helpers.ts";
import type { BenchmarkTask, PlannedProveCheck, ShapeCheck } from "./types.ts";

const brokenDiagramScene = `import { keyframes, scene, time } from "motionir";

export const pipelineDiagram = scene({ size: [520, 260], duration: 4 }, (s) => {
  const theme = s.choice("theme", ["dark", "light"]);
  const density = s.choice("density", ["compact", "verbose"]);

  const backdropFill = theme.match({ dark: "#09090b", light: "#f1f5f9" });
  const cardFill = theme.match({ dark: "#18181b", light: "#ffffff" });
  const strokeColor = theme.match({ dark: "#3f3f46", light: "#cbd5e1" });
  const ink = theme.match({ dark: "#fafafa", light: "#0f172a" });
  const linkColor = theme.match({ dark: "#52525b", light: "#94a3b8" });

  s.rect("backdrop", {
    size: [520, 260],
    offset: [260, 130],
    fill: backdropFill,
  });

  s.text("title", {
    content: "Service Pipeline",
    offset: [260, 32],
    fontSize: 18,
    weight: 700,
    fill: ink,
  });

  s.group("gateway", { offset: [96, 86] }, (g) => {
    g.rect("gatewayBox", {
      size: [108, 44],
      radius: 10,
      fill: cardFill,
      stroke: { width: 1.5, color: strokeColor },
    });
    g.text("gatewayLabel", {
      content: "Gateway",
      fontSize: 13,
      weight: 600,
      fill: ink,
    });
  });

  s.group("worker", { offset: [260, 86] }, (g) => {
    g.rect("workerBox", {
      size: [108, 44],
      radius: 10,
      fill: cardFill,
      stroke: { width: 1.5, color: strokeColor },
    });
    g.text("workerLabel", {
      content: density.match({
        compact: "Worker",
        verbose: "Distributed Worker Pool",
      }),
      fontSize: 13,
      weight: 600,
      fill: ink,
    });
  });

  s.group("storage", { offset: [424, 86] }, (g) => {
    g.rect("storageBox", {
      size: [108, 44],
      radius: 10,
      fill: cardFill,
      stroke: { width: 1.5, color: strokeColor },
    });
    g.text("storageLabel", {
      content: "Storage",
      fontSize: 13,
      weight: 600,
      fill: ink,
    });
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

  s.group("callout", { offset: [260, 178] }, (g) => {
    g.rect("calloutBox", {
      size: [136, 42],
      radius: 10,
      fill: theme.match({ dark: "#1e293b", light: "#e2e8f0" }),
      stroke: { width: 1.5, color: strokeColor },
    });
    g.text("calloutLabel", {
      content: "Queue active",
      fontSize: 13,
      weight: 600,
      fill: ink,
    });
  });

  s.rect("packet", {
    size: [28, 16],
    radius: 8,
    offset: keyframes(time, [0, [96, 178]], [4, [424, 178]]),
    fill: theme.match({ dark: "#38bdf8", light: "#0284c7" }),
  });

  return { theme, density };
});
`;

export const fixTasks: ReadonlyArray<BenchmarkTask> = [
  {
    id: "fix-diagram-overlap",
    title: "Fix Pipeline Diagram Overlap and Label Overflow",
    track: "fix",
    category: "diagram-layout",
    initialScene: brokenDiagramScene,
    brief: [
      "Fix the two defects in `scene.ts` while preserving the existing diagram structure, canvas (`520×260`, `4s`), and static `theme`/`density` choices:",
      "- Keep `packet` traveling cleanly from `gateway` to `storage` on stage without ever overlapping `calloutBox` or any node boxes/labels.",
      "- Ensure `workerLabel` fits inside `workerBox` in both `compact` and `verbose` densities.",
      "- Preserve legibility (`>= 4.5:1`), non-overlapping node boxes, and minimum 12px text size.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const backdrop = layerCheck(ir, "backdrop", "rect");
      const title = layerCheck(ir, "title", "text");
      const gatewayBox = layerCheck(ir, "gatewayBox", "rect");
      const gatewayLabel = layerCheck(ir, "gatewayLabel", "text");
      const workerBox = layerCheck(ir, "workerBox", "rect");
      const workerLabel = layerCheck(ir, "workerLabel", "text");
      const storageBox = layerCheck(ir, "storageBox", "rect");
      const storageLabel = layerCheck(ir, "storageLabel", "text");
      const calloutBox = layerCheck(ir, "calloutBox", "rect");
      const calloutLabel = layerCheck(ir, "calloutLabel", "text");
      const packet = layerCheck(ir, "packet");

      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 520, 260),
        durationCheck(ir, 4),
        choiceCheck(ir, "theme", ["dark", "light"]),
        choiceCheck(ir, "density", ["compact", "verbose"]),
        backdrop.check,
        title.check,
        gatewayBox.check,
        gatewayLabel.check,
        workerBox.check,
        workerLabel.check,
        storageBox.check,
        storageLabel.check,
        calloutBox.check,
        calloutLabel.check,
        packet.check,
      ];

      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Packet badge never overlaps callout box",
          [
            ["packet", packet.id],
            ["calloutBox", calloutBox.id],
          ],
          () => apart(packet.id!, calloutBox.id!),
        ),
        proveIf(
          "Worker label fits inside worker box in both densities",
          [
            ["workerLabel", workerLabel.id],
            ["workerBox", workerBox.id],
          ],
          () => fits(workerLabel.id!, workerBox.id!),
        ),
        proveIf(
          "Nodes, callout box, and packet stay on stage",
          [
            ["gatewayBox", gatewayBox.id],
            ["workerBox", workerBox.id],
            ["storageBox", storageBox.id],
            ["calloutBox", calloutBox.id],
            ["packet", packet.id],
          ],
          () =>
            onStage(gatewayBox.id!)
              .and(onStage(workerBox.id!))
              .and(onStage(storageBox.id!))
              .and(onStage(calloutBox.id!))
              .and(onStage(packet.id!)),
        ),
        proveIf(
          "Service nodes and callout box never collide",
          [
            ["gatewayBox", gatewayBox.id],
            ["workerBox", workerBox.id],
            ["storageBox", storageBox.id],
            ["calloutBox", calloutBox.id],
          ],
          () =>
            apart(
              gatewayBox.id!,
              workerBox.id!,
              storageBox.id!,
              calloutBox.id!,
            ),
        ),
        proveIf(
          "All diagram labels are legible in both themes",
          [
            ["title", title.id],
            ["backdrop", backdrop.id],
            ["gatewayLabel", gatewayLabel.id],
            ["gatewayBox", gatewayBox.id],
            ["workerLabel", workerLabel.id],
            ["workerBox", workerBox.id],
            ["storageLabel", storageLabel.id],
            ["storageBox", storageBox.id],
            ["calloutLabel", calloutLabel.id],
            ["calloutBox", calloutBox.id],
          ],
          () =>
            legible({ layers: [title.id!], background: backdrop.id! })
              .and(
                legible({
                  layers: [gatewayLabel.id!],
                  background: gatewayBox.id!,
                }),
              )
              .and(
                legible({
                  layers: [workerLabel.id!],
                  background: workerBox.id!,
                }),
              )
              .and(
                legible({
                  layers: [storageLabel.id!],
                  background: storageBox.id!,
                }),
              )
              .and(
                legible({
                  layers: [calloutLabel.id!],
                  background: calloutBox.id!,
                }),
              ),
        ),
        {
          kind: "check",
          check: check("Text is at least 12px", readableSize({ min: 12 })),
        },
      ];
      return { shapeChecks, proveChecks };
    },
  },
];
