import {
  add,
  easing,
  keyframes,
  linear,
  path,
  radial,
  scene,
  time,
  type Scope,
  type ColorInput,
  type Vec,
} from "motionir";

import { centerX, centerY, now } from "motionir/expr";
import { check, defaultChecks } from "motionir/check";

const ivory = "#fff2ca";
const ink = "#09132d";
const scarlet = "#ff4329";
const ease = easing.inOut;

function stroke(
  peak: number,
  strike: number,
  lift: number,
  fold: number,
  tail: number,
  glide: number,
) {
  return { peak, strike, lift, fold, tail, glide };
}

const original = {
  duration: 12,
  transit: [1, 5.7, 6.3, 11],
  sky: [2.1, 3.4, 5.2, 6.8, 8.6, 9.9],
  rays: [3, 5.8, 6.2, 9],
  wipe: [2.94, 3.26, 8.48, 8.85],
  tides: [1, 2, 3, 4, 5],
  flock: [9, 10, 11, 12, 13, 14],
  flapPeriod: 1.5,
  strokes: [stroke(0, 0.36, 0.43, 0.66, 0.75, 0.92)],
  wipeTrail: 2,
  diveX: 1268,
  flight: [2.6, 4.2, 6, 7.9, 10],
  pitch: [1.8, 3.8, 5.5, 7, 9.5],
  depth: [3, 6, 9],
} as const;

interface Eclipse {
  cover?: number;
  hold?: number;
}

function cue(seconds: number) {
  return (offset = 0) => Math.round((seconds + offset) * 1e6) / 1e6;
}

function short({ cover: start = 3.04, hold = 1.06 }: Eclipse): Cut {
  const cover = cue(start);
  const reveal = cue(cover(hold));
  const crest = cue(cover(hold / 2 - 0.01));
  const sunrise = cue(reveal(0.95));
  const strokes = [
    stroke(0, 0.32, 0.39, 0.62, 0.71, 0.86),
    stroke(1.19, 1.49, 1.56, 1.77, 1.86, 1.98),
    stroke(
      cover(-0.84),
      cover(-0.49),
      cover(-0.41),
      cover(-0.12),
      cover(0.01),
      cover(0.12),
    ),
    stroke(
      crest(),
      reveal(-0.05),
      reveal(0.04),
      reveal(0.27),
      reveal(0.4),
      reveal(0.62),
    ),
    stroke(5.38, 5.73, 5.8, 6.05, 6.17, 6.42),
  ] as const;
  const [, previous, approach, hero, last] = strokes;
  if (!(
    previous.glide < approach.peak &&
    approach.glide < hero.peak &&
    hero.glide < last.peak
  )) {
    throw new RangeError(
      "Totality needs room for the approach and crest between wingbeats",
    );
  }
  return {
    duration: 7,
    transit: [0.38, cover(), reveal(), 6.45],
    sky: [0.94, 1.78, cover(-0.11), reveal(0.06), sunrise(), 6.08],
    rays: [cover(-1.2), cover(0.12), reveal(-0.13), reveal(1.14)],
    wipe: [1.43, 1.68, sunrise(), sunrise(0.25)],
    tides: [1, 1, 2, 2, 3],
    flock: [5, 6, 6, 7, 7, 8],
    flapPeriod: 7,
    strokes,
    wipeTrail: 1.2,
    diveX: 1176,
    flight: [1.22, cover(-0.92), crest(-0.1), reveal(0.73), 5.92],
    pitch: [0.87, cover(-1.2), cover(-0.01), reveal(0.22), 5.68],
    depth: [1.56, crest(-0.01), reveal(1.18)],
  };
}

interface Cut {
  duration: number;
  transit: readonly [
    first: number,
    cover: number,
    reveal: number,
    last: number,
  ];
  sky: readonly [
    start: number,
    sunset: number,
    dark: number,
    dawn: number,
    sunrise: number,
    end: number,
  ];
  rays: readonly [ignite: number, peak: number, fade: number, out: number];
  wipe: readonly [enter: number, lit: number, dim: number, exit: number];
  tides: readonly [number, number, number, number, number];
  flock: readonly [number, number, number, number, number, number];
  flapPeriod: number;
  strokes: ReadonlyArray<ReturnType<typeof stroke>>;
  wipeTrail: number;
  diveX: number;
  flight: readonly [
    rise: number,
    dive: number,
    center: number,
    climb: number,
    returnDive: number,
  ];
  pitch: readonly [
    up: number,
    down: number,
    level: number,
    ascend: number,
    descend: number,
  ];
  depth: readonly [recede: number, approach: number, depart: number];
}

