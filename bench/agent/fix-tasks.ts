import {
  apart,
  fits,
  gap,
  inside,
  is,
  legible,
  onStage,
  readableSize,
  settled,
} from "motionir/expr";
import { check } from "motionir/prove";
import {
  boxCenterX,
  boxWidth,
  choiceCheck,
  distinctValues,
  durationCheck,
  layerCheck,
  loopCheck,
  proveIf,
  proveIfParam,
  rangeCheck,
  safeFrame,
  sinceCheck,
  sizeCheck,
} from "./helpers.ts";
import type { BenchmarkTask, PlannedProveCheck, ShapeCheck } from "./types.ts";

const drawerCollisionScene = `import { cubic, scene } from "motionir";

const spring = cubic(0.34, 1.56, 0.64, 1);

export const appShell = scene({ size: [360, 260], duration: 4 }, (s) => {
  const search = s.choice("search", ["closed", "open"], {
    transition: 0.4,
    ease: cubic(0.2, 0.7, 0.2, 1),
  });
  const drawer = s.choice("drawer", ["closed", "open"], {
    transition: 0.45,
    ease: spring,
  });

  s.rect("backdrop", { size: [360, 260], offset: [180, 130], fill: "#09090b" });

  s.group("top", { offset: [180, 48] }, (g) => {
    g.rect("searchBar", {
      size: search.match({ closed: [120, 44], open: [300, 44] }),
      radius: 22,
      fill: "#18181b",
      stroke: { width: 1, color: "#3f3f46" },
    });
    g.text("searchLabel", {
      content: search.match({
        closed: "Search",
        open: "Search files, people, or tags",
      }),
      fontSize: 14,
      weight: 500,
      fill: "#f4f4f5",
    });
  });

  s.group(
    "bottom",
    { offset: drawer.match({ closed: [180, 340], open: [180, 148] }) },
    (g) => {
      g.rect("sheet", {
        size: [320, 140],
        radius: 20,
        fill: "#1e293b",
      });
      g.text("sheetTitle", {
        content: "Quick actions",
        offset: [0, -34],
        fontSize: 16,
        weight: 600,
        fill: "#f8fafc",
      });
    },
  );

  return { search, drawer };
});
`;

const crossfadeContrastScene = `import { cubic, keyframes, scene } from "motionir";

export const statusCard = scene({ size: [380, 220], duration: 3 }, (s) => {
  const theme = s.choice("theme", ["light", "dark"], {
    transition: 0.45,
    ease: cubic(0.3, 0, 0.2, 1),
  });
  const severity = s.choice("severity", ["info", "warn", "critical"], {
    transition: 0.35,
  });
  const zoom = s.range("zoom", { min: 1, max: 1.4, initial: 1 });

  s.rect("backdrop", {
    size: [380, 220],
    offset: [190, 110],
    fill: theme.match({ light: "#e2e8f0", dark: "#09090b" }),
  });

  s.group("wrap", { offset: [190, 110] }, (g) => {
    g.rect("card", {
      size: [328, 172],
      radius: 20,
      fill: theme.match({ light: "#ffffff", dark: "#18181b" }),
    });
    g.text("heading", {
      content: "Deployment status",
      offset: [0, -44],
      scale: keyframes(zoom, [1, [1, 1]], [1.4, [1.4, 1.4]]),
      fontSize: 20,
      weight: 700,
      fill: theme.match({ light: "#111114", dark: "#fafafa" }),
    });
    g.text("detail", {
      content: "Cluster checks completed",
      offset: [0, -21],
      fontSize: 14,
      weight: 500,
      fill: theme.match({ light: "#3f3f46", dark: "#d4d4d8" }),
    });
    g.rect("badge", {
      size: [120, 32],
      radius: 16,
      offset: [0, 34],
      fill: severity.match({
        info: "#1d4ed8",
        warn: "#f59e0b",
        critical: "#b91c1c",
      }),
    });
    g.text("badgeLabel", {
      content: severity.match({
        info: "Healthy",
        warn: "Degraded",
        critical: "Incident",
      }),
      offset: [0, 34],
      fontSize: 13,
      weight: 600,
      fill: "#ffffff",
    });
  });

  return { theme, severity, zoom };
});
`;

const springOvershootScene = `import { cubic, scene } from "motionir";

const spring = cubic(0.34, 1.56, 0.64, 1);

export const filterPill = scene({ size: [360, 140], duration: 2 }, (s) => {
  const filter = s.choice("filter", ["all", "active", "done"], {
    transition: 0.4,
    ease: spring,
  });

  s.rect("backdrop", { size: [360, 140], offset: [180, 70], fill: "#09090b" });

  s.group("control", { offset: [180, 70] }, (g) => {
    g.rect("rail", { size: [300, 48], radius: 24, fill: "#18181b" });
    g.rect("thumb", {
      size: [92, 40],
      radius: 20,
      offset: filter.match({ all: [-98, 0], active: [0, 0], done: [98, 0] }),
      fill: "#2563eb",
    });
    g.text("optAll", {
      content: "All",
      offset: [-98, 0],
      fontSize: 14,
      weight: 600,
      fill: "#ffffff",
    });
    g.text("optActive", {
      content: "Active",
      offset: [0, 0],
      fontSize: 14,
      weight: 600,
      fill: "#ffffff",
    });
    g.text("optDone", {
      content: "Completed",
      offset: [98, 0],
      fontSize: 14,
      weight: 600,
      fill: "#ffffff",
    });
  });

  return { filter };
});
`;

