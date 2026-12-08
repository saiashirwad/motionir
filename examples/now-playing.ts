import {
  cubic,
  easing,
  keyframes,
  linear,
  path,
  radial,
  scene,
  type Prop,
  type RangeRef,
  type Scope,
} from "motionir";
import {
  apart,
  inside,
  legible,
  onStage,
  readableSize,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const TRACK_SECONDS = 216;
const SCRUB_WIDTH = 232;
const VOLUME_WIDTH = 148;
const INK = "#fafafa";
const MUTED = "#a1a1aa";
const RAIL = "#3f3f46";

const clockLabel = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const timeSteps = (label: (elapsed: number) => string) =>
  Array.from({ length: 37 }, (_, i) => {
    const elapsed = (i * TRACK_SECONDS) / 36;
    return [i / 36, label(elapsed), easing.step] as const;
  });

const sky = (top: `#${string}`, bottom: `#${string}`) =>
  linear(
    [0, 0],
    [0, 1],
    [
      [0, top],
      [1, bottom],
    ],
  );
const aura = (color: `#${string}`) =>
  radial([0.5, 0.5], 0.5, [
    [0, `${color}59`],
    [0.55, `${color}1a`],
    [1, `${color}00`],
  ]);

const bars = [
  { x: -7.5, period: 0.9, peak: 0.55 },
  { x: -2.5, period: 0.7, peak: 1 },
  { x: 2.5, period: 1.1, peak: 0.7 },
  { x: 7.5, period: 0.8, peak: 0.85 },
];

export const nowPlaying = scene({ size: [360, 456], duration: 6 }, (s) => {
  const playback = s.choice("playback", ["playing", "paused"], {
    transition: 0.45,
    ease: cubic(0.3, 0, 0.2, 1),
  });
  const album = s.choice("album", ["sunset", "lagoon", "orchid"], {
    transition: 0.5,
    ease: easing.inOut,
  });
  const position = s.range("position", { min: 0, max: 1, initial: 0.35 });
  const volume = s.range("volume", { min: 0, max: 100, initial: 65 });
  const intro = s.span("intro", { duration: 0.6 });
  const drift = s.loop("drift", { period: 1.6 });

  const accent = album.match({
    sunset: "#fdba74",
    lagoon: "#67e8f9",
    orchid: "#d8b4fe",
  });

  const slider = (
    g: Scope,
    width: number,
    driver: RangeRef,
    max: number,
    fill: Prop<"fill">,
  ) => {
    const rail = g.rect("rail", { size: [width, 4], radius: 2, fill: RAIL });
    g.rect("level", {
      size: keyframes(driver, [0, [0, 4]], [max, [width, 4]]),
      offset: keyframes(driver, [0, [-width / 2, 0]], [max, [0, 0]]),
      radius: 2,
      fill,
    });
    const knob = g.ellipse("knob", {
      size: [12, 12],
      offset: keyframes(driver, [0, [-width / 2, 0]], [max, [width / 2, 0]]),
      fill: INK,
    });
    return { rail, knob };
  };

  s.rect("backdrop", { size: [360, 456], offset: [180, 228], fill: "#060608" });

  const card = s.clip(
    "card",
    {
      size: [300, 400],
      radius: 36,
      offset: keyframes(intro, [0, [180, 244], easing.out], [0.6, [180, 228]]),
      opacity: keyframes(intro, [0, 0], [0.35, 1]),
    },
    (g) => {
      const surface = g.rect("surface", { size: [300, 400], fill: "#15151a" });
      g.ellipse("aura", {
        size: [520, 520],
        offset: [0, -150],
        fill: album.match({
          sunset: aura("#f97316"),
          lagoon: aura("#0ea5e9"),
          orchid: aura("#a855f7"),
        }),
      });

      const art = g.clip(
        "art",
        {
          size: [160, 160],
          radius: 28,
          offset: [0, -100],
          scale: playback.match({ playing: [1, 1], paused: [0.86, 0.86] }),
        },
        (a) => {
          const cover = a.rect("cover", {
            size: [160, 160],
            fill: album.match({
              sunset: sky("#f97316", "#be185d"),
              lagoon: sky("#06b6d4", "#1e3a8a"),
              orchid: sky("#c026d3", "#3b0764"),
            }),
          });
          a.clip(
            "sun",
            { shape: "ellipse", size: [92, 92], offset: [0, 4] },
            (u) => {
              u.rect("disc", {
                size: [92, 92],
                fill: album.match({
                  sunset: sky("#fef08a", "#fb923c"),
                  lagoon: sky("#ecfeff", "#22d3ee"),
                  orchid: sky("#fae8ff", "#e879f9"),
                }),
              });
              for (let i = 0; i < 5; i++) {
                u.rect(`gap-${i}`, {
                  size: keyframes(
                    drift,
                    [0, [92, 2 + i * 2]],
                    [1.6, [92, 4 + i * 2]],
                  ),
                  offset: keyframes(
                    drift,
                    [0, [0, -8 + i * 13]],
                    [1.6, [0, 5 + i * 13]],
                  ),
                  fill: album.match({
                    sunset: "#d6336c",
                    lagoon: "#1668b8",
                    orchid: "#7b1fa2",
                  }),
                });
              }
            },
          );
          return { cover };
        },
      );

      const meter = g.group("meter", { offset: [0, 88] }, (m) => {
        const levels = m.group(
          "levels",
          { scale: keyframes(volume, [0, [1, 0.3]], [100, [1, 1]]) },
          (l) => {
            for (const [i, bar] of bars.entries()) {
              const beat = s.loop(`beat-${i}`, { period: bar.period });
              l.group(
                `bar-${i}`,
                {
                  offset: [bar.x, 0],
                  scale: playback.match({
                    playing: keyframes(
                      beat,
                      [0, [1, 0.25], easing.inOut],
                      [bar.period / 2, [1, bar.peak], easing.inOut],
                      [bar.period, [1, 0.25]],
                    ),
                    paused: [1, 0.2],
                  }),
                },
                (b) => {
                  b.rect("fill", {
                    size: [3, 14],
                    radius: 1.5,
                    offset: [0, -7],
                    fill: accent,
                  });
                },
              );
            }
          },
        );
        return { levels };
      });

      const title = g.text("title", {
        content: album.match({
          sunset: "Golden Hour",
          lagoon: "Tidal Drift",
          orchid: "Night Bloom",
        }),
        offset: [0, 8],
        fontSize: 19,
        weight: 700,
        fill: INK,
      });
      const artist = g.text("artist", {
        content: album.match({
          sunset: "Mira Sol · Afterglow",
          lagoon: "Low Coast · Shallows",
          orchid: "Ines Varga · Nocturnes",
        }),
        offset: [0, 31],
        fontSize: 13,
        weight: 500,
        fill: MUTED,
      });

      const scrubber = g.group("scrubber", { offset: [0, 62] }, (b) => {
        const { rail, knob } = slider(b, SCRUB_WIDTH, position, 1, accent);
        const elapsed = b.text("elapsed", {
          content: keyframes(position, ...timeSteps(clockLabel)),
          offset: [-SCRUB_WIDTH / 2, 19],
          anchor: "start",
          fontSize: 12,
          weight: 500,
          fill: MUTED,
        });
        const remaining = b.text("remaining", {
          content: keyframes(
            position,
            ...timeSteps((t) => `-${clockLabel(TRACK_SECONDS - t)}`),
          ),
          offset: [SCRUB_WIDTH / 2, 19],
          anchor: "end",
          fontSize: 12,
          weight: 500,
          fill: MUTED,
        });
        return { rail, knob, elapsed, remaining };
      });

      const controls = g.group("controls", { offset: [0, 128] }, (c) => {
        for (const [name, side] of [
          ["previous", -1],
          ["next", 1],
        ] as const) {
          c.group(name, { offset: [side * 78, 0], scale: [side, 1] }, (k) => {
            for (const x of [-6, 6]) {
              k.path(`arrow-${x < 0 ? "a" : "b"}`, {
                points: [
                  [x - 6, -8],
                  [x - 6, 8],
                  [x + 6, 0],
                ],
                closed: true,
                fill: "#e4e4e7",
              });
            }
          });
        }
        const disc = c.ellipse("disc", { size: [60, 60], fill: INK });
        c.group(
          "pause",
          {
            opacity: playback.match({ playing: 1, paused: 0 }),
            scale: playback.match({ playing: [1, 1], paused: [0.5, 0.5] }),
            rotate: playback.match({ playing: 0, paused: -90 }),
          },
          (p) => {
            for (const x of [-6, 6]) {
              p.rect(`bar-${x < 0 ? "a" : "b"}`, {
                size: [6, 20],
                radius: 2,
                offset: [x, 0],
                fill: "#09090b",
              });
            }
          },
        );
        c.path("play", {
          points: [
            [-6, -11],
            [-6, 11],
            [12, 0],
          ],
          closed: true,
          fill: "#09090b",
          opacity: playback.match({ playing: 0, paused: 1 }),
          scale: playback.match({ playing: [0.5, 0.5], paused: [1, 1] }),
          rotate: playback.match({ playing: 90, paused: 0 }),
        });
        return { disc };
      });

      const loudness = g.group("loudness", { offset: [0, 176] }, (v) => {
        const { rail, knob } = slider(v, VOLUME_WIDTH, volume, 100, "#d4d4d8");
        for (const [name, x] of [
          ["quiet", -96],
          ["loud", 92],
        ] as const) {
          v.path(name, {
            points: [
              [x - 5, -2.5],
              [x - 2, -2.5],
              [x + 2, -6],
              [x + 2, 6],
              [x - 2, 2.5],
              [x - 5, 2.5],
            ],
            closed: true,
            fill: MUTED,
          });
        }
        v.path("waves", {
          segments: path()
            .arc([94, 0], 5, -50, 50)
            .move([101.4, -7.2])
            .arc([94, 0], 10, -46, 46),
          stroke: { width: 1.5, color: MUTED },
        });
        return { rail, knob };
      });

      return {
        surface,
        art,
        meter,
        title,
        artist,
        scrubber,
        controls,
        loudness,
      };
    },
  );

  return { card, playback, album, position, volume };
});

const { card } = nowPlaying.refs;
const { art, meter, scrubber, loudness } = card;

export const nowPlayingChecks = [
  check("Card stays on stage through the intro", onStage(card.surface)),
  check(
    "Title and artist are legible for every album",
    legible({ layers: [card.title, card.artist], background: card.surface }),
  ),
  check(
    "Title and artist fit inside the card for every album",
    inside(card.title, card.surface).and(inside(card.artist, card.surface)),
  ),
  check(
    "Artwork, title, artist and scrubber never collide",
    apart(art.cover, card.title, card.artist, scrubber.rail),
  ),
  check(
    "Equaliser bars never touch the scrubber, the times or the play button",
    apart(
      meter.levels,
      scrubber.knob,
      scrubber.elapsed,
      scrubber.remaining,
      card.controls.disc,
    ),
  ),
  check(
    "Scrubber knob travels exactly the length of its rail",
    within(scrubber.knob, "offset", [
      [-SCRUB_WIDTH / 2, 0],
      [SCRUB_WIDTH / 2, 0],
    ]),
  ),
  check(
    "Volume knob travels exactly the length of its rail",
    within(loudness.knob, "offset", [
      [-VOLUME_WIDTH / 2, 0],
      [VOLUME_WIDTH / 2, 0],
    ]),
  ),
  check(
    "Elapsed and remaining times never collide, with each other or the knob",
    apart(scrubber.elapsed, scrubber.remaining, scrubber.knob),
  ),
  check(
    "Play button keeps clear of the time labels",
    apart(card.controls.disc, scrubber.elapsed, scrubber.remaining),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