function palette({ sky: [start, , dark, dawn, , end] }: Cut) {
  return function eclipse<const T>(day: T, night: T) {
    return keyframes(
      time,
      [start, day, ease],
      [dark, night],
      [dawn, night, ease],
      [end, day],
    );
  };
}

function sky(s: Scope, cut: Cut) {
  const eclipse = palette(cut);
  const [start, sunset, dark, dawn, sunrise, end] = cut.sky;
  const [first, cover, reveal, last] = cut.transit;
  const [ignite, peak, fade, out] = cut.rays;
  const horizon = (top: ColorInput, middle: ColorInput, base: ColorInput) =>
    linear(
      [0, 0],
      [0, 1],
      [
        [0, top],
        [0.51, middle],
        [1, base],
      ],
    );
  const day = horizon("#ffaf78", ivory, "#ff996c");
  const dusk = horizon("#94245a", "#ff975b", "#fd4355");
  const night = horizon("#080c27", "#253277", "#f86e80");
  s.rect("sky", {
    offset: [960, 540],
    size: [1920, 1080],
    fill: keyframes(
      time,
      [start, day, ease],
      [sunset, dusk, ease],
      [dark, night],
      [dawn, night, ease],
      [sunrise, dusk, ease],
      [end, day],
    ),
  });
  s.group("stars", { bleed: true, opacity: eclipse(0, 1) }, (stars) => {
    for (let i = 1; i <= 105; i++) {
      const x = (i * 937.31) % 1920;
      const y = (i * i * 51.73) % 640;
      const r = i % 9 === 0 ? 10 + (i % 7) : 1 + (i % 3);
      if (r < 10)
        stars.ellipse("star" + i, {
          offset: [x, y],
          size: [r, r],
          fill: ivory,
        });
      else
        stars.path("star" + i, {
          offset: [x, y],
          fill: ivory,
          segments: path()
            .move([0, -r])
            .quad([0, 0], [r * 0.7, 0])
            .quad([0, 0], [0, r])
            .quad([0, 0], [-r * 0.7, 0])
            .quad([0, 0], [0, -r])
            .close(),
        });
    }
  });
  s.group("sun", { bleed: true, offset: [960, 438] }, (sun) => {
    sun.ellipse("corona", {
      size: [1480, 1480],
      fill: radial([0.5, 0.5], 0.5, [
        [0, "#ffbd59"],
        [0.39, "#ffb553"],
        [0.5, "#ff564784"],
        [1, "#ff564700"],
      ]),
    });
    for (const radius of [359, 375, 452, 595, 780]) {
      sun.ellipse("orbit" + radius, {
        size: [radius * 2, radius * 2],
        stroke: { width: 1.5, color: ivory },
        opacity: 0.56,
      });
    }
    const burst = keyframes(
      time,
      [ignite, 0, ease],
      [peak, 1],
      [fade, 1, ease],
      [out, 0],
    );
    sun.group(
      "rays",
      { rotate: keyframes(time, [0, 0], [cut.duration, 45]) },
      (rays) => {
        for (let i = 0; i < 96; i++) {
          const length = [205, 28, 65, 37, 114, 32, 59, 25, 126, 29, 64, 33][
            i % 12
          ]!;
          const angle = (Math.PI * i) / 48;
          rays.path("ray" + i, {
            points: [
              [0, 0],
              [length, 0],
            ],
            offset: [383 * Math.cos(angle), 383 * Math.sin(angle)],
            scale: [burst, 1],
            rotate: (360 * i) / 96,
            stroke: { width: i % 4 === 0 ? 2.4 : 1.4, color: "#ffcb7c" },
          });
        }
      },
    );
    sun.ellipse("fire", {
      size: [686, 686],
      fill: eclipse(
        linear(
          [0, 0],
          [0, 1],
          [
            [0, "#ff2928"],
            [1, "#ff8f26"],
          ],
        ),
        linear(
          [0, 0],
          [0, 1],
          [
            [0, ivory],
            [1, "#ff984a"],
          ],
        ),
      ),
    });
    sun.group(
      "transit",
      { clip: { shape: "ellipse", size: [686, 686] } },
      (transit) => {
        transit.ellipse("moon", {
          size: [660, 660],
          offset: [
            keyframes(
              time,
              [first, 680, ease],
              [cover, 0],
              [reveal, 0, ease],
              [last, -680],
            ),
            0,
          ],
          fill: linear(
            [0, 0],
            [0, 1],
            [
              [0, "#080b25"],
              [1, "#261644"],
            ],
          ),
        });
      },
    );
  });
}

