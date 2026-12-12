import {
  easing,
  keyframes,
  path,
  scene,
  time,
  type Binding,
  type ColorInput,
} from "motionir";
import {
  apart,
  fits,
  legible,
  onStage,
  readableSize,
  within,
} from "motionir/expr";
import { check } from "motionir/check";

const badgeSvg = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><rect width="28" height="28" rx="6" fill="#0284c7"/><path d="M7 14h14M16 9l5 5-5 5" stroke="#fff" stroke-width="2" fill="none"/></svg>',
)}`;

const laneNames = [
  { id: "client", label: "Client", x: -190 },
  { id: "broker", label: "Broker", x: 0 },
  { id: "worker", label: "Worker", x: 190 },
] as const;

export const protocol = scene(
  { size: [680, 380], duration: 6 },
  (s) => {
    const mode = s.choice("mode", ["sync", "async"]);
    const theme = s.choice("theme", ["light", "dark"]);
    const zoom = s.range("zoom", { min: 0.85, max: 1.2, initial: 1 });

    const intro = s.span("intro", { start: 0, duration: 0.5 });
    const steps = s.stagger("steps", {
      count: 3,
      after: intro,
      duration: 0.6,
      step: 0.9,
    });
    const heartbeat = s.loop("heartbeat", { period: 1.2 });

    const themed = (colors: {
      readonly light: ColorInput;
      readonly dark: ColorInput;
    }): Binding<ColorInput> => theme.match(colors);

    const ink = themed({ light: "#0f172a", dark: "#f8fafc" });
    const card = themed({ light: "#ffffff", dark: "#1e293b" });
    const line = themed({ light: "#cbd5e1", dark: "#475569" });
    const accent = themed({ light: "#0369a1", dark: "#38bdf8" });

    const backdrop = s.rect("backdrop", {
      size: [680, 380],
      offset: [340, 190],
      fill: themed({ light: "#f8fafc", dark: "#0f172a" }),
    });

    const badge = s.group(
      "badge",
      {
        offset: [78, 34],
        scale: keyframes(intro, [0, [0.85, 0.85], easing.back], [0.5, [1, 1]]),
      },
      (g) => {
        g.image("icon", { src: badgeSvg, size: [28, 28], offset: [-42, 0] });
        const title = g.text("title", {
          content: "RPC Frame",
          offset: [16, 0],
          fontSize: 16,
          weight: 600,
          fill: ink,
        });
        return { title };
      },
    );

    const lanes = s.group(
      "lanes",
      {
        offset: [340, 180],
        scale: keyframes(zoom, [0.85, [0.85, 0.85]], [1.2, [1.2, 1.2]]),
      },
      (g) => {
        const headers = laneNames.map((lane) =>
          g.group(lane.id, { offset: [lane.x, -104] }, (l) => {
            const box = l.rect("box", {
              size: [108, 32],
              radius: 8,
              fill: card,
              stroke: { width: 1.5, color: line },
            });
            const label = l.text("label", {
              content: lane.label,
              fontSize: 15,
              weight: 600,
              fill: themed({ light: "#0369a1", dark: "#7dd3fc" }),
            });
            return { box, label };
          }),
        );

        for (const lane of laneNames) {
          g.path(`${lane.id}Line`, {
            points: [
              [lane.x, -88],
              [lane.x, 76],
            ],
            stroke: { width: 1.5, color: line },
          });
        }

        const bar = g.rect("bar", {
          size: keyframes(steps[0]!, [0, [0, 4]], [0.6, [190, 4]]),
          offset: keyframes(steps[0]!, [0, [-190, -56]], [0.6, [-95, -56]]),
          fill: accent,
        });

        g.path("arrow1", {
          points: [
            [0, -24],
            [190, -24],
          ],
          stroke: { width: 2, color: line },
          visible: steps[1]!.started,
        });
        g.path("arrow2", {
          points: [
            [190, 42],
            [-190, 42],
          ],
          stroke: { width: 2, color: line },
          visible: steps[2]!.started,
        });

        const heartbeatDot = g.path("heartbeatDot", {
          segments: path().arc([0, 0], 10, -90, 180),
          offset: [72, -104],
          stroke: { width: 2, color: accent },
          rotate: keyframes(heartbeat, [0, 0], [1.2, 360]),
        });

        const brokerTag = g.rect("brokerTag", {
          size: [72, 24],
          radius: 6,
          offset: [0, 8],
          fill: themed({ light: "#e0f2fe", dark: "#0c4a6e" }),
          stroke: { width: 1, color: accent },
        });

        const framePacket = g.rect("framePacket", {
          size: [34, 18],
          radius: 6,
          offset: keyframes(time, [0, [-190, 8]], [5, [190, 8]]),
          fill: accent,
        });

        return {
          client: headers[0]!,
          broker: headers[1]!,
          worker: headers[2]!,
          bar,
          heartbeatDot,
          brokerTag,
          framePacket,
        };
      },
    );

    const statusNote = s.group("statusNote", { offset: [250, 326] }, (g) => {
      const bg = g.rect("bg", {
        size: [180, 36],
        radius: 8,
        fill: card,
        stroke: { width: 1.5, color: line },
      });
      const label = g.text("label", {
        content: mode.match({
          sync: "ACK OK",
          async: "Queued for background retry worker",
        }),
        fontSize: 13,
        weight: 500,
        fill: ink,
      });
      return { bg, label };
    });

    return {
      mode,
      theme,
      zoom,
      backdrop,
      badge,
      lanes,
      statusNote,
    };
  },
  (refs) => [
    check(
      "INTENTIONAL BUG: framePacket collides with brokerTag mid-flight",
      apart(refs.lanes.framePacket, refs.lanes.brokerTag),
    ),
    check(
      "INTENTIONAL BUG: statusNote label overflows its box in async mode",
      fits(refs.statusNote.label, refs.statusNote.bg),
    ),
    check("Protocol lanes stay on stage", onStage(refs.lanes)),
    check(
      "Lane labels are legible",
      legible({
        layers: [
          refs.lanes.client.label,
          refs.lanes.broker.label,
          refs.lanes.worker.label,
        ],
        background: refs.lanes.client.box,
      }),
    ),
    check(
      "Lane headers never overlap",
      apart(
        refs.lanes.client.box,
        refs.lanes.broker.box,
        refs.lanes.worker.box,
      ),
    ),
    check(
      "Heartbeat turns within 0–360°",
      within(refs.lanes.heartbeatDot, "rotate", [0, 360]),
    ),
    check("All text is at least 12px", readableSize()),
  ],
);