const orbitDriftScene = `import { keyframes, scene } from "motionir";

export const syncOrbit = scene({ size: [320, 200], duration: 14 }, (s) => {
  const syncing = s.choice("syncing", ["idle", "active"], { transition: 0.3 });
  const orbitA = s.loop("orbitA", { period: 2.0 });
  const orbitB = s.loop("orbitB", { period: 2.3 });

  s.rect("backdrop", { size: [320, 200], offset: [160, 100], fill: "#09090b" });

  s.group("wrap", { offset: [160, 100] }, (g) => {
    g.rect("card", { size: [260, 152], radius: 20, fill: "#18181b" });
    g.group("orbitWrap", { offset: [0, -20] }, (o) => {
      o.rect("orbitBox", {
        size: [60, 60],
        radius: 14,
        fill: "#27272a",
      });
      o.group(
        "armA",
        {
          visible: syncing.is("active"),
          rotate: keyframes(orbitA, [0, 0], [2.0, 360]),
        },
        (a) => {
          a.ellipse("alphaDot", {
            size: [10, 10],
            offset: [0, -28],
            fill: "#38bdf8",
          });
        },
      );
      o.group(
        "armB",
        {
          visible: syncing.is("active"),
          rotate: keyframes(orbitB, [0, 180], [2.3, 540]),
        },
        (b) => {
          b.ellipse("betaDot", {
            size: [10, 10],
            offset: [0, -28],
            fill: "#818cf8",
          });
        },
      );
    });
    g.text("caption", {
      content: syncing.match({ idle: "Idle", active: "Syncing workspace..." }),
      offset: [0, 44],
      opacity: syncing.match({ idle: 0.35, active: 1 }),
      fontSize: 14,
      weight: 600,
      fill: "#f4f4f5",
    });
  });

  return { syncing };
});
`;

const localeCardScene = `import { easing, keyframes, scene } from "motionir";
import { inter, notoSansJP } from "motionir/fonts";

const discountSteps = Array.from(
  { length: 21 },
  (_, i) => [i * 5, \`\${i * 5}%\`, easing.step] as const,
);

export const checkoutCard = scene(
  { size: [420, 200], duration: 2, fonts: [...inter, ...notoSansJP] },
  (s) => {
    const locale = s.choice("locale", ["en", "de", "ja"]);
    const plan = s.choice("plan", ["starter", "pro"], {
      transition: 0.35,
      ease: easing.back,
    });
    const discount = s.range("discount", { min: 0, max: 100, initial: 20 });

    s.rect("backdrop", {
      size: [420, 200],
      offset: [210, 100],
      fill: "#0f172a",
    });

    s.group("wrap", { offset: [210, 100] }, (g) => {
      g.rect("card", { size: [376, 156], radius: 20, fill: "#1e293b" });
      g.text("priceText", {
        content: locale.match({
          en: "$29 / month",
          de: "29 € / Monat",
          ja: "月額 ¥3,980",
        }),
        offset: [-62, -34],
        fontSize: 18,
        weight: 700,
        fill: "#f8fafc",
      });
      g.group(
        "chip",
        { offset: plan.match({ starter: [120, -34], pro: [22, -34] }) },
        (c) => {
          c.rect("discountPill", {
            size: [46, 26],
            radius: 13,
            fill: "#15803d",
          });
          c.text("discountTag", {
            content: keyframes(discount, ...discountSteps),
            fontSize: 13,
            weight: 600,
            fill: "#ffffff",
          });
        },
      );
      g.rect("ctaBtn", {
        size: plan.match({ starter: [164, 46], pro: [248, 46] }),
        radius: 14,
        offset: [0, 32],
        fill: "#4338ca",
      });
      g.text("ctaLabel", {
        content: locale.match({
          en: "Start free",
          de: "Jetzt kostenlos starten",
          ja: "無料で始める",
        }),
        offset: [0, 32],
        fontSize: 15,
        weight: 600,
        fill: "#ffffff",
      });
    });

    return { locale, plan, discount };
  },
);
`;

const shakeClipScene = `import { keyframes, scene } from "motionir";

export const pinCard = scene({ size: [340, 200], duration: 2 }, (s) => {
  const pinState = s.choice("pinState", ["entry", "ok", "wrong"], {
    transition: 0.25,
  });
  const wrongShake = s.since("wrongShake", pinState, {
    edge: "enter",
    value: "wrong",
    duration: 0.45,
  });

  s.rect("backdrop", { size: [340, 200], offset: [170, 100], fill: "#09090b" });

  s.group("wrap", { offset: [170, 100] }, (g) => {
    g.rect("card", { size: [280, 156], radius: 20, fill: "#18181b" });
    g.group(
      "pinRow",
      {
        offset: keyframes(
          wrongShake,
          [0, [0, -14]],
          [0.09, [-24, -14]],
          [0.18, [22, -14]],
          [0.27, [-16, -14]],
          [0.36, [10, -14]],
          [0.45, [0, -14]],
        ),
      },
      (r) => {
        r.rect("box1", {
          size: [44, 52],
          radius: 10,
          offset: [-102, 0],
          fill: "#27272a",
        });
        r.text("digit1", {
          content: "4",
          offset: [-102, 0],
          fontSize: 20,
          weight: 700,
          fill: "#fafafa",
        });
        r.rect("box2", {
          size: [44, 52],
          radius: 10,
          offset: [-34, 0],
          fill: "#27272a",
        });
        r.text("digit2", {
          content: "8",
          offset: [-34, 0],
          fontSize: 20,
          weight: 700,
          fill: "#fafafa",
        });
        r.rect("box3", {
          size: [44, 52],
          radius: 10,
          offset: [34, 0],
          fill: "#27272a",
        });
        r.text("digit3", {
          content: "2",
          offset: [34, 0],
          fontSize: 20,
          weight: 700,
          fill: "#fafafa",
        });
        r.rect("box4", {
          size: [44, 52],
          radius: 10,
          offset: [102, 0],
          fill: "#27272a",
        });
      },
    );
    g.text("digit4", {
      content: "9",
      offset: [102, -14],
      fontSize: 20,
      weight: 700,
      fill: "#fafafa",
    });
    g.text("errorMsg", {
      content: pinState.match({
        entry: "Enter 4-digit passcode",
        ok: "Passcode accepted",
        wrong: "Incorrect code — try again",
      }),
      offset: [0, 46],
      fontSize: 13,
      weight: 600,
      fill: pinState.match({
        entry: "#d4d4d8",
        ok: "#4ade80",
        wrong: "#dc2626",
      }),
    });
  });

  return { pinState };
});
`;

