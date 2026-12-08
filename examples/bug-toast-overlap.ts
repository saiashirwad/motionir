import { cubic, keyframes, scene } from "motionir";
import {
  apart,
  fits,
  inside,
  is,
  legible,
  readableSize,
  settled,
  within,
} from "motionir/expr";
import { check } from "motionir/prove";

const LOWER = 232;
const UPPER = 164;
const WIDE = 312;
const NARROW = 216;
const ORBIT = 9;
const settle = { transition: 0.5, ease: cubic(0.2, 0.7, 0.2, 1) } as const;

export const bugToastOverlap = scene(
  { size: [360, 300], duration: 12 },
  (s) => {
    const upload = s.choice("upload", ["hidden", "uploading", "done"], settle);
    const sync = s.choice("sync", ["hidden", "shown"], settle);
    const theme = s.choice("theme", ["dark", "light"]);
    const lead = s.loop("lead", { period: 2 });
    const chase = s.loop("chase", { period: 2.2 });

    const fill = theme.match({ dark: "#1f1f25", light: "#ffffff" });
    const ink = theme.match({ dark: "#fafafa", light: "#111114" });

    s.rect("backdrop", {
      size: [360, 300],
      offset: [180, 150],
      fill: theme.match({ dark: "#09090b", light: "#e9ebf0" }),
    });
    for (const [i, lineWidth] of [200, 264, 232, 150].entries()) {
      s.rect(`skeleton-${i}`, {
        size: [lineWidth, 14],
        radius: 7,
        offset: [32 + lineWidth / 2, 36 + i * 28],
        fill: theme.match({ dark: "#18181d", light: "#dcdfe6" }),
      });
    }

    const transfer = s.group(
      "transfer",
      {
        offset: upload.match({ hidden: [180, -40] }, { default: [180, LOWER] }),
      },
      (g) => {
        const surface = g.rect("surface", {
          size: upload.match(
            { uploading: [NARROW, 56] },
            { default: [WIDE, 56] },
          ),
          radius: 18,
          fill,
        });
        g.ellipse("badge", {
          size: [28, 28],
          offset: upload.match(
            { uploading: [28 - NARROW / 2, 0] },
            { default: [28 - WIDE / 2, 0] },
          ),
          fill: upload.match({ uploading: "#2563eb" }, { default: "#16a34a" }),
        });
        const label = g.text("label", {
          content: upload.match(
            { uploading: "Uploading 2 files…" },
            { default: "Upload complete · Q3-report.pdf" },
          ),
          offset: [14, 0],
          fontSize: 14,
          weight: 600,
          fill: ink,
        });
        return { surface, label };
      },
    );

    const syncing = s.group(
      "syncing",
      { offset: sync.match({ hidden: [540, UPPER], shown: [180, UPPER] }) },
      (g) => {
        const surface = g.rect("surface", {
          size: [WIDE, 56],
          radius: 18,
          fill,
        });
        const spinner = g.group(
          "spinner",
          { offset: [28 - WIDE / 2, 0] },
          (p) => {
            p.ellipse("rail", {
              size: [ORBIT * 2, ORBIT * 2],
              stroke: { width: 2, color: "#2563eb66" },
            });
            const first = p.group(
              "first",
              { rotate: keyframes(lead, [0, 0], [2, 360]) },
              (d) => {
                const dot = d.ellipse("dot", {
                  size: [6, 6],
                  offset: [0, -ORBIT],
                  fill: "#2563eb",
                });
                return { dot };
              },
            );
            const second = p.group(
              "second",
              { rotate: keyframes(chase, [0, 180], [2.2, 540]) },
              (d) => {
                const dot = d.ellipse("dot", {
                  size: [6, 6],
                  offset: [0, -ORBIT],
                  fill: "#60a5fa",
                });
                return { dot };
              },
            );
            return { first, second };
          },
        );
        const label = g.text("label", {
          content: "Syncing 3 devices…",
          offset: [14, 0],
          fontSize: 14,
          weight: 600,
          fill: ink,
        });
        return { surface, spinner, label };
      },
    );

    return { transfer, syncing, upload, sync, theme };
  },
);

const { transfer, syncing, upload, sync } = bugToastOverlap.refs;
const { spinner } = syncing;

export const bugToastOverlapChecks = [
  check(
    "BUG: the two toasts never overlap, even when one arrives mid-flight",
    apart(transfer.surface, syncing.surface),
  ),
  check(
    "BUG: upload label stays inside its toast while the toast resizes",
    inside(transfer.label, transfer.surface),
  ),
  check(
    "BUG: the two spinner dots never run into each other while the toast is up",
    is(sync, "shown").implies(apart(spinner.first.dot, spinner.second.dot)),
  ),
  check(
    "Upload label fits its toast once settled",
    settled(upload).implies(fits(transfer.label, transfer.surface)),
  ),
  check(
    "Sync label fits inside its toast",
    inside(syncing.label, syncing.surface),
  ),
  check(
    "Toast labels are legible in both themes",
    legible({ layers: [transfer.label], background: transfer.surface }).and(
      legible({ layers: [syncing.label], background: syncing.surface }),
    ),
  ),
  check(
    "Upload toast only travels straight down into the lower slot",
    within(transfer, "offset", [
      [180, -40],
      [180, LOWER],
    ]),
  ),
  check(
    "Sync toast only slides sideways along the upper slot",
    within(syncing, "offset", [
      [180, UPPER],
      [540, UPPER],
    ]),
  ),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