function wind(s: Scope, cut: Cut) {
  const eclipse = palette(cut);
  const gusts = [
    [105, 147, 384],
    [1350, 250, 560],
    [1730, 455, 339],
    [674, 505, 514],
    [100, 388, 138],
    [1400, 78, 132],
  ] as const;
  for (const [x, y, length] of gusts) {
    const loop = s.loop("wind" + x, {
      period: cut.duration,
      phase: (1 - x / 1920) * cut.duration,
    });
    s.group(
      "gust" + x,
      {
        offset: [keyframes(loop, [0, 2480], [cut.duration, -560]), y],
        bleed: true,
      },
      (gust) => {
        for (let i = 0; i < 3; i++) {
          const w = length * (1 - i * 0.32);
          gust.path("strand" + i, {
            segments: path()
              .move([-w * 0.5, 0])
              .quad([w * 0.3, -5], [w * 0.5, 0])
              .close(),
            offset: [i * 84, i * 11],
            opacity: 0.72 - i * 0.18,
            fill: eclipse(ivory, "#c5baff"),
          });
        }
      },
    );
  }
}

function flock(s: Scope, cut: Cut) {
  const eclipse = palette(cut);
  const birds = [
    [0, 0, 0.8],
    [-97, 51, 0.41],
    [-147, -45, 0.58],
    [-222, 83, 0.68],
    [-357, -81, 0.47],
    [-418, 12, 0.4],
  ] as const;
  const silhouette = (y: number) =>
    path()
      .move([-41, y])
      .quad([-8, y * 0.6], [0, -4])
      .quad([13, y * 0.8], [37, y])
      .quad([14, y * 0.3], [0, 8])
      .quad([-18, y * 0.3], [-41, y])
      .close();
  s.group(
    "flock",
    {
      bleed: true,
      offset: keyframes(
        time,
        [0, [1524, 302], ease],
        [cut.duration / 2, [2164, 202], ease],
        [cut.duration, [1524, 302]],
      ),
    },
    (group) => {
      birds.forEach(([x, y, size], i) => {
        const period = cut.duration / cut.flock[i]!;
        const flap = group.loop("wingbeat" + i, {
          period,
          phase: i * 0.35,
        });
        group.path("bird" + i, {
          offset: [x, y],
          scale: [size, size],
          fill: eclipse("#8a3141", ivory),
          segments: keyframes(
            flap,
            [0, silhouette(-19), ease],
            [period / 2, silhouette(9), ease],
            [period, silhouette(-19)],
          ),
        });
      });
    },
  );
}