const rangeMeterScene = `import { easing, keyframes, scene } from "motionir";

const quotaSteps = Array.from(
  { length: 21 },
  (_, i) => [i * 5, \`\${i * 5} / 100 GB\`, easing.step] as const,
);

export const storageQuota = scene({ size: [400, 180], duration: 2 }, (s) => {
  const usedGb = s.range("usedGb", { min: 0, max: 100, initial: 45 });
  const tier = s.choice("tier", ["free", "team"], { transition: 0.3 });

  s.rect("backdrop", { size: [400, 180], offset: [200, 90], fill: "#0f172a" });

  s.group("wrap", { offset: [200, 90] }, (g) => {
    g.rect("card", { size: [352, 132], radius: 18, fill: "#1e293b" });
    g.rect("tierPill", {
      size: [72, 26],
      radius: 13,
      offset: [-110, -28],
      fill: "#334155",
    });
    g.text("tierLabel", {
      content: tier.match({ free: "Free", team: "Team Plan" }),
      offset: [-110, -28],
      fontSize: 13,
      weight: 600,
      fill: "#f8fafc",
    });
    g.text("quotaLabel", {
      content: keyframes(usedGb, ...quotaSteps),
      offset: [92, -22],
      fontSize: 14,
      weight: 600,
      fill: "#f8fafc",
    });
    g.rect("barTrack", {
      size: [280, 14],
      radius: 7,
      offset: [0, 26],
      fill: "#334155",
    });
    g.rect("barFill", {
      size: keyframes(usedGb, [0, [0, 14]], [100, [280, 14]]),
      radius: 7,
      offset: [-70, 26],
      fill: "#38bdf8",
    });
    g.ellipse("marker", {
      size: [16, 16],
      offset: keyframes(usedGb, [0, [-140, -14]], [100, [140, -14]]),
      fill: "#f8fafc",
    });
  });

  return { usedGb, tier };
});
`;

