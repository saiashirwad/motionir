import { apart, fits, legible, onStage, readableSize } from "motionir/expr";
import { check } from "motionir/prove";
import { fixTasks } from "./fix-tasks.ts";
import {
  choiceCheck,
  durationCheck,
  layerCheck,
  loopCheck,
  proveIf,
  sizeCheck,
} from "./helpers.ts";
import type { BenchmarkTask, PlannedProveCheck, ShapeCheck } from "./types.ts";

type AuthorTaskDraft = Omit<BenchmarkTask, "track">;

const rawAuthorTasks: ReadonlyArray<AuthorTaskDraft> = [
  {
    id: "arch-pipeline",
    title: "Animated Three-Stage Architecture Pipeline",
    category: "architecture-diagram",
    brief: [
      "Build an animated 3-stage architecture diagram scene in `scene.ts` (export one `scene`).",
      "- Canvas: `560×280`, duration: `4` seconds, fonts: `[...inter, ...notoSansJP]`.",
      "- Params: static choices `theme` (`dark`, `light`) and `locale` (`en`, `ja`).",
      "- Clocks: a `loop` clock driving a traveling request packet from gateway to storage.",
      "- Layers (exact names or nested uniquely under a group):",
      "  - `backdrop`: full-stage rect.",
      "  - `title`: localized diagram title (`Request Pipeline` / `リクエスト経路`).",
      "  - Three service nodes (`gatewayBox` + `gatewayLabel`, `workerBox` + `workerLabel`, `storageBox` + `storageLabel`) connected by path links.",
      "  - `packet`: traveling dot/badge moving along the pipeline bus without overlapping any node boxes or text.",
      "- Design constraints: all boxes and `packet` stay on stage; node labels fit inside their boxes in both `en` and `ja`; service node boxes never collide; `packet` and labels never overlap; all text is WCAG AA legible against its background and at least 12px.",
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
      const packet = layerCheck(ir, "packet");

      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 560, 280),
        durationCheck(ir, 4),
        choiceCheck(ir, "theme", ["dark", "light"]),
        choiceCheck(ir, "locale", ["en", "ja"]),
        loopCheck(ir),
        backdrop.check,
        title.check,
        gatewayBox.check,
        gatewayLabel.check,
        workerBox.check,
        workerLabel.check,
        storageBox.check,
        storageLabel.check,
        packet.check,
      ];

      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Service nodes and packet stay on stage",
          [
            ["gatewayBox", gatewayBox.id],
            ["workerBox", workerBox.id],
            ["storageBox", storageBox.id],
            ["packet", packet.id],
          ],
          () =>
            onStage(gatewayBox.id!)
              .and(onStage(workerBox.id!))
              .and(onStage(storageBox.id!))
              .and(onStage(packet.id!)),
        ),
        proveIf(
          "Node labels fit inside their boxes in both locales",
          [
            ["gatewayLabel", gatewayLabel.id],
            ["gatewayBox", gatewayBox.id],
            ["workerLabel", workerLabel.id],
            ["workerBox", workerBox.id],
            ["storageLabel", storageLabel.id],
            ["storageBox", storageBox.id],
          ],
          () =>
            fits(gatewayLabel.id!, gatewayBox.id!)
              .and(fits(workerLabel.id!, workerBox.id!))
              .and(fits(storageLabel.id!, storageBox.id!)),
        ),
        proveIf(
          "Service node boxes stay apart",
          [
            ["gatewayBox", gatewayBox.id],
            ["workerBox", workerBox.id],
            ["storageBox", storageBox.id],
          ],
          () => apart(gatewayBox.id!, workerBox.id!, storageBox.id!),
        ),
        proveIf(
          "Packet and labels never overlap",
          [
            ["packet", packet.id],
            ["title", title.id],
            ["gatewayLabel", gatewayLabel.id],
            ["workerLabel", workerLabel.id],
            ["storageLabel", storageLabel.id],
          ],
          () =>
            apart(packet.id!, title.id!)
              .and(apart(packet.id!, gatewayLabel.id!))
              .and(apart(packet.id!, workerLabel.id!))
              .and(apart(packet.id!, storageLabel.id!)),
        ),
        proveIf(
          "Title and node labels are legible in both themes",
          [
            ["title", title.id],
            ["backdrop", backdrop.id],
            ["gatewayLabel", gatewayLabel.id],
            ["gatewayBox", gatewayBox.id],
            ["workerLabel", workerLabel.id],
            ["workerBox", workerBox.id],
            ["storageLabel", storageLabel.id],
            ["storageBox", storageBox.id],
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

export const authorTasks: ReadonlyArray<BenchmarkTask> = rawAuthorTasks.map(
  (task) => ({ ...task, track: "author" }),
);

export { fixTasks };

export const tasks: ReadonlyArray<BenchmarkTask> = [
  ...authorTasks,
  ...fixTasks,
];

export const taskById = (id: string): BenchmarkTask | undefined =>
  tasks.find((task) => task.id === id);
