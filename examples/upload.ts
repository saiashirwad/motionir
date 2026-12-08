import { cubic, easing, keyframes, path, scene } from "motionir";
import {
  apart,
  inside,
  legible,
  onStage,
  readableSize,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const RADIUS = 46;
const STROKE = 7;
const FAR = 80;
const INK = "#ffffff";
const status = {
  uploading: "#3b82f6",
  paused: "#f59e0b",
  done: "#22c55e",
  failed: "#ef4444",
} as const;
const files = {
  pdf: { name: "Q3-report.pdf", megabytes: 96, tag: "#f43f5e" },
  zip: { name: "site-assets.zip", megabytes: 240, tag: "#eab308" },
  mov: { name: "launch-teaser.mov", megabytes: 860, tag: "#8b5cf6" },
} as const;

const half = (side: 1 | -1) =>
  path()
    .move([0, -FAR])
    .line([side * FAR, -FAR])
    .line([side * FAR, FAR])
    .line([0, FAR])
    .close();
const sentSteps = (megabytes: number) =>
  Array.from({ length: 21 }, (_, i) => {
    const sent = Math.round((megabytes * i) / 20);
    return [
      i * 5,
      `${i * 5}% · ${sent} of ${megabytes} MB`,
      easing.step,
    ] as const;
  });

export const upload = scene({ size: [360, 372], duration: 4 }, (s) => {
  const state = s.choice("state", ["uploading", "paused", "done", "failed"], {
    transition: 0.5,
    ease: cubic(0.3, 0, 0.2, 1),
  });
  const file = s.choice("file", ["pdf", "zip", "mov"], { transition: 0.3 });
  const theme = s.choice("theme", ["dark", "light"]);
  const progress = s.range("progress", { min: 0, max: 100, initial: 45 });
  const intro = s.span("intro", { duration: 0.6 });
  const bob = s.loop("bob", { period: 1.4 });

  const tint = state.match(status);
  const ink = theme.match({ dark: "#fafafa", light: "#111114" });
  const sent = (megabytes: number) =>
    keyframes(progress, ...sentSteps(megabytes));
  const complete = (from: number, mid: number) =>
    state.match(
      { done: 0 },
      { default: keyframes(progress, [0, from], [50, mid], [100, 0]) },
    );

  s.rect("backdrop", {
    size: [360, 372],
    offset: [180, 186],
    fill: theme.match({ dark: "#09090b", light: "#eef0f4" }),
  });

  const card = s.group(
    "card",
    {
      offset: keyframes(intro, [0, [180, 202], easing.out], [0.6, [180, 186]]),
      opacity: keyframes(intro, [0, 0], [0.35, 1]),
    },
    (g) => {
      const surface = g.rect("surface", {
        size: [288, 308],
        radius: 32,
        fill: theme.match({ dark: "#18181d", light: "#ffffff" }),
      });

      const ring = g.group("ring", { offset: [0, -66] }, (r) => {
        const rail = r.ellipse("rail", {
          size: [RADIUS * 2, RADIUS * 2],
          stroke: {
            width: STROKE,
            color: theme.match({ dark: "#2a2a31", light: "#e4e6eb" }),
          },
        });
        const first = r.clip("first", { shape: half(1) }, (c) => {
          const arc = c.path("arc", {
            segments: path().arc([0, 0], RADIUS, -90, 90),
            stroke: { width: STROKE, color: tint },
            rotate: complete(-180, 0),
          });
          return { arc };
        });
        const second = r.clip("second", { shape: half(-1) }, (c) => {
          const arc = c.path("arc", {
            segments: path().arc([0, 0], RADIUS, 90, 270),
            stroke: { width: STROKE, color: tint },
            rotate: complete(-180, -180),
          });
          return { arc };
        });
        r.ellipse("tail", {
          size: [STROKE, STROKE],
          offset: [0, -RADIUS],
          fill: tint,
        });
        r.group(
          "head",
          {
            rotate: state.match(
              { done: 360 },
              { default: keyframes(progress, [0, 0], [100, 360]) },
            ),
          },
          (h) => {
            h.ellipse("dot", {
              size: [STROKE, STROKE],
              offset: [0, -RADIUS],
              fill: tint,
            });
          },
        );
        const hub = r.ellipse("hub", { size: [72, 72] });

        const sheet = r.group(
          "sheet",
          {
            offset: state.match(
              {
                uploading: keyframes(
                  bob,
                  [0, [0, 2], easing.inOut],
                  [0.7, [0, -3], easing.inOut],
                  [1.4, [0, 2]],
                ),
              },
              { default: [0, 0] },
            ),
            opacity: state.match({ done: 0, failed: 0.4 }, { default: 1 }),
            scale: state.match({ done: [0.5, 0.5] }, { default: [1, 1] }),
          },
          (d) => {
            d.rect("page", {
              size: [34, 42],
              radius: 6,
              fill: theme.match({ dark: "#e4e4e7", light: "#3f3f46" }),
            });
            d.rect("tag", {
              size: [18, 6],
              radius: 3,
              offset: [-4, -11],
              fill: file.match({
                pdf: files.pdf.tag,
                zip: files.zip.tag,
                mov: files.mov.tag,
              }),
            });
            for (const [i, width] of [22, 22, 14].entries()) {
              d.rect(`line-${i}`, {
                size: [width, 3],
                radius: 1.5,
                offset: [(width - 22) / 2, -1 + i * 7],
                fill: theme.match({ dark: "#a1a1aa", light: "#a1a1aa" }),
              });
            }
          },
        );

        r.group(
          "tick",
          {
            opacity: state.match({ done: 1 }, { default: 0 }),
            scale: state.match({ done: [1, 1] }, { default: [0.4, 0.4] }),
          },
          (t) => {
            t.ellipse("disc", { size: [64, 64], fill: status.done });
            t.group("short", { offset: [-11, 1], rotate: 45 }, (leg) => {
              leg.rect("stroke", {
                size: [14, 5],
                radius: 2.5,
                offset: [4.5, 0],
                fill: INK,
              });
            });
            t.group("long", { offset: [-4, 8], rotate: -50 }, (leg) => {
              leg.rect("stroke", {
                size: [24, 5],
                radius: 2.5,
                offset: [9.5, 0],
                fill: INK,
              });
            });
          },
        );
        return { rail, first, second, hub, sheet };
      });

      const name = g.text("name", {
        content: file.match({
          pdf: files.pdf.name,
          zip: files.zip.name,
          mov: files.mov.name,
        }),
        offset: [0, 12],
        fontSize: 18,
        weight: 700,
        fill: ink,
      });
      const detail = g.text("detail", {
        content: state.match({
          uploading: file.match({
            pdf: sent(files.pdf.megabytes),
            zip: sent(files.zip.megabytes),
            mov: sent(files.mov.megabytes),
          }),
          paused: "Paused · tap to resume",
          done: "Upload complete",
          failed: "Connection lost",
        }),
        offset: [0, 37],
        fontSize: 13,
        weight: 500,
        fill: theme.match({ dark: "#a1a1aa", light: "#52525b" }),
      });

      const action = g.group("action", { offset: [0, 96] }, (a) => {
        const pill = a.rect("pill", {
          size: [148, 44],
          radius: 22,
          fill: theme.match({ dark: "#2a2a31", light: "#eceef2" }),
        });
        const label = a.text("label", {
          content: state.match({
            uploading: "Pause",
            paused: "Resume",
            done: "Open file",
            failed: "Try again",
          }),
          fontSize: 15,
          weight: 600,
          fill: ink,
        });
        return { pill, label };
      });

      return { surface, ring, name, detail, action };
    },
  );

  return { card, state, file, theme, progress };
});

const { card } = upload.refs;
const { ring, action } = card;

export const uploadChecks = [
  check("Card stays on stage through the intro", onStage(card.surface)),
  check(
    "File name and detail fit inside the card for every file",
    inside(card.name, card.surface).and(inside(card.detail, card.surface)),
  ),
  check(
    "File name and detail are legible in both themes",
    legible({ layers: [card.name, card.detail], background: card.surface }),
  ),
  check(
    "Ring, name, detail and button never collide",
    apart(ring.rail, card.name, card.detail, action.pill),
  ),
  check(
    "Ring fill never sweeps past a full turn, in any state",
    within(ring.first.arc, "rotate", [-180, 0]).and(
      within(ring.second.arc, "rotate", [-180, 0]),
    ),
  ),
  check(
    "File icon stays inside the ring while it bobs",
    inside(ring.sheet, ring.hub),
  ),
  check(
    "Button label fits and is legible for every state",
    inside(action.label, action.pill).and(
      legible({ layers: [action.label], background: action.pill }),
    ),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