export const fixTasks: ReadonlyArray<BenchmarkTask> = [
  {
    id: "fix-drawer-collision",
    title: "Fix Drawer Overshoot & Search Bar Overflow",
    track: "fix",
    category: "bug-fix-collision",
    initialScene: drawerCollisionScene,
    brief: [
      "Fix the subtle animation bugs in the existing `scene.ts` (keep the `360×260` canvas, `4s` duration, choices `search` and `drawer` with smooth transitions, and the existing layers `searchBar`, `searchLabel`, `sheet`, `sheetTitle`).",
      "- Intended behavior:",
      "  - `searchBar` and `sheet` must keep at least `8px` of separation at EVERY instant—even during spring overshoot and rapid interrupted open/close toggles.",
      "  - `searchLabel` must NEVER stick outside `searchBar` even mid-transition while `searchBar` is resizing, and must fit with at least `14px` horizontal padding once settled.",
      "  - When settled `open`, `sheet` must rest on stage; `searchLabel` and `sheetTitle` must stay WCAG AA legible (`>= 4.5`) and at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const searchBar = layerCheck(ir, "searchBar");
      const searchLabel = layerCheck(ir, "searchLabel", "text");
      const sheet = layerCheck(ir, "sheet");
      const sheetTitle = layerCheck(ir, "sheetTitle", "text");
      const sClosed = safeFrame(scene, {
        time: 2,
        params: { search: "closed", drawer: "closed" },
        events: [],
      });
      const sOpen = safeFrame(scene, {
        time: 2,
        params: { search: "open", drawer: "open" },
        events: [],
      });
      const barWidens =
        searchBar.id !== undefined &&
        sClosed !== undefined &&
        sOpen !== undefined &&
        (boxWidth(sOpen.bounds(searchBar.id)) ?? 0) -
          (boxWidth(sClosed.bounds(searchBar.id)) ?? 0) >=
          60;
      const sheetSlides =
        sheet.id !== undefined &&
        sClosed !== undefined &&
        sOpen !== undefined &&
        distinctValues(
          [sClosed.bounds(sheet.id)?.min[1], sOpen.bounds(sheet.id)?.min[1]],
          60,
        );
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 360, 260),
        choiceCheck(ir, "search", ["closed", "open"], 0.2),
        choiceCheck(ir, "drawer", ["closed", "open"], 0.2),
        searchBar.check,
        searchLabel.check,
        sheet.check,
        sheetTitle.check,
        { label: "Search bar widens when open", pass: barWidens },
        {
          label: "Sheet animates vertically when drawer opens",
          pass: sheetSlides,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Search bar and sheet keep at least 8px separation even mid-overshoot",
          [
            ["searchBar", searchBar.id],
            ["sheet", sheet.id],
          ],
          () =>
            apart(searchBar.id!, sheet.id!).and(
              gap(searchBar.id!, sheet.id!).ge(8),
            ),
        ),
        proveIf(
          "Search label stays inside search bar even mid-resize",
          [
            ["searchLabel", searchLabel.id],
            ["searchBar", searchBar.id],
          ],
          () => inside(searchLabel.id!, searchBar.id!),
        ),
        proveIfParam(
          ir,
          "Search label fits with 14px padding once settled",
          ["search"],
          [
            ["searchLabel", searchLabel.id],
            ["searchBar", searchBar.id],
          ],
          () =>
            settled("search").implies(
              fits(searchLabel.id!, searchBar.id!, { padding: [14, 0] }),
            ),
        ),
        proveIfParam(
          ir,
          "Sheet rests on stage when settled open",
          ["drawer"],
          [["sheet", sheet.id]],
          () =>
            settled("drawer")
              .and(is("drawer", "open"))
              .implies(onStage(sheet.id!)),
        ),
        proveIf(
          "Search label and sheet title are legible",
          [
            ["searchLabel", searchLabel.id],
            ["searchBar", searchBar.id],
            ["sheetTitle", sheetTitle.id],
            ["sheet", sheet.id],
          ],
          () =>
            legible({
              layers: [searchLabel.id!],
              background: searchBar.id!,
            }).and(
              legible({ layers: [sheetTitle.id!], background: sheet.id! }),
            ),
        ),
        {
          kind: "check",
          check: check("Text is at least 12px", readableSize({ min: 12 })),
        },
      ];
      return { shapeChecks, proveChecks };
    },
  },
  {
    id: "fix-crossfade-contrast",
    title: "Fix Mid-Crossfade Contrast & Zoom Collision",
    track: "fix",
    category: "bug-fix-legibility",
    initialScene: crossfadeContrastScene,
    brief: [
      "Fix the subtle legibility and range-scaling bugs in `scene.ts` (keep the `380×220` canvas, params `theme` (`light`/`dark`), `severity` (`info`/`warn`/`critical` with transition `>= 0.2s`), range `zoom` `[1, 1.4]`, and layers `card`, `heading`, `detail`, `badge`, `badgeLabel`).",
      "- Intended behavior:",
      "  - `heading` and `detail` must remain WCAG AA legible (`>= 4.5`) against `card` at EVERY instant—never dipping into illegible mid-grey during a theme switch.",
      "  - `badgeLabel` must remain WCAG AA legible (`>= 4.5`) against `badge` across every `severity` state and mid-crossfade, and fit inside `badge` with `10px` horizontal padding.",
      "  - Across the entire `zoom ∈ [1, 1.4]` range, `heading`, `detail`, and `badge` must stay inside `card` with at least `6px` between `heading` and `detail` and `8px` between `detail` and `badge`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const heading = layerCheck(ir, "heading", "text");
      const detail = layerCheck(ir, "detail", "text");
      const badge = layerCheck(ir, "badge");
      const badgeLabel = layerCheck(ir, "badgeLabel", "text");
      const fLight = safeFrame(scene, {
        time: 1,
        params: { theme: "light", severity: "info", zoom: 1 },
        events: [],
      });
      const fDark = safeFrame(scene, {
        time: 1,
        params: { theme: "dark", severity: "info", zoom: 1 },
        events: [],
      });
      const fBig = safeFrame(scene, {
        time: 1,
        params: { theme: "light", severity: "info", zoom: 1.4 },
        events: [],
      });
      const themeSwitches =
        card.id !== undefined &&
        fLight !== undefined &&
        fDark !== undefined &&
        JSON.stringify(fLight.layer(card.id).fill) !==
          JSON.stringify(fDark.layer(card.id).fill);
      const headingScales =
        heading.id !== undefined &&
        fLight !== undefined &&
        fBig !== undefined &&
        distinctValues(
          [
            boxWidth(fLight.bounds(heading.id)),
            boxWidth(fBig.bounds(heading.id)),
          ],
          20,
        );
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 380, 220),
        choiceCheck(ir, "theme", ["light", "dark"]),
        choiceCheck(ir, "severity", ["info", "warn", "critical"], 0.2),
        rangeCheck(ir, "zoom", 1, 1.4),
        card.check,
        heading.check,
        detail.check,
        badge.check,
        badgeLabel.check,
        {
          label: "Card switches fill between light and dark",
          pass: themeSwitches,
        },
        { label: "Heading scales with zoom range", pass: headingScales },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "Heading, detail, and badge stay inside card with clean spacing across zoom [1, 1.4]",
          [
            ["card", card.id],
            ["heading", heading.id],
            ["detail", detail.id],
            ["badge", badge.id],
          ],
          () =>
            inside(heading.id!, card.id!)
              .and(inside(detail.id!, card.id!))
              .and(inside(badge.id!, card.id!))
              .and(gap(heading.id!, detail.id!).ge(6))
              .and(gap(detail.id!, badge.id!).ge(8)),
        ),
        proveIf(
          "Badge label fits with 10px horizontal padding",
          [
            ["badgeLabel", badgeLabel.id],
            ["badge", badge.id],
          ],
          () => fits(badgeLabel.id!, badge.id!, { padding: [10, 0] }),
        ),
        proveIf(
          "Heading and detail stay legible on card at all times",
          [
            ["heading", heading.id],
            ["detail", detail.id],
            ["card", card.id],
          ],
          () =>
            legible({
              layers: [heading.id!, detail.id!],
              background: card.id!,
            }),
        ),
        proveIf(
          "Badge label stays legible on badge across all severity crossfades",
          [
            ["badgeLabel", badgeLabel.id],
            ["badge", badge.id],
          ],
          () => legible({ layers: [badgeLabel.id!], background: badge.id! }),
        ),
        {
          kind: "check",
          check: check("Text is at least 12px", readableSize({ min: 12 })),
        },
      ];
      return { shapeChecks, proveChecks };
    },
  },
  {
    id: "fix-spring-overshoot",
    title: "Fix Segmented Filter Spring Overshoot & Padding",
    track: "fix",
    category: "bug-fix-overshoot",
    initialScene: springOvershootScene,
    brief: [
      "Fix the spring-overshoot and label-padding bugs in `scene.ts` (keep the `360×140` canvas, choice `filter` (`all`, `active`, `done`) with a smooth transition (`>= 0.25s`), and layers `rail`, `thumb`, `optAll`, `optActive`, `optDone`).",
      "- Intended behavior:",
      "  - Keep the smooth animated slide on `filter`, but fix the easing/geometry/offsets so `thumb` NEVER pokes outside `rail`—even on full jumps (`all <-> done`) and rapid interrupted double-taps.",
      "  - All three option labels stay apart and inside `rail`, and once settled on any option, the active label fits inside `thumb` with at least `10px` horizontal padding and is legible on `thumb`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const rail = layerCheck(ir, "rail");
      const thumb = layerCheck(ir, "thumb");
      const optAll = layerCheck(ir, "optAll", "text");
      const optActive = layerCheck(ir, "optActive", "text");
      const optDone = layerCheck(ir, "optDone", "text");
      const xs = (["all", "active", "done"] as const).map((filter) => {
        const frame = safeFrame(scene, {
          time: 1,
          params: { filter },
          events: [],
        });
        return thumb.id && frame
          ? boxCenterX(frame.bounds(thumb.id))
          : undefined;
      });
      const ordered =
        xs[0] !== undefined &&
        xs[1] !== undefined &&
        xs[2] !== undefined &&
        xs[1] - xs[0] >= 40 &&
        xs[2] - xs[1] >= 40;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 360, 140),
        choiceCheck(ir, "filter", ["all", "active", "done"], 0.25),
        rail.check,
        thumb.check,
        optAll.check,
        optActive.check,
        optDone.check,
        { label: "Thumb travels across all three filter stops", pass: ordered },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Rail stays on stage", [["rail", rail.id]], () =>
          onStage(rail.id!),
        ),
        proveIf(
          "Thumb stays strictly inside rail even on full spring jumps and double-taps",
          [
            ["thumb", thumb.id],
            ["rail", rail.id],
          ],
          () => inside(thumb.id!, rail.id!),
        ),
        proveIf(
          "Option labels stay apart and inside rail",
          [
            ["rail", rail.id],
            ["optAll", optAll.id],
            ["optActive", optActive.id],
            ["optDone", optDone.id],
          ],
          () =>
            apart(optAll.id!, optActive.id!, optDone.id!)
              .and(inside(optAll.id!, rail.id!))
              .and(inside(optActive.id!, rail.id!))
              .and(inside(optDone.id!, rail.id!)),
        ),
        proveIfParam(
          ir,
          "Active label fits inside thumb with 10px padding and is legible once settled",
          ["filter"],
          [
            ["thumb", thumb.id],
            ["optAll", optAll.id],
            ["optActive", optActive.id],
            ["optDone", optDone.id],
          ],
          () =>
            settled("filter").implies(
              is("filter", "all")
                .implies(
                  fits(optAll.id!, thumb.id!, { padding: [10, 0] }).and(
                    legible({ layers: [optAll.id!], background: thumb.id! }),
                  ),
                )
                .and(
                  is("filter", "active").implies(
                    fits(optActive.id!, thumb.id!, { padding: [10, 0] }).and(
                      legible({
                        layers: [optActive.id!],
                        background: thumb.id!,
                      }),
                    ),
                  ),
                )
                .and(
                  is("filter", "done").implies(
                    fits(optDone.id!, thumb.id!, { padding: [10, 0] }).and(
                      legible({ layers: [optDone.id!], background: thumb.id! }),
                    ),
                  ),
                ),
            ),
        ),
      ];
      return { shapeChecks, proveChecks };
    },
  },
  {
    id: "fix-orbit-drift",
    title: "Fix Orbiting Dots Phase Drift, Bounds & Caption Contrast",
    track: "fix",
    category: "bug-fix-loop-drift",
    initialScene: orbitDriftScene,
    brief: [
      "Fix the long-horizon loop, containment, and legibility bugs in `scene.ts` (keep the `320×200` canvas, `14s` duration, choice `syncing` (`idle`/`active`, transition `>= 0.2s`), continuous looping animation on `alphaDot` and `betaDot`, and layers `card`, `orbitBox`, `alphaDot`, `betaDot`, `caption`).",
      "- Intended behavior:",
      "  - Both `alphaDot` and `betaDot` must keep orbiting continuously while `syncing` is `active`, stay strictly INSIDE `orbitBox` at all angles, and NEVER collide over the entire 14-second duration.",
      "  - `orbitBox` and `caption` stay inside `card` and apart, and `caption` stays WCAG AA legible (`>= 4.5`) against `card` in both states and mid-transition.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const orbitBox = layerCheck(ir, "orbitBox");
      const alphaDot = layerCheck(ir, "alphaDot");
      const betaDot = layerCheck(ir, "betaDot");
      const caption = layerCheck(ir, "caption", "text");
      const xs = [0, 0.4, 0.8, 1.2, 1.6].map((time) => {
        const frame = safeFrame(scene, {
          time,
          params: { syncing: "active" },
          events: [],
        });
        return alphaDot.id && frame
          ? boxCenterX(frame.bounds(alphaDot.id))
          : undefined;
      });
      const orbits = distinctValues(xs, 10);
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 320, 200),
        durationCheck(ir, 12),
        choiceCheck(ir, "syncing", ["idle", "active"], 0.2),
        loopCheck(ir),
        card.check,
        orbitBox.check,
        alphaDot.check,
        betaDot.check,
        caption.check,
        {
          label: "Satellite dots continuously orbit while active",
          pass: orbits,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIfParam(
          ir,
          "Orbiting dots never collide over the full 14s duration while active",
          ["syncing"],
          [
            ["alphaDot", alphaDot.id],
            ["betaDot", betaDot.id],
          ],
          () =>
            is("syncing", "active").implies(apart(alphaDot.id!, betaDot.id!)),
        ),
        proveIf(
          "Both orbiting dots stay strictly inside orbitBox at all angles",
          [
            ["alphaDot", alphaDot.id],
            ["betaDot", betaDot.id],
            ["orbitBox", orbitBox.id],
          ],
          () =>
            inside(alphaDot.id!, orbitBox.id!).and(
              inside(betaDot.id!, orbitBox.id!),
            ),
        ),
        proveIf(
          "OrbitBox and caption stay inside card and apart",
          [
            ["card", card.id],
            ["orbitBox", orbitBox.id],
            ["caption", caption.id],
          ],
          () =>
            inside(orbitBox.id!, card.id!)
              .and(inside(caption.id!, card.id!))
              .and(apart(orbitBox.id!, caption.id!)),
        ),
        proveIf(
          "Caption is legible on card at all times",
          [
            ["caption", caption.id],
            ["card", card.id],
          ],
          () => legible({ layers: [caption.id!], background: card.id! }),
        ),
      ];
      return { shapeChecks, proveChecks };
    },
  },
  {
    id: "fix-locale-card",
    title: "Fix Locale Overflow, 100% Discount Chip & Spring Collision",
    track: "fix",
    category: "bug-fix-i18n-range",
    initialScene: localeCardScene,
    brief: [
      "Fix the localization, extreme-range, and spring-collision bugs in `scene.ts` (keep the `420×200` canvas, bundled Inter + Noto Sans JP fonts, choices `locale` (`en`/`de`/`ja`) and `plan` (`starter`/`pro`, transition `>= 0.2s`), range `discount` `[0, 100]`, and layers `card`, `priceText`, `discountPill`, `discountTag`, `ctaBtn`, `ctaLabel`).",
      "- Intended behavior:",
      "  - `ctaLabel` must fit inside `ctaBtn` with at least `14px` horizontal padding across EVERY `locale × plan` combination once settled.",
      "  - `discountTag` must fit inside `discountPill` with at least `6px` horizontal padding across the ENTIRE `discount ∈ [0, 100]` range (including `100%`).",
      "  - `discountPill` must NEVER overlap `priceText` even mid-transition during `starter <-> pro` spring motion, and all elements must stay inside `card` and legible.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const priceText = layerCheck(ir, "priceText", "text");
      const discountPill = layerCheck(ir, "discountPill");
      const discountTag = layerCheck(ir, "discountTag", "text");
      const ctaBtn = layerCheck(ir, "ctaBtn");
      const ctaLabel = layerCheck(ir, "ctaLabel", "text");
      const fDe = safeFrame(scene, {
        time: 1,
        params: { locale: "de", plan: "starter", discount: 100 },
        events: [],
      });
      const fJa = safeFrame(scene, {
        time: 1,
        params: { locale: "ja", plan: "pro", discount: 0 },
        events: [],
      });
      const localesOk =
        ctaLabel.id !== undefined &&
        fDe?.layer(ctaLabel.id).content === "Jetzt kostenlos starten" &&
        fJa?.layer(ctaLabel.id).content === "無料で始める";
      const discountOk =
        discountTag.id !== undefined &&
        fDe?.layer(discountTag.id).content === "100%" &&
        fJa?.layer(discountTag.id).content === "0%";
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 420, 200),
        choiceCheck(ir, "locale", ["en", "de", "ja"]),
        choiceCheck(ir, "plan", ["starter", "pro"], 0.2),
        rangeCheck(ir, "discount", 0, 100),
        card.check,
        priceText.check,
        discountPill.check,
        discountTag.check,
        ctaBtn.check,
        ctaLabel.check,
        {
          label: "German and Japanese CTA labels are preserved",
          pass: localesOk,
        },
        { label: "Discount tag spans 0% to 100%", pass: discountOk },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "Price, discount pill, and CTA button stay inside card",
          [
            ["card", card.id],
            ["priceText", priceText.id],
            ["discountPill", discountPill.id],
            ["ctaBtn", ctaBtn.id],
          ],
          () =>
            inside(priceText.id!, card.id!)
              .and(inside(discountPill.id!, card.id!))
              .and(inside(ctaBtn.id!, card.id!)),
        ),
        proveIf(
          "Discount pill never overlaps price text even during spring transitions",
          [
            ["discountPill", discountPill.id],
            ["priceText", priceText.id],
          ],
          () => apart(discountPill.id!, priceText.id!),
        ),
        proveIf(
          "Discount tag fits with 6px padding across the entire [0, 100] range",
          [
            ["discountTag", discountTag.id],
            ["discountPill", discountPill.id],
          ],
          () => fits(discountTag.id!, discountPill.id!, { padding: [6, 0] }),
        ),
        proveIfParam(
          ir,
          "CTA label fits with 14px padding in every locale and plan once settled",
          ["plan"],
          [
            ["ctaLabel", ctaLabel.id],
            ["ctaBtn", ctaBtn.id],
          ],
          () =>
            settled("plan").implies(
              fits(ctaLabel.id!, ctaBtn.id!, { padding: [14, 0] }),
            ),
        ),
        proveIf(
          "All labels are legible on their surfaces",
          [
            ["priceText", priceText.id],
            ["card", card.id],
            ["discountTag", discountTag.id],
            ["discountPill", discountPill.id],
            ["ctaLabel", ctaLabel.id],
            ["ctaBtn", ctaBtn.id],
          ],
          () =>
            legible({ layers: [priceText.id!], background: card.id! })
              .and(
                legible({
                  layers: [discountTag.id!],
                  background: discountPill.id!,
                }),
              )
              .and(legible({ layers: [ctaLabel.id!], background: ctaBtn.id! })),
        ),
      ];
      return { shapeChecks, proveChecks };
    },
  },
  {
    id: "fix-shake-clip",
    title: "Fix PIN Shake Overflow, Detached Digit & Error Contrast",
    track: "fix",
    category: "bug-fix-trigger",
    initialScene: shakeClipScene,
    brief: [
      "Fix the error-shake, hierarchy, and legibility bugs in `scene.ts` (keep the `340×200` canvas, choice `pinState` (`entry`/`ok`/`wrong`), `since` enter trigger on `wrong`, and layers `card`, `box1`..`box4`, `digit1`..`digit4`, `errorMsg`).",
      "- Intended behavior:",
      "  - Entering `wrong` must still visibly shake all four PIN boxes horizontally (`>= 6px` peak-to-peak deflection), while keeping all four boxes strictly INSIDE `card` at every instant.",
      "  - Every digit (`digit1`..`digit4`) must stay strictly inside its corresponding box (`box1`..`box4`) at every instant—including mid-shake.",
      "  - The four boxes stay apart from each other and from `errorMsg`; `errorMsg` and digits stay WCAG AA legible (`>= 4.5`) in every state.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const box1 = layerCheck(ir, "box1");
      const box2 = layerCheck(ir, "box2");
      const box3 = layerCheck(ir, "box3");
      const box4 = layerCheck(ir, "box4");
      const digit1 = layerCheck(ir, "digit1", "text");
      const digit2 = layerCheck(ir, "digit2", "text");
      const digit3 = layerCheck(ir, "digit3", "text");
      const digit4 = layerCheck(ir, "digit4", "text");
      const errorMsg = layerCheck(ir, "errorMsg", "text");
      const xs = [0.5, 0.56, 0.62, 0.68, 0.74, 0.8].map((time) => {
        const frame = safeFrame(scene, {
          time,
          params: { pinState: "entry" },
          events: [
            { kind: "choose", at: 0.5, param: "pinState", value: "wrong" },
          ],
        });
        return box1.id && frame ? boxCenterX(frame.bounds(box1.id)) : undefined;
      });
      const shakes = distinctValues(xs, 6);
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 340, 200),
        choiceCheck(ir, "pinState", ["entry", "ok", "wrong"], 0.1),
        sinceCheck(ir, "pinState", "enter", "wrong"),
        card.check,
        box1.check,
        box2.check,
        box3.check,
        box4.check,
        digit1.check,
        digit2.check,
        digit3.check,
        digit4.check,
        errorMsg.check,
        {
          label: "PIN boxes deflect horizontally during wrong trigger",
          pass: shakes,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "All 4 PIN boxes stay inside card even at peak shake",
          [
            ["card", card.id],
            ["box1", box1.id],
            ["box2", box2.id],
            ["box3", box3.id],
            ["box4", box4.id],
          ],
          () =>
            inside(box1.id!, card.id!)
              .and(inside(box2.id!, card.id!))
              .and(inside(box3.id!, card.id!))
              .and(inside(box4.id!, card.id!)),
        ),
        proveIf(
          "Every digit stays inside its PIN box even mid-shake",
          [
            ["box1", box1.id],
            ["box2", box2.id],
            ["box3", box3.id],
            ["box4", box4.id],
            ["digit1", digit1.id],
            ["digit2", digit2.id],
            ["digit3", digit3.id],
            ["digit4", digit4.id],
          ],
          () =>
            inside(digit1.id!, box1.id!)
              .and(inside(digit2.id!, box2.id!))
              .and(inside(digit3.id!, box3.id!))
              .and(inside(digit4.id!, box4.id!)),
        ),
        proveIf(
          "PIN boxes stay apart from each other and from errorMsg",
          [
            ["box1", box1.id],
            ["box2", box2.id],
            ["box3", box3.id],
            ["box4", box4.id],
            ["errorMsg", errorMsg.id],
          ],
          () => apart(box1.id!, box2.id!, box3.id!, box4.id!, errorMsg.id!),
        ),
        proveIf(
          "Error message and digits are legible in every state",
          [
            ["errorMsg", errorMsg.id],
            ["card", card.id],
            ["digit1", digit1.id],
            ["box1", box1.id],
          ],
          () =>
            legible({ layers: [errorMsg.id!], background: card.id! }).and(
              legible({ layers: [digit1.id!], background: box1.id! }),
            ),
        ),
      ];
      return { shapeChecks, proveChecks };
    },
  },
  {
    id: "fix-range-meter",
    title: "Fix Storage Meter Fill Alignment, Marker Collision & Pill Fit",
    track: "fix",
    category: "bug-fix-range",
    initialScene: rangeMeterScene,
    brief: [
      "Fix the extreme-range alignment, marker collision, and pill overflow bugs in `scene.ts` (keep the `400×180` canvas, range `usedGb` `[0, 100]`, choice `tier` (`free`/`team`, transition `>= 0.2s`), and layers `card`, `tierPill`, `tierLabel`, `quotaLabel`, `barTrack`, `barFill`, `marker`).",
      "- Intended behavior:",
      "  - `barFill` must grow left-to-right with `usedGb` and stay strictly INSIDE `barTrack` across EVERY `usedGb ∈ [0, 100]` (including `0` and `100`).",
      "  - `marker` must track `usedGb` from the left end to the right end of `barTrack`, stay on stage, and NEVER overlap `quotaLabel` or `tierPill` across the entire `[0, 100]` range.",
      "  - `tierLabel` must fit inside `tierPill` with at least `10px` horizontal padding once settled, `tierPill` and `quotaLabel` stay apart, and all text stays WCAG AA legible.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const tierPill = layerCheck(ir, "tierPill");
      const tierLabel = layerCheck(ir, "tierLabel", "text");
      const quotaLabel = layerCheck(ir, "quotaLabel", "text");
      const barTrack = layerCheck(ir, "barTrack");
      const barFill = layerCheck(ir, "barFill");
      const marker = layerCheck(ir, "marker");
      const f0 = safeFrame(scene, {
        time: 0,
        params: { usedGb: 0, tier: "free" },
        events: [],
      });
      const f100 = safeFrame(scene, {
        time: 0,
        params: { usedGb: 100, tier: "team" },
        events: [],
      });
      const fillGrows =
        barFill.id !== undefined &&
        f0 !== undefined &&
        f100 !== undefined &&
        (boxWidth(f100.bounds(barFill.id)) ?? 0) -
          (boxWidth(f0.bounds(barFill.id)) ?? 0) >=
          180;
      const markerMoves =
        marker.id !== undefined &&
        f0 !== undefined &&
        f100 !== undefined &&
        (boxCenterX(f100.bounds(marker.id)) ?? 0) -
          (boxCenterX(f0.bounds(marker.id)) ?? 0) >=
          180;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 400, 180),
        rangeCheck(ir, "usedGb", 0, 100),
        choiceCheck(ir, "tier", ["free", "team"], 0.2),
        card.check,
        tierPill.check,
        tierLabel.check,
        quotaLabel.check,
        barTrack.check,
        barFill.check,
        marker.check,
        { label: "Bar fill grows from 0 to 100 GB", pass: fillGrows },
        {
          label: "Marker travels across bar track from 0 to 100 GB",
          pass: markerMoves,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Card and marker stay on stage",
          [
            ["card", card.id],
            ["marker", marker.id],
          ],
          () => onStage(card.id!).and(onStage(marker.id!)),
        ),
        proveIf(
          "Bar fill stays strictly inside bar track across all usedGb [0, 100]",
          [
            ["barFill", barFill.id],
            ["barTrack", barTrack.id],
          ],
          () => inside(barFill.id!, barTrack.id!),
        ),
        proveIf(
          "Marker never overlaps quotaLabel or tierPill across [0, 100]",
          [
            ["marker", marker.id],
            ["quotaLabel", quotaLabel.id],
            ["tierPill", tierPill.id],
          ],
          () =>
            apart(marker.id!, quotaLabel.id!)
              .and(apart(marker.id!, tierPill.id!))
              .and(apart(tierPill.id!, quotaLabel.id!)),
        ),
        proveIfParam(
          ir,
          "Tier label fits inside tier pill with 10px padding once settled",
          ["tier"],
          [
            ["tierLabel", tierLabel.id],
            ["tierPill", tierPill.id],
          ],
          () =>
            settled("tier").implies(
              fits(tierLabel.id!, tierPill.id!, { padding: [10, 0] }),
            ),
        ),
        proveIf(
          "Quota label and tier label are legible",
          [
            ["quotaLabel", quotaLabel.id],
            ["card", card.id],
            ["tierLabel", tierLabel.id],
            ["tierPill", tierPill.id],
          ],
          () =>
            legible({ layers: [quotaLabel.id!], background: card.id! }).and(
              legible({ layers: [tierLabel.id!], background: tierPill.id! }),
            ),
        ),
      ];
      return { shapeChecks, proveChecks };
    },
  },
];
