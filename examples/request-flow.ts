import { easing, keyframes, scene } from "motionir";
import { apart, fits, legible, onStage, readableSize } from "motionir/expr";
import { inter, notoSansJP } from "motionir/fonts";
import { check } from "motionir/prove";

export const requestFlow = scene(
  { size: [560, 280], duration: 4, fonts: [...inter, ...notoSansJP] },
  (s) => {
    const theme = s.choice("theme", ["dark", "light"]);
    const locale = s.choice("locale", ["en", "ja"]);
    const intro = s.span("intro", { duration: 0.5 });
    const reveal = s.stagger("reveal", {
      after: intro,
      count: 3,
      step: 0.2,
      duration: 0.4,
    });
    const pulse = s.loop("pulse", { period: 2 });

    const backdropFill = theme.match({ dark: "#0f172a", light: "#f1f5f9" });
    const cardFill = theme.match({ dark: "#1e293b", light: "#ffffff" });
    const borderFill = theme.match({ dark: "#334155", light: "#cbd5e1" });
    const ink = theme.match({ dark: "#f8fafc", light: "#0f172a" });
    const lineColor = theme.match({ dark: "#475569", light: "#94a3b8" });

    const backdrop = s.rect("backdrop", {
      size: [560, 280],
      offset: [280, 140],
      fill: backdropFill,
    });

    const title = s.text("title", {
      content: locale.match({
        en: "Request Pipeline",
        ja: "リクエスト経路",
      }),
      offset: keyframes(intro, [0, [280, 56], easing.out], [0.5, [280, 48]]),
      fontSize: 20,
      weight: 700,
      fill: ink,
    });

    const makeNode = (
      id: string,
      x: number,
      clock: (typeof reveal)[number],
      en: string,
      ja: string,
    ) =>
      s.group(
        id,
        {
          offset: keyframes(clock, [0, [x, 150], easing.out], [0.4, [x, 136]]),
          visible: clock.started,
        },
        (g) => {
          const box = g.rect("box", {
            size: [124, 52],
            radius: 12,
            fill: cardFill,
            stroke: { width: 1.5, color: borderFill },
          });
          const label = g.text("label", {
            content: locale.match({ en, ja }),
            fontSize: 14,
            weight: 600,
            fill: ink,
          });
          return { box, label };
        },
      );

    const gateway = makeNode(
      "gateway",
      104,
      reveal[0]!,
      "Gateway",
      "ゲートウェイ",
    );
    const worker = makeNode("worker", 280, reveal[1]!, "Worker", "ワーカー");
    const storage = makeNode(
      "storage",
      456,
      reveal[2]!,
      "Storage",
      "ストレージ",
    );

    s.path("linkGw", {
      points: [
        [166, 136],
        [218, 136],
      ],
      stroke: { width: 2, color: lineColor },
    });
    s.path("linkWs", {
      points: [
        [342, 136],
        [394, 136],
      ],
      stroke: { width: 2, color: lineColor },
    });
    s.path("bus", {
      points: [
        [104, 162],
        [104, 212],
        [456, 212],
        [456, 162],
      ],
      stroke: { width: 2, color: lineColor },
    });
    s.path("busTap", {
      points: [
        [280, 162],
        [280, 212],
      ],
      stroke: { width: 2, color: lineColor },
    });

    const packet = s.ellipse("packet", {
      size: [14, 14],
      offset: keyframes(pulse, [0, [104, 212]], [2, [456, 212]]),
      fill: theme.match({ dark: "#38bdf8", light: "#0284c7" }),
    });

    return {
      theme,
      locale,
      intro,
      reveal,
      pulse,
      backdrop,
      title,
      gateway,
      worker,
      storage,
      packet,
    };
  },
  ({ backdrop, title, gateway, worker, storage, packet }) => [
    check(
      "Service nodes and packet stay on stage",
      onStage(gateway.box)
        .and(onStage(worker.box))
        .and(onStage(storage.box))
        .and(onStage(packet)),
    ),
    check(
      "Node labels fit inside their boxes in both locales",
      fits(gateway.label, gateway.box)
        .and(fits(worker.label, worker.box))
        .and(fits(storage.label, storage.box)),
    ),
    check(
      "Service node boxes stay apart",
      apart(gateway.box, worker.box, storage.box),
    ),
    check(
      "Title is legible against backdrop in both themes",
      legible({ layers: [title], background: backdrop }),
    ),
    check(
      "Node labels are legible against their boxes in both themes",
      legible({ layers: [gateway.label], background: gateway.box })
        .and(legible({ layers: [worker.label], background: worker.box }))
        .and(legible({ layers: [storage.label], background: storage.box })),
    ),
    check("All text is at least 12px", readableSize()),
  ],
);