function ocean(s: Scope, cut: Cut) {
  const eclipse = palette(cut);
  const swells = [
    [646, 54, 1250, 130, "#fa7955", "#ae486e"],
    [698, 79, 1410, 620, "#de3843", "#643778"],
    [755, 112, 1290, 465, "#62214b", "#342765"],
    [863, 152, 1690, 250, "#1a2347", "#141a46"],
    [979, 149, 1480, 920, ink, "#080d2b"],
  ] as const;
  swells.forEach(([y, h, period, phase, day, night], i) => {
    const cycle = cut.duration / cut.tides[i]!;
    const clock = s.loop("tide" + i, { period: cycle });
    s.group(
      "swell" + i,
      {
        bleed: true,
        offset: [keyframes(clock, [0, phase], [cycle, phase - period]), y],
      },
      (wave) => {
        if (i > 1) {
          for (let j = 0; j < 12; j++) {
            const f = 0.66 + ((j * 43) % 71) / 390;
            const r = 1.5 + (j % 4);
            const crest = -h * (0.71 - 8 * (f - 0.76) ** 2);
            const spray = wave.loop("spray" + j, {
              period: 1,
              phase: j * 0.39,
            });
            let foam = path();
            for (let k = -1; k < 3; k++) {
              const x = (k + f) * period;
              foam = foam
                .move([x - r, 0])
                .arc([x, 0], r, 180, 540)
                .close();
            }
            wave.path("foam" + j, {
              segments: foam,
              offset: [
                0,
                keyframes(
                  spray,
                  [0, crest + 15, easing.out],
                  [0.5, crest - 10 - ((j * j * 7) % 40), easing.in],
                  [1, crest + 15],
                ),
              ],
              fill: eclipse(ivory, "#ffc793"),
              opacity: 0.86,
            });
          }
        }
        for (let j = 0; j <= 10; j++) {
          const depth = j * j * 0.011;
          let line = path().move([-period, 0]);
          for (let k = -1; k < 4; k++) {
            const p = (x: number, v: number): Vec => [(k + x) * period, v * h];
            line = line
              .cubic(p(0.22, 1.3), p(0.37, 1.05), p(0.55, 0))
              .cubic(p(0.73, -1.05), p(0.86, -0.9 + depth * 0.55), p(1, 0));
          }
          if (j === 0)
            wave.path("sea", {
              segments: line
                .line([4 * period, 620])
                .line([-period, 620])
                .close(),
              fill: eclipse(day, night),
            });
          wave.path("crest" + j, {
            segments: line,
            offset: [0, j * 4 + depth * 52],
            stroke: {
              color: eclipse(ivory, "#ff8cac"),
              width: j === 0 ? 3 : 1.6,
            },
            opacity: j === 0 ? 0.95 : 0.53 - j * 0.036,
          });
        }
      },
    );
  });
}

function swallow(s: Scope, cut: Cut) {
  const eclipse = palette(cut);
  const flap = s.loop("flap", { period: cut.flapPeriod });
  const [enter, lit, dim, exit] = cut.wipe;
  const light = (edge: number) =>
    linear(
      [edge - 3, 0],
      [edge, 0],
      [
        [0, ink],
        [0.02, ivory],
        [0.98, ivory],
        [1, ink],
      ],
    );
  const feathers = (lag: number) =>
    keyframes(
      time,
      [enter + lag, light(4)],
      [lit + lag, light(2.94)],
      [dim + lag, light(1.06)],
      [exit + lag * cut.wipeTrail, light(0)],
    );
  const accent = eclipse("#304573", "#ef9568");
  function wing(far: boolean) {
    const shape = (height: number, sweep: number, flex = 0) => {
      const point = (x: number, y: number): Vec => [
        x + (sweep + (far ? 98 : 0)) * y,
        y * height + flex * y * (1 - y),
      ];
      let outline = path()
        .move([32, -8])
        .cubic(point(55, 0.34), point(48, 0.57), point(-154, 1));
      for (let i = 0; i < 7; i++) {
        const y = 1 - i * 0.113;
        outline = outline
          .quad(point(-118 + i * 8, y - 0.1), point(-83 + i * 5, y - 0.16))
          .quad(point(-91 + i * 4, y - 0.16), point(-148 + i * 10, y - 0.113));
      }
      return outline.quad([-69, 3], [-22, 5]).close();
    };
    const up = shape(-222, 0);
    const down = shape(172, 45);
    const back = shape(-42, -92, -168);
    const glide = shape(-106, -74, -110);
    s.path(far ? "far" : "near", {
      segments: keyframes(
        flap,
        ...cut.strokes.flatMap(
          ({ peak, strike, fold, glide: soar }) =>
            [
              [peak, up, ease],
              [strike, down, ease],
              [fold, back, ease],
              [soar, glide, ease],
            ] as const,
        ),
        [cut.flapPeriod, up],
      ),
      scale: far ? [0.77, 0.95] : [1, 1],
      offset: far ? [6, 0] : [0, 0],
      fill: far ? accent : feathers(0.14),
    });
  }
  wing(true);
  for (const side of [-1, 1]) {
    const tail = (bend: number) =>
      path()
        .move([-50, 6])
        .cubic(
          [-163, -4 + side * 51],
          [-225, bend + side * 84 - 10],
          [-393, side * 49 - bend],
        )
        .cubic([-225, bend + side * 84 + 10], [-163, 11 + side * 51], [-51, 15])
        .close();
    s.path(side === 1 ? "lower" : "upper", {
      segments: keyframes(
        flap,
        ...cut.strokes.flatMap(
          ({ peak, tail: lag }) =>
            [
              [peak, tail(32), ease],
              [lag, tail(-32), ease],
            ] as const,
        ),
        [cut.flapPeriod, tail(32)],
      ),
      fill: feathers(0.24),
    });
  }
  s.path("body", {
    segments: path()
      .move([-109, 9])
      .cubic([-32, -6], [21, -20], [49, -37])
      .quad([77, -51], [94, -28])
      .line([128, -23])
      .line([95, -17])
      .cubic([72, 52], [-16, 20], [-109, 9])
      .close(),
    fill: feathers(0),
  });
  s.path("breast", {
    segments: path()
      .move([-67, 10])
      .quad([50, 22], [82, -15])
      .quad([68, 48], [-67, 10])
      .close(),
    fill: eclipse(ivory, "#ffc06d"),
  });
  s.path("throat", {
    segments: path()
      .move([39, 11])
      .quad([55, -8], [92, -18])
      .quad([84, 4], [67, 15])
      .close(),
    fill: scarlet,
  });
  s.ellipse("eye", {
    size: [7, 7],
    offset: [77, -28],
    fill: eclipse(ivory, ink),
  });
  wing(false);
}

