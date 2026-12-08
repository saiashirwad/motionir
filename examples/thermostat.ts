import { easing, keyframes, path, radial, scene, type Vec } from "motionir";
import {
  apart,
  inside,
  legible,
  onStage,
  readableSize,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const MIN = 16;
const MAX = 30;
const MID = (MIN + MAX) / 2;
const RADIUS = 104;
const STROKE = 16;
const SEGMENT = 66;
const modes = ["heat", "cool", "auto", "off"] as const;
const accents = {
  heat: "#f97316",
  cool: "#0ea5e9",
  auto: "#10b981",
  off: "#71717a",
} as const;

const onRing = (degrees: number, radius: number): Vec => [
  radius * Math.cos((degrees * Math.PI) / 180),
  radius * Math.sin((degrees * Math.PI) / 180),
];
const wedge = (from: number) =>
  [0, 45, 90, 135]
    .reduce((p, step) => p.line(onRing(from + step, 170)), path().move([0, 0]))
    .close();
const glow = (color: `#${string}`) =>
  radial([0.5, 0.5], 0.5, [
    [0, `${color}00`],
    [0.55, `${color}40`],
    [0.72, `${color}14`],
    [1, `${color}00`],
  ]);

const degreeSteps = Array.from({ length: (MAX - MIN) * 2 + 1 }, (_, i) => {
  const value = MIN + i / 2;
  return [value, `${value.toFixed(1)}°`, easing.step] as const;
});
const roomSteps = Array.from(
  { length: MAX - MIN + 1 },
  (_, i) => [MIN + i, `Room ${MIN + i}°`, easing.step] as const,
);

export const thermostat = scene({ size: [360, 460], duration: 4 }, (s) => {
  const mode = s.choice("mode", modes, { transition: 0.4, ease: easing.inOut });
  const theme = s.choice("theme", ["dark", "light"]);
  const target = s.range("target", { min: MIN, max: MAX, initial: 21.5 });
  const room = s.range("room", { min: MIN, max: MAX, initial: 19 });
  const intro = s.span("intro", { duration: 0.6 });
  const breath = s.loop("breath", { period: 3.6 });

  const accent = mode.match(accents);
  const ink = theme.match({ dark: "#fafafa", light: "#111114" });
  const muted = theme.match({ dark: "#a1a1aa", light: "#52525b" });
  const groove = theme.match({ dark: "#232329", light: "#d9dce3" });
  const sweep = keyframes(target, [MIN, -135], [MAX, 135]);

  const backdrop = s.rect("backdrop", {
    size: [360, 460],
    offset: [180, 230],
    fill: theme.match({ dark: "#09090b", light: "#eef0f4" }),
  });

  const dial = s.group(
    "dial",
    {
      offset: keyframes(intro, [0, [180, 210], easing.out], [0.6, [180, 194]]),
      opacity: keyframes(intro, [0, 0], [0.35, 1]),
    },
    (g) => {
      g.ellipse("glow", {
        size: [330, 330],
        fill: mode.match({
          heat: glow(accents.heat),
          cool: glow(accents.cool),
          auto: glow(accents.auto),
          off: glow("#09090b"),
        }),
        scale: keyframes(
          breath,
          [0, [1, 1], easing.inOut],
          [1.8, [1.06, 1.06], easing.inOut],
          [3.6, [1, 1]],
        ),
      });
      g.path("track", {
        segments: path().arc([0, 0], RADIUS, 135, 405),
        stroke: { width: STROKE, color: groove },
      });
      for (const end of [135, 405]) {
        g.ellipse(`track-cap-${end}`, {
          size: [STROKE, STROKE],
          offset: onRing(end, RADIUS),
          fill: end === 135 ? accent : groove,
        });
      }

      const lower = g.clip("lower", { shape: wedge(135) }, (c) => {
        const arc = c.path("arc", {
          segments: path().arc([0, 0], RADIUS, 135, 270),
          stroke: { width: STROKE, color: accent },
          rotate: keyframes(target, [MIN, -135], [MID, 0], [MAX, 0]),
        });
        return { arc };
      });
      const upper = g.clip("upper", { shape: wedge(270) }, (c) => {
        const arc = c.path("arc", {
          segments: path().arc([0, 0], RADIUS, 270, 405),
          stroke: { width: STROKE, color: accent },
          rotate: keyframes(target, [MIN, -135], [MID, -135], [MAX, 0]),
        });
        return { arc };
      });

      const knob = g.group("knob", { rotate: sweep }, (k) => {
        k.ellipse("rim", {
          size: [30, 30],
          offset: [0, -RADIUS],
          fill: accent,
        });
        k.ellipse("cap", {
          size: [18, 18],
          offset: [0, -RADIUS],
          fill: "#ffffff",
        });
      });

      const face = g.ellipse("face", {
        size: [156, 156],
        fill: theme.match({ dark: "#18181d", light: "#ffffff" }),
      });
      const marker = g.group(
        "marker",
        { rotate: keyframes(room, [MIN, -135], [MAX, 135]) },
        (m) => {
          m.rect("tick", {
            size: [4, 12],
            radius: 2,
            offset: [0, -(RADIUS - 22)],
            fill: muted,
          });
        },
      );

      const status = g.text("status", {
        content: mode.match({
          heat: "HEATING TO",
          cool: "COOLING TO",
          auto: "HOLDING AT",
          off: "SYSTEM OFF",
        }),
        offset: [0, -42],
        fontSize: 12,
        weight: 700,
        fill: muted,
      });
      const readout = g.text("readout", {
        content: keyframes(target, ...degreeSteps),
        offset: [5, -2],
        fontSize: 44,
        weight: 700,
        fill: ink,
      });
      const ambient = g.text("ambient", {
        content: keyframes(room, ...roomSteps),
        offset: [0, 40],
        fontSize: 13,
        weight: 500,
        fill: muted,
      });

      return { lower, upper, knob, face, marker, status, readout, ambient };
    },
  );

  const picker = s.group("picker", { offset: [180, 404] }, (g) => {
    const rail = g.rect("rail", {
      size: [SEGMENT * 4 + 8, 40],
      radius: 20,
      fill: theme.match({ dark: "#18181d", light: "#ffffff" }),
    });
    const thumb = g.rect("thumb", {
      size: [SEGMENT, 32],
      radius: 16,
      offset: mode.match({
        heat: [-SEGMENT * 1.5, 0],
        cool: [-SEGMENT * 0.5, 0],
        auto: [SEGMENT * 0.5, 0],
        off: [SEGMENT * 1.5, 0],
      }),
      fill: theme.match({ dark: "#34343c", light: "#e4e6eb" }),
    });
    const labels = modes.map((name, i) =>
      g.text(name, {
        content: name[0]!.toUpperCase() + name.slice(1),
        offset: [(i - 1.5) * SEGMENT, 0],
        fontSize: 13,
        weight: 600,
        fill: ink,
      }),
    );
    return { rail, thumb, labels };
  });

  return { backdrop, dial, picker, mode, theme, target, room };
});

const { dial, picker } = thermostat.refs;

export const thermostatChecks = [
  check("Knob stays on stage around the whole dial", onStage(dial.knob)),
  check(
    "Knob never covers the dial text, at any temperature",
    apart(dial.knob, dial.readout)
      .and(apart(dial.knob, dial.status))
      .and(apart(dial.knob, dial.ambient)),
  ),
  check(
    "Readout fits inside the face for every temperature",
    inside(dial.readout, dial.face),
  ),
  check(
    "Status, readout and room temperature never collide",
    apart(dial.status, dial.readout, dial.ambient),
  ),
  check(
    "Dial text is legible on the face in both themes",
    legible({
      layers: [dial.status, dial.readout, dial.ambient],
      background: dial.face,
    }),
  ),
  check(
    "Arc fill never sweeps past either end of the gauge",
    within(dial.lower.arc, "rotate", [-135, 0]).and(
      within(dial.upper.arc, "rotate", [-135, 0]),
    ),
  ),
  check(
    "Mode thumb stays inside the picker for every mode",
    inside(picker.thumb, picker.rail),
  ),
  check(
    "Mode labels are legible on the rail and on the thumb",
    legible({ layers: picker.labels, background: picker.rail }).and(
      legible({ layers: picker.labels, background: picker.thumb }),
    ),
  ),
  check("Mode labels never collide", apart(...picker.labels)),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
