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
      offset: keyframes(intro, [0, [0, 56], easing.out], [0.5, [0, 48]]),
      fontSize: 20,
      weight: 700,
      fill: ink,
    });
    s.align([title], { x: "center" });

    const cardStyle = {
      padding: [20, 14] as const,
      radius: 12,
      fill: cardFill,
      stroke: { width: 1.5, color: borderFill },
      labelFill: ink,
      fontSize: 14,
      weight: 600,
    };

    const nodes = s.stack(
      "nodes",
      { direction: "row", gap: 48, offset: [280, 136] },
      (row) => {
        const makeNode = (
          id: string,
          clock: (typeof reveal)[number],
          en: string,
          ja: string,
        ) =>
          row.box(id, {
            ...cardStyle,
            label: locale.match({ en, ja }),
            offset: keyframes(clock, [0, [0, 14], easing.out], [0.4, [0, 0]]),
            visible: clock.started,
          });
        return {
          gateway: makeNode("gateway", reveal[0]!, "Gateway", "ゲートウェイ"),
          worker: makeNode("worker", reveal[1]!, "Worker", "ワーカー"),
          storage: makeNode("storage", reveal[2]!, "Storage", "ストレージ"),
        };
      },
    );

    s.connect("linkGw", nodes.gateway, nodes.worker, {
      stroke: { width: 2, color: lineColor },
      draw: reveal[1]!,
    });
    s.connect("linkWs", nodes.worker, nodes.storage, {
      stroke: { width: 2, color: lineColor },
      draw: reveal[2]!,
    });

    const bus = s.attach(
      s.path("bus", {
        points: [
          [-160, 0],
          [160, 0],
        ],
        stroke: { width: 2, color: lineColor },
      }),
      nodes,
      { side: "bottom", gap: 44 },
    );

    const packet = s.ellipse("packet", {
      size: [14, 14],
      offset: keyframes(pulse, [0, [120, 0]], [2, [440, 0]]),
      fill: theme.match({ dark: "#38bdf8", light: "#0284c7" }),
    });
    s.align([packet], { y: "center", to: bus });

    return {
      theme,
      locale,
      intro,
      reveal,
      pulse,
      backdrop,
      title,
      gateway: nodes.gateway,
      worker: nodes.worker,
      storage: nodes.storage,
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
