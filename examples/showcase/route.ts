import {
  easing,
  keyframes,
  linear,
  path,
  radial,
  scene,
  time,
  type Vec,
} from "motionir";
import { inside, legible, onStage } from "motionir/expr";
import { check } from "motionir/prove";

const cubicPoint = (p0: Vec, c1: Vec, c2: Vec, p3: Vec, t: number): Vec => {
  const u = 1 - t;
  return [
    u * u * u * p0[0] +
      3 * u * u * t * c1[0] +
      3 * u * t * t * c2[0] +
      t * t * t * p3[0],
    u * u * u * p0[1] +
      3 * u * u * t * c1[1] +
      3 * u * t * t * c2[1] +
      t * t * t * p3[1],
  ];
};

const cubicAngle = (p0: Vec, c1: Vec, c2: Vec, p3: Vec, t: number): number => {
  const u = 1 - t;
  const dx =
    3 * u * u * (c1[0] - p0[0]) +
    6 * u * t * (c2[0] - c1[0]) +
    3 * t * t * (p3[0] - c2[0]);
  const dy =
    3 * u * u * (c1[1] - p0[1]) +
    6 * u * t * (c2[1] - c1[1]) +
    3 * t * t * (p3[1] - c2[1]);
  return (Math.atan2(dy, dx) * 180) / Math.PI;
};

const p0: Vec = [60, 210];
const c1: Vec = [160, 210];
const c2: Vec = [180, 70];
const p3: Vec = [290, 96];
const c3: Vec = [360, 112];
const c4: Vec = [360, 195];
const p6: Vec = [420, 180];

const sampleCount = 16;
const offsetKeys: Array<readonly [number, Vec]> = [];
const rotateKeys: Array<readonly [number, number]> = [];
for (let i = 0; i <= sampleCount; i++) {
  const u = i / sampleCount;
  const at = u * 4.5;
  const seg =
    u <= 0.5
      ? ([p0, c1, c2, p3, u * 2] as const)
      : ([p3, c3, c4, p6, (u - 0.5) * 2] as const);
  offsetKeys.push([at, cubicPoint(seg[0], seg[1], seg[2], seg[3], seg[4])]);
  rotateKeys.push([at, cubicAngle(seg[0], seg[1], seg[2], seg[3], seg[4])]);
}

export const route = scene({ size: [480, 280], duration: 5 }, (s) => {
  const ping = s.loop("ping", { period: 1.5 });
  const traffic = s.choice("traffic", ["clear", "busy"], { transition: 0.3 });

  s.rect("map-bg", { size: [480, 280], offset: [240, 140], fill: "#0f172a" });

  for (let x = 40; x < 480; x += 60) {
    s.path(`grid-v-${x}`, {
      points: [
        [x, 0],
        [x, 280],
      ],
      stroke: { color: "#1e293b", width: 1 },
    });
  }
  for (let y = 40; y < 280; y += 60) {
    s.path(`grid-h-${y}`, {
      points: [
        [0, y],
        [480, y],
      ],
      stroke: { color: "#1e293b", width: 1 },
    });
  }

  const road = path().move(p0).cubic(c1, c2, p3).cubic(c3, c4, p6);
  s.path("road-casing", {
    segments: road,
    stroke: { color: "#334155", width: 14 },
  });
  s.path("road-line", {
    segments: road,
    stroke: {
      width: 5,
      color: traffic.match({ clear: "#38bdf8", busy: "#f97316" }),
    },
  });

  s.ellipse("origin", {
    size: [14, 14],
    offset: p0,
    fill: "#22c55e",
    stroke: { color: "#ffffff", width: 2.5 },
  });

  s.group("destination", { offset: p6 }, (g) => {
    g.ellipse("pulse", {
      size: [36, 36],
      scale: keyframes(ping, [0, [0.4, 0.4], easing.out], [1.5, [1.5, 1.5]]),
      opacity: keyframes(ping, [0, 0.7, easing.out], [1.5, 0]),
      fill: radial([0.5, 0.5], 0.5, [
        [0, "#f43f5e88"],
        [1, "#f43f5e00"],
      ]),
    });
    g.ellipse("pin", {
      size: [14, 14],
      fill: "#f43f5e",
      stroke: { color: "#ffffff", width: 2.5 },
    });
  });

  const vehicle = s.group(
    "vehicle",
    {
      offset: keyframes(time, ...offsetKeys),
      rotate: keyframes(time, ...rotateKeys),
    },
    (g) => {
      g.ellipse("glow", {
        size: [34, 34],
        fill: radial([0.5, 0.5], 0.5, [
          [0, "#38bdf866"],
          [1, "#38bdf800"],
        ]),
      });
      g.path("chevron", {
        segments: path()
          .move([12, 0])
          .line([-9, -8])
          .line([-5, 0])
          .line([-9, 8])
          .close(),
        fill: "#ffffff",
        stroke: { color: "#0284c7", width: 1.5 },
      });
    },
  );

  const hud = s.group("hud", { offset: [110, 42] }, (g) => {
    const pill = g.rect("pill", {
      size: [184, 44],
      radius: 12,
      fill: linear(
        [0, 0],
        [1, 1],
        [
          [0, "#1e293b"],
          [1, "#0f172a"],
        ],
      ),
      stroke: { color: "#334155", width: 1 },
    });
    const eta = g.text("eta", {
      content: traffic.match({
        clear: keyframes(
          time,
          [0, "ETA 4 min · 1.2 km", easing.step],
          [2.2, "ETA 2 min · 0.6 km", easing.step],
          [4.5, "Arrived", easing.step],
        ),
        busy: keyframes(
          time,
          [0, "ETA 9 min · Delay", easing.step],
          [2.2, "ETA 5 min · Slow", easing.step],
          [4.5, "Arrived", easing.step],
        ),
      }),
      fontSize: 13,
      weight: 600,
      fill: "#f8fafc",
    });
    return { pill, eta };
  });

  return { vehicle, hud, traffic };
});

export const routeChecks = [
  check("Vehicle stays on stage", onStage(route.refs.vehicle)),
  check(
    "ETA stays inside HUD pill",
    inside(route.refs.hud.eta, route.refs.hud.pill),
  ),
  check(
    "ETA text is legible",
    legible({ layers: [route.refs.hud.eta], background: route.refs.hud.pill }),
  ),
];
