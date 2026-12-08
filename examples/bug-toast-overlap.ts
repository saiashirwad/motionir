import { cubic, easing, keyframes, scene } from "motionir";
import { apart, inside, legible, readableSize, within } from "motionir/expr";
import { check } from "motionir/prove";

const LOWER = 232;
const UPPER = 164;
const settle = { transition: 0.5, ease: cubic(0.2, 0.7, 0.2, 1) } as const;

export const bugToastOverlap = scene({ size: [360, 300], duration: 3 }, (s) => {
  const upload = s.choice("upload", ["hidden", "shown"], settle);
  const sync = s.choice("sync", ["hidden", "shown"], settle);
  const theme = s.choice("theme", ["dark", "light"]);
  const pulse = s.loop("pulse", { period: 1.6 });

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
      offset: [32 + lineWidth / 2, 40 + i * 30],
      fill: theme.match({ dark: "#18181d", light: "#dcdfe6" }),
    });
  }

  const done = s.group(
    "done",
    { offset: upload.match({ hidden: [180, -40], shown: [180, LOWER] }) },
    (g) => {
      const surface = g.rect("surface", { size: [312, 56], radius: 18, fill });
      g.ellipse("badge", {
        size: [28, 28],
        offset: [-128, 0],
        fill: "#16a34a",
      });
      g.group("tick", { offset: [-128, 1] }, (t) => {
        t.rect("short", {
          size: [8, 3],
          radius: 1.5,
          offset: [-4, 1.5],
          rotate: 45,
          fill: "#ffffff",
        });
        t.rect("long", {
          size: [13, 3],
          radius: 1.5,
          offset: [2.5, -0.5],
          rotate: -50,
          fill: "#ffffff",
        });
      });
      const label = g.text("label", {
        content: "Upload complete · Q3-report.pdf",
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
      const surface = g.rect("surface", { size: [312, 56], radius: 18, fill });
      g.ellipse("badge", {
        size: [28, 28],
        offset: [-128, 0],
        fill: "#2563eb",
      });
      g.ellipse("dot", {
        size: [10, 10],
        offset: [-128, 0],
        fill: "#ffffff",
        scale: keyframes(
          pulse,
          [0, [0.6, 0.6], easing.inOut],
          [0.8, [1.2, 1.2], easing.inOut],
          [1.6, [0.6, 0.6]],
        ),
      });
      const label = g.text("label", {
        content: "Syncing 3 devices…",
        offset: [14, 0],
        fontSize: 14,
        weight: 600,
        fill: ink,
      });
      return { surface, label };
    },
  );

  return { done, syncing, upload, sync, theme };
});

const { done, syncing } = bugToastOverlap.refs;

export const bugToastOverlapChecks = [
  check(
    "BUG: the two toasts never overlap, even when one arrives mid-flight",
    apart(done.surface, syncing.surface),
  ),
  check(
    "Toast labels fit inside their toasts",
    inside(done.label, done.surface).and(
      inside(syncing.label, syncing.surface),
    ),
  ),
  check(
    "Toast labels are legible in both themes",
    legible({ layers: [done.label], background: done.surface }).and(
      legible({ layers: [syncing.label], background: syncing.surface }),
    ),
  ),
  check(
    "Upload toast only travels straight down into the lower slot",
    within(done, "offset", [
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
