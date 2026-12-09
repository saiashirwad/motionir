import {
  add,
  cubic,
  easing,
  format,
  keyframes,
  path,
  radial,
  scene,
  time,
  type ColorInput,
  type Scope,
} from "motionir";
import {
  inside,
  is,
  now,
  onStage,
  apart,
  shown,
  speedLimit,
} from "motionir/expr";
import { inter, notoSansJP } from "motionir/fonts";
import { check, defaultChecks } from "motionir/prove";

export const orbitalDelivery = scene(
  { size: [960, 560], duration: 9, fonts: [...inter, ...notoSansJP] },
  (s) => {
    const theme = s.choice("theme", ["dark", "light"], { initial: "dark" });
    const locale = s.choice("locale", ["en", "ja"], { initial: "en" });
    const throttle = s.choice("throttle", ["eco", "cruise", "full"], {
      initial: "cruise",
    });

    const intro = s.span("intro", { duration: 0.8 });
    const reveal = s.stagger("reveal", {
      after: intro,
      count: 4,
      step: 0.35,
      duration: 0.6,
    });
    const telemetry = s.stagger("telemetry", {
      after: reveal[3]!,
      gap: 0.3,
      count: 4,
      step: 0.3,
      duration: 1.4,
    });
    const lift = s.span("lift", { start: 5.2, duration: 2.8 });
    const settle = s.span("settle", { start: 7.6, duration: 1 });
    const pulse = s.loop("pulse", { period: 2 });
    const flicker = s.loop("flicker", { period: 1.4 });

    const say = (en: string, ja: string) => locale.match({ en, ja });

    const ink = theme.match({ dark: "#f8fafc", light: "#0f172a" });
    const muted = theme.match({ dark: "#cbd5e1", light: "#334155" });
    const cardFill = theme.match({ dark: "#1e293b", light: "#ffffff" });
    const edge = theme.match({ dark: "#475569", light: "#94a3b8" });
    const accent = theme.match({ dark: "#38bdf8", light: "#0369a1" });
    const accentHot = theme.match({ dark: "#fbbf24", light: "#92400e" });

    const backdrop = s.rect("backdrop", {
      size: [960, 560],
      offset: [480, 280],
      fill: theme.match({ dark: "#0a1430", light: "#e6eefb" }),
    });

    const stars = s.group("stars", {}, (g) => {
      for (let i = 0; i < 16; i++)
        g.ellipse(`star${i}`, {
          size: [3 + (i % 3) * 2, 3 + (i % 3) * 2],
          offset: [64 + ((i * 173) % 832), 118 + ((i * 97) % 400)],
          fill: theme.match({ dark: "#e2e8f0", light: "#0369a1" }),
          opacity: keyframes(
            flicker,
            [0, 0.35 + (i % 4) * 0.12],
            [0.7, 0.9],
            [1.4, 0.35 + (i % 4) * 0.12],
          ),
        });
    });

    const title = s.text("title", {
      content: say("Orbital Delivery — Launch Sequence", "軌道配送 — 打ち上げ"),
      offset: keyframes(intro, [0, [56, 62], easing.out], [0.8, [56, 50]]),
      anchor: "start",
      fontSize: 29,
      weight: 700,
      fill: ink,
    });

    const subtitle = s.text("subtitle", {
      content: say(
        "Fuel, verify, fly — every variant proven before it plays",
        "燃料・検証・飛行 — 公開前に全バリアントを証明",
      ),
      offset: keyframes(intro, [0, [56, 100], easing.out], [0.8, [56, 88]]),
      anchor: "start",
      fontSize: 15,
      fill: muted,
    });

    const liveDot = s.ellipse("liveDot", {
      size: [11, 11],
      offset: [798, 48],
      fill: "#ef4444",
      scale: keyframes(
        pulse,
        [0, [1, 1], easing.inOut],
        [1, [1.45, 1.45], easing.inOut],
        [2, [1, 1]],
      ),
    });

    const live = s.badge("live", {
      label: say("LIVE", "ライブ"),
      padding: [14, 7],
      offset: [862, 48],
      fill: "#991b1b",
      labelFill: "#ffffff",
      fontSize: 13,
      weight: 700,
    });

    const camera = s.camera(
      "camera",
      {
        focus: [480, 300],
        zoom: keyframes(
          time,
          [0, 1, easing.linear],
          [3, 1, easing.inOut],
          [5.5, 1.06, easing.inOut],
          [8, 1.06, easing.linear],
          [9, 1],
        ),
      },
      (c) => {
        const packet = c.badge("packet", {
          label: "REQ",
          padding: [10, 5],
          offset: add(
            keyframes(time, [0, [170, 252], easing.linear], [9, [790, 252]]),
            keyframes(
              pulse,
              [0, [0, 0], easing.inOut],
              [1, [0, -5], easing.inOut],
              [2, [0, 0]],
            ),
          ),
          fill: "#f59e0b",
          labelFill: "#451a03",
          fontSize: 12,
          weight: 700,
        });

        const nodes = c.stack(
          "pipeline",
          { direction: "row", gap: 36, offset: [480, 200] },
          (row) => {
            const makeNode = (
              id: string,
              clock: (typeof reveal)[number],
              en: string,
              ja: string,
            ) =>
              row.box(id, {
                label: say(en, ja),
                padding: [26, 14],
                minSize: [168, 64],
                radius: 14,
                fill: cardFill,
                stroke: { width: 1.5, color: edge },
                labelFill: ink,
                fontSize: 16,
                weight: 600,
                offset: keyframes(
                  clock,
                  [0, [0, 20], easing.out],
                  [0.6, [0, 0]],
                ),
                visible: clock.started,
              });
            return {
              ingest: makeNode("ingest", reveal[0]!, "Ingest", "取り込み"),
              verify: makeNode("verify", reveal[1]!, "Verify", "検証"),
              fuel: makeNode("fuel", reveal[2]!, "Fuel", "燃料"),
              launch: makeNode("launch", reveal[3]!, "Launch", "打ち上げ"),
            };
          },
        );

        const badges = {
          ingest: c.attach(
            c.badge("badge-ingest", {
              label: "01",
              padding: [9, 4],
              fill: "#0369a1",
              labelFill: "#ffffff",
              fontSize: 12,
              weight: 700,
            }),
            nodes.ingest,
            { side: "top", gap: 10 },
          ),
          verify: c.attach(
            c.badge("badge-verify", {
              label: "02",
              padding: [9, 4],
              fill: "#0369a1",
              labelFill: "#ffffff",
              fontSize: 12,
              weight: 700,
            }),
            nodes.verify,
            { side: "top", gap: 10 },
          ),
          fuel: c.attach(
            c.badge("badge-fuel", {
              label: "03",
              padding: [9, 4],
              fill: "#0369a1",
              labelFill: "#ffffff",
              fontSize: 12,
              weight: 700,
            }),
            nodes.fuel,
            { side: "top", gap: 10 },
          ),
          launch: c.attach(
            c.badge("badge-launch", {
              label: "04",
              padding: [9, 4],
              fill: "#0369a1",
              labelFill: "#ffffff",
              fontSize: 12,
              weight: 700,
            }),
            nodes.launch,
            { side: "top", gap: 10 },
          ),
        };

        const links = {
          toVerify: c.connect("toVerify", nodes.ingest, nodes.verify, {
            route: "curved",
            arrow: "end",
            stroke: { width: 2.5, color: accent, cap: "round" },
            draw: { clock: reveal[1]!, ease: easing.inOut },
            label: {
              content: "OK",
              fill: ink,
              fontSize: 12,
              weight: 700,
              offset: [0, 20],
            },
          }),
          toFuel: c.connect("toFuel", nodes.verify, nodes.fuel, {
            route: "curved",
            arrow: "end",
            stroke: { width: 2.5, color: accent, cap: "round" },
            draw: { clock: reveal[2]!, ease: easing.inOut },
            label: {
              content: "OK",
              fill: ink,
              fontSize: 12,
              weight: 700,
              offset: [0, 20],
            },
          }),
          toLaunch: c.connect("toLaunch", nodes.fuel, nodes.launch, {
            route: "curved",
            arrow: "end",
            stroke: { width: 2.5, color: accent, cap: "round" },
            draw: { clock: reveal[3]!, ease: easing.inOut },
            label: {
              content: "GO",
              fill: ink,
              fontSize: 12,
              weight: 700,
              offset: [0, 20],
            },
          }),
        };

        const viewport = c.group(
          "viewport",
          {
            offset: [260, 378],
            clip: { shape: "rect", size: [420, 220], radius: 18 },
          },
          (g) => {
            const panel = g.rect("panel", {
              size: [420, 220],
              radius: 18,
              fill: theme.match({ dark: "#0b3b5c", light: "#cdeffd" }),
            });
            const planet = g.ellipse("planet", {
              size: [240, 240],
              offset: [-125, 98],
              fill: theme.match({
                dark: radial([0.38, 0.35], 0.62, [
                  [0, "#2dd4bf"],
                  [1, "#1d4ed8"],
                ]),
                light: radial([0.38, 0.35], 0.62, [
                  [0, "#0d9488"],
                  [1, "#2563eb"],
                ]),
              }),
            });
            const ring = g.ellipse("ring", {
              size: [330, 126],
              offset: [-105, 14],
              rotate: -14,
              fill: "#ffffff00",
              stroke: { width: 2, color: accent, dash: [10, 7] },
            });
            const trajectory = g.path("trajectory", {
              offset: [-16, -14],
              segments: keyframes(
                time,
                [
                  0,
                  path()
                    .move([-192, 62])
                    .quad([-40, -122], [148, -58])
                    .line([190, -8]).segments,
                  easing.inOut,
                ],
                [
                  9,
                  path()
                    .move([-192, 18])
                    .quad([-18, -152], [168, -92])
                    .line([196, -42]).segments,
                ],
              ),
              fill: "#ffffff00",
              stroke: {
                width: 3,
                color: accentHot,
                cap: "round",
                dash: [2, 10],
              },
            });
            const moonA = g.ellipse("moonA", {
              size: [16, 16],
              offset: [-168, -62],
              fill: theme.match({ dark: "#e2e8f0", light: "#0369a1" }),
            });
            const moonB = g.ellipse("moonB", {
              size: [10, 10],
              offset: [172, 66],
              fill: theme.match({ dark: "#fde68a", light: "#b45309" }),
            });
            const pad = g.rect("pad", {
              size: [150, 14],
              offset: [118, 92],
              radius: 7,
              fill: theme.match({ dark: "#94a3b8", light: "#475569" }),
            });
            const tower = g.rect("tower", {
              size: [12, 88],
              offset: [184, 42],
              radius: 4,
              fill: theme.match({ dark: "#64748b", light: "#334155" }),
            });
            const smoke = g.group(
              "smoke",
              {
                offset: [118, 88],
                opacity: keyframes(
                  lift,
                  [0, 0, easing.linear],
                  [0.7, 0.45, easing.linear],
                  [2.8, 0],
                ),
                scale: keyframes(
                  lift,
                  [0, [0.5, 0.5], easing.out],
                  [2.8, [1.35, 1.05]],
                ),
              },
              (sm) => ({
                puffA: sm.ellipse("puffA", {
                  size: [70, 34],
                  offset: [-38, 4],
                  fill: theme.match({ dark: "#cbd5e1", light: "#64748b" }),
                }),
                puffB: sm.ellipse("puffB", {
                  size: [84, 40],
                  offset: [30, 8],
                  fill: theme.match({ dark: "#e2e8f0", light: "#94a3b8" }),
                }),
                puffC: sm.ellipse("puffC", {
                  size: [54, 28],
                  offset: [0, -10],
                  fill: theme.match({ dark: "#f1f5f9", light: "#cbd5e1" }),
                }),
              }),
            );
            const rocket = g.group(
              "rocket",
              {
                offset: keyframes(
                  lift,
                  [0, [118, 34], cubic(0.55, 0, 0.85, 0.4)],
                  [2.8, [198, -216]],
                ),
                rotate: keyframes(lift, [0, 0, easing.inOut], [2.8, 16]),
              },
              (r) => ({
                flame: r.ellipse("flame", {
                  size: [24, 38],
                  offset: [0, 64],
                  fill: radial([0.5, 0.42], 0.55, [
                    [0, "#fef3c7"],
                    [0.55, "#f59e0b"],
                    [1, "#ea580c00"],
                  ]),
                  scale: keyframes(
                    flicker,
                    [0, [1, 1], easing.linear],
                    [0.7, [0.75, 1.55], easing.linear],
                    [1.4, [1.15, 0.85]],
                  ),
                  visible: lift.active,
                }),
                nose: r.ellipse("nose", {
                  size: [44, 38],
                  offset: [0, -40],
                  fill: "#dc2626",
                }),
                body: r.rect("body", {
                  size: [44, 86],
                  radius: 16,
                  fill: "#1d4ed8",
                }),
                finL: r.path("finL", {
                  points: [
                    [-20, 18],
                    [-44, 48],
                    [-20, 42],
                  ],
                  closed: true,
                  offset: [0, 0],
                  fill: "#dc2626",
                }),
                finR: r.path("finR", {
                  points: [
                    [20, 18],
                    [44, 48],
                    [20, 42],
                  ],
                  closed: true,
                  offset: [0, 0],
                  fill: "#dc2626",
                }),
                window: r.ellipse("window", {
                  size: [20, 20],
                  offset: [0, -12],
                  fill: "#e0f2fe",
                  stroke: { width: 2, color: "#ffffff" },
                }),
                label: r.text("label", {
                  decorative: true,
                  content: "UTE-1",
                  offset: [0, 20],
                  fontSize: 12,
                  weight: 700,
                  fill: "#ffffff",
                }),
              }),
            );
            return {
              panel,
              planet,
              ring,
              trajectory,
              moonA,
              moonB,
              pad,
              tower,
              smoke,
              rocket,
            };
          },
        );

        const metric = (
          g: Scope,
          id: string,
          clock: (typeof telemetry)[number],
          en: string,
          ja: string,
          target: number,
          barColor: ColorInput,
          read: (v: number) => string,
        ) =>
          g.group(id, {}, (m) => ({
            card: m.rect("card", {
              size: [190, 54],
              radius: 10,
              fill: cardFill,
              stroke: { width: 1, color: edge },
            }),
            name: m.text("name", {
              content: say(en, ja),
              offset: [-82, -11],
              anchor: "start",
              fontSize: 13,
              weight: 600,
              fill: ink,
            }),
            value: m.text("value", {
              content: format(clock, read, { step: 0.25 }),
              offset: [82, -11],
              anchor: "end",
              fontSize: 13,
              weight: 700,
              fill: accent,
            }),
            track: m.rect("track", {
              size: [160, 8],
              offset: [0, 13],
              radius: 4,
              fill: theme.match({ dark: "#334155", light: "#e2e8f0" }),
            }),
            bar: m.rect("bar", {
              size: keyframes(clock, [0, [0, 8]], [1.4, [target, 8]]),
              offset: keyframes(
                clock,
                [0, [-80, 13]],
                [1.4, [-80 + target / 2, 13]],
              ),
              radius: 4,
              fill: barColor,
            }),
          }));

        const telemetryPanel = c.group(
          "telemetryPanel",
          { offset: [700, 378] },
          (g) => {
            const bg = g.rect("bg", {
              size: [420, 220],
              radius: 18,
              fill: theme.match({ dark: "#0f172a", light: "#eef2f7" }),
              stroke: { width: 1.5, color: edge },
            });
            const heading = g.text("heading", {
              content: say("Telemetry", "テレメトリ"),
              offset: [-190, -88],
              anchor: "start",
              fontSize: 17,
              weight: 700,
              fill: ink,
            });
            const throttleText = g.text("throttleText", {
              content: throttle.match({
                eco: say("Throttle 45%", "スロットル 45%"),
                cruise: say("Throttle 68%", "スロットル 68%"),
                full: say("Throttle 100%", "スロットル 100%"),
              }),
              offset: [190, -88],
              anchor: "end",
              fontSize: 13,
              weight: 700,
              fill: accentHot,
            });
            const throttleTrack = g.rect("throttleTrack", {
              size: [400, 10],
              offset: [0, -62],
              radius: 5,
              fill: theme.match({ dark: "#334155", light: "#e2e8f0" }),
            });
            const throttleBar = g.rect("throttleBar", {
              size: throttle.match({
                eco: [180, 10],
                cruise: [280, 10],
                full: [400, 10],
              }),
              offset: throttle.match({
                eco: [-110, -62],
                cruise: [-60, -62],
                full: [0, -62],
              }),
              radius: 5,
              fill: accentHot,
            });
            const grid = g.grid(
              "metrics",
              { columns: 2, gap: [14, 12], offset: [0, 24] },
              (mg) => ({
                fuel: metric(
                  mg,
                  "fuelM",
                  telemetry[0]!,
                  "Fuel",
                  "燃料",
                  131,
                  "#f59e0b",
                  (v) => `${Math.round((v / 1.4) * 82)}%`,
                ),
                guidance: metric(
                  mg,
                  "guidanceM",
                  telemetry[1]!,
                  "Guidance",
                  "誘導",
                  96,
                  "#38bdf8",
                  (v) => `${((v / 1.4) * 12).toFixed(1)}deg`,
                ),
                comms: metric(
                  mg,
                  "commsM",
                  telemetry[2]!,
                  "Comms",
                  "通信",
                  150,
                  "#34d399",
                  (v) => `${((v / 1.4) * 48).toFixed(1)}Mb`,
                ),
                pressure: metric(
                  mg,
                  "pressureM",
                  telemetry[3]!,
                  "Pressure",
                  "圧力",
                  74,
                  "#f472b6",
                  (v) => `${((v / 1.4) * 101).toFixed(0)}kPa`,
                ),
              }),
            );
            return {
              bg,
              heading,
              throttleTrack,
              throttleBar,
              throttleText,
              grid,
            };
          },
        );

        const success = c.badge("success", {
          label: say("Orbit achieved", "軌道投入成功"),
          padding: [18, 8],
          offset: keyframes(
            settle,
            [0, [480, 522], easing.out],
            [1, [480, 512]],
          ),
          scale: keyframes(settle, [0, [0.85, 0.85], easing.back], [1, [1, 1]]),
          visible: settle.started,
          fill: "#047857",
          labelFill: "#ffffff",
          fontSize: 15,
          weight: 700,
        });

        return {
          packet,
          nodes,
          badges,
          links,
          viewport,
          telemetryPanel,
          success,
        };
      },
    );

    const elapsed = s.text("elapsed", {
      content: format(time, (v) => `T+${v.toFixed(1)}s`, { step: 1, to: 9 }),
      offset: [70, 510],
      anchor: "start",
      fontSize: 13,
      weight: 600,
      fill: muted,
    });

    const percent = s.text("percent", {
      content: format(time, (v) => `${Math.round((v / 9) * 100)}%`, {
        step: 0.9,
        to: 9,
      }),
      offset: [890, 510],
      anchor: "end",
      fontSize: 13,
      weight: 700,
      fill: accent,
    });

    const progressTrack = s.rect("progressTrack", {
      size: [820, 12],
      offset: [480, 535],
      radius: 6,
      fill: theme.match({ dark: "#1e293b", light: "#cbd5e1" }),
      stroke: { width: 1, color: edge },
    });

    const progressBar = s.rect("progressBar", {
      size: keyframes(time, [0, [0, 12]], [9, [820, 12]]),
      offset: keyframes(time, [0, [70, 535]], [9, [480, 535]]),
      radius: 6,
      fill: accent,
    });

    return {
      theme,
      locale,
      throttle,
      backdrop,
      stars,
      title,
      subtitle,
      liveDot,
      live,
      camera,
      progressTrack,
      progressBar,
      elapsed,
      percent,
    };
  },
  (refs, s) => [
    ...defaultChecks(s),
    check(
      "Pipeline stages stay apart",
      apart(
        refs.camera.nodes.ingest,
        refs.camera.nodes.verify,
        refs.camera.nodes.fuel,
        refs.camera.nodes.launch,
      ),
    ),
    check(
      "Number badges clear the packet lane",
      apart(refs.camera.badges.ingest, refs.camera.badges.launch),
    ),
    check(
      "Rocket stays in the viewport before liftoff",
      now
        .lt(5)
        .implies(
          inside(refs.camera.viewport.rocket, refs.camera.viewport.panel),
        ),
    ),
    check(
      "Packet keeps a gentle pace",
      speedLimit(refs.camera.packet, { max: 220 }),
    ),
    check(
      "Scene stays on stage in light theme too",
      is(refs.theme, "light").implies(
        onStage(refs.title).and(onStage(refs.camera.nodes.launch)),
      ),
    ),
    check(
      "Success badge waits for orbit",
      shown(refs.camera.success).implies(now.ge(7.6)),
    ),
  ],
);