function compose(poses: { entry: Vec; totality: Vec; climb: Vec }, cut: Cut) {
  const [rise, dive, center, climb, returnDive] = cut.flight;
  const [pitchUp, pitchDown, level, ascend, descend] = cut.pitch;
  const [recede, approach, depart] = cut.depth;
  return scene(
    { size: [1920, 1080], duration: cut.duration },
    (s) => {
      sky(s, cut);
      wind(s, cut);
      flock(s, cut);
      ocean(s, cut);
      const lift = s.loop("lift", { period: cut.flapPeriod });
      const flight = s.group(
        "flight",
        {
          offset: add(
            keyframes(
              lift,
              ...cut.strokes.flatMap(
                ({ peak, lift: lifted }) =>
                  [
                    [peak, [0, 10], ease],
                    [lifted, [0, -18], ease],
                  ] as const,
              ),
              [cut.flapPeriod, [0, 10]],
            ),
            keyframes(
              time,
              [0, poses.entry, ease],
              [rise, [943, 305], ease],
              [dive, [cut.diveX, 532], ease],
              [center, poses.totality, ease],
              [climb, poses.climb, ease],
              [returnDive, [1187, 537], ease],
              [cut.duration, poses.entry],
            ),
          ),
          rotate: keyframes(
            time,
            [0, -5, ease],
            [pitchUp, -16, ease],
            [pitchDown, 17, ease],
            [level, -9, ease],
            [ascend, -17, ease],
            [descend, 15, ease],
            [cut.duration, -5],
          ),
          scale: keyframes(
            time,
            [0, [1.1, 1.1], ease],
            [recede, [0.72, 0.72], ease],
            [approach, [1.4, 1.4], ease],
            [depart, [0.83, 0.83], ease],
            [cut.duration, [1.1, 1.1]],
          ),
        },
        (bird) => swallow(bird, cut),
      );
      return { flight };
    },
    (_, target) => {
      const eye = "flight/eye";
      const moon = "sun/transit/moon";
      const dx = centerX(eye).sub(centerX(moon));
      const dy = centerY(eye).sub(centerY(moon));
      return [
        ...defaultChecks(target),
        check(
          "The eye stays in the inner half of the moon during totality",
          now.between(cut.transit[1], cut.transit[2]).implies(
            dx
              .sq()
              .add(dy.sq())
              .le(165 ** 2),
          ),
        ),
      ];
    },
  );
}

export function penumbra(poses: { entry: Vec; totality: Vec; climb: Vec }) {
  return compose(poses, original);
}

export function sevenSeconds(eclipse: Eclipse = {}) {
  return compose(
    {
      entry: [695, 461],
      totality: [936, 470],
      climb: [814, 325],
    },
    short(eclipse),
  );
}

export const kinetic = penumbra({
  entry: [695, 461],
  totality: [981, 466],
  climb: [814, 325],
});
