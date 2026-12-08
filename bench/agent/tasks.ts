import { fixTasks } from "./fix-tasks.ts";
import {
  apart,
  fits,
  gap,
  height,
  inside,
  is,
  legible,
  onStage,
  readableSize,
  settled,
  speedLimit,
  width,
} from "motionir/expr";
import { check } from "motionir/prove";
import {
  boxCenterX,
  boxCenterY,
  boxHeight,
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

type AuthorTaskDraft = Omit<BenchmarkTask, "track">;

const rawAuthorTasks: ReadonlyArray<AuthorTaskDraft> = [
  {
    id: "morph-button",
    title: "Morphing Submit Button",
    category: "interactive-button",
    brief: [
      "Build a morphing submit button scene in `scene.ts` (export one `scene`).",
      "- Canvas: `360×200`, duration: `2` seconds.",
      "- Param: choice `state` with values `idle`, `loading`, `done` and a smooth transition (`>= 0.25s`).",
      "- Layers (exact names or nested under a group):",
      "  - `backdrop`: dark full-stage rect.",
      '  - `surface`: centered rounded pill button that morphs width across states (`idle` wide for `"Submit"`, `loading` compact `>= 44×44`, `done` wide for `"Saved"` on a distinct success color).',
      '  - `label`: text showing `"Submit"` in `idle`, hidden in `loading`, and `"Saved"` in `done`.',
      "  - `spinner`: rotating indicator visible in `loading`, driven by a `loop` clock.",
      "- Design constraints: button stays on stage and at least 44×44 in every state; `spinner` stays strictly inside `surface` and never overlaps `label`; `label` never spills outside `surface` even mid-transition or on rapid interrupted state taps (e.g. clip contents to the pill); `label` has at least 16px horizontal padding once settled and stays WCAG AA legible against `surface` at all times; all text is at least 12px.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const surface = layerCheck(ir, "surface");
      const label = layerCheck(ir, "label", "text");
      const spinner = layerCheck(ir, "spinner");
      const idleF = safeFrame(scene, {
        time: 1,
        params: { state: "idle" },
        events: [],
      });
      const loadF = safeFrame(scene, {
        time: 1,
        params: { state: "loading" },
        events: [],
      });
      const idleW =
        surface.id && idleF ? boxWidth(idleF.bounds(surface.id)) : undefined;
      const loadW =
        surface.id && loadF ? boxWidth(loadF.bounds(surface.id)) : undefined;
      const morphs =
        idleW !== undefined && loadW !== undefined && idleW - loadW >= 30;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 360, 200),
        choiceCheck(ir, "state", ["idle", "loading", "done"], 0.25),
        loopCheck(ir),
        surface.check,
        label.check,
        spinner.check,
        {
          label: "Surface narrows from idle to loading",
          pass: morphs,
          ...(morphs ? {} : { message: `idle=${idleW}, loading=${loadW}` }),
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Button stays on stage", [["surface", surface.id]], () =>
          onStage(surface.id!),
        ),
        proveIf(
          "Button stays at least 44x44 touch target",
          [["surface", surface.id]],
          () => width(surface.id!).ge(44).and(height(surface.id!).ge(44)),
        ),
        proveIf(
          "Spinner stays strictly inside surface at all times",
          [
            ["spinner", spinner.id],
            ["surface", surface.id],
          ],
          () => inside(spinner.id!, surface.id!),
        ),
        proveIf(
          "Label never spills outside surface even mid-transition",
          [
            ["label", label.id],
            ["surface", surface.id],
          ],
          () => inside(label.id!, surface.id!),
        ),
        proveIf(
          "Label and spinner never overlap",
          [
            ["label", label.id],
            ["spinner", spinner.id],
          ],
          () => apart(label.id!, spinner.id!),
        ),
        proveIfParam(
          ir,
          "Label fits with 16px horizontal padding once settled",
          ["state"],
          [
            ["label", label.id],
            ["surface", surface.id],
          ],
          () =>
            settled("state").implies(
              fits(label.id!, surface.id!, { padding: [16, 0] }),
            ),
        ),
        proveIf(
          "Label is legible against surface at all times",
          [
            ["label", label.id],
            ["surface", surface.id],
          ],
          () => legible({ layers: [label.id!], background: surface.id! }),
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
    id: "stacked-toasts",
    title: "Dual Stacked Notification Toasts",
    category: "collision-free-motion",
    brief: [
      "Build a dual notification toast scene in `scene.ts` (export one `scene`).",
      "- Canvas: `360×280`, duration: `4` seconds.",
      "- Params: two independent choices `topToast` (`hidden`, `shown`) and `bottomToast` (`hidden`, `shown`), both with smooth transitions (`>= 0.25s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background rect.",
      '  - `upperSurface` and `upperLabel` (`"Sync complete"`): upper toast card that slides in from off-stage when `topToast` is `shown`.',
      '  - `lowerSurface` and `lowerLabel` (`"Backup uploaded"`): lower toast card that slides in from off-stage when `bottomToast` is `shown`.',
      "- Design constraints: the two toasts keep at least `8px` of separation at every instant (never overlapping or grazing even mid-transition or under rapid interrupted toggles); each toast rests on stage when settled `shown`; labels stay inside their surfaces with at least `14px` horizontal padding, stay WCAG AA legible, and are at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const upperSurface = layerCheck(ir, "upperSurface");
      const upperLabel = layerCheck(ir, "upperLabel", "text");
      const lowerSurface = layerCheck(ir, "lowerSurface");
      const lowerLabel = layerCheck(ir, "lowerLabel", "text");
      const uH = safeFrame(scene, {
        time: 2,
        params: { topToast: "hidden" },
        events: [],
      });
      const uS = safeFrame(scene, {
        time: 2,
        params: { topToast: "shown" },
        events: [],
      });
      const lH = safeFrame(scene, {
        time: 2,
        params: { bottomToast: "hidden" },
        events: [],
      });
      const lS = safeFrame(scene, {
        time: 2,
        params: { bottomToast: "shown" },
        events: [],
      });
      const upperMoves =
        upperSurface.id !== undefined &&
        uH !== undefined &&
        uS !== undefined &&
        (distinctValues(
          [
            boxCenterX(uH.bounds(upperSurface.id)),
            boxCenterX(uS.bounds(upperSurface.id)),
          ],
          40,
        ) ||
          distinctValues(
            [
              boxCenterY(uH.bounds(upperSurface.id)),
              boxCenterY(uS.bounds(upperSurface.id)),
            ],
            40,
          ));
      const lowerMoves =
        lowerSurface.id !== undefined &&
        lH !== undefined &&
        lS !== undefined &&
        (distinctValues(
          [
            boxCenterX(lH.bounds(lowerSurface.id)),
            boxCenterX(lS.bounds(lowerSurface.id)),
          ],
          40,
        ) ||
          distinctValues(
            [
              boxCenterY(lH.bounds(lowerSurface.id)),
              boxCenterY(lS.bounds(lowerSurface.id)),
            ],
            40,
          ));
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 360, 280),
        choiceCheck(ir, "topToast", ["hidden", "shown"], 0.25),
        choiceCheck(ir, "bottomToast", ["hidden", "shown"], 0.25),
        upperSurface.check,
        upperLabel.check,
        lowerSurface.check,
        lowerLabel.check,
        {
          label: "Both toasts animate into place",
          pass: upperMoves && lowerMoves,
          ...(upperMoves && lowerMoves
            ? {}
            : {
                message: `upperMoves=${upperMoves}, lowerMoves=${lowerMoves}`,
              }),
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Toasts never overlap even mid-flight",
          [
            ["upperSurface", upperSurface.id],
            ["lowerSurface", lowerSurface.id],
          ],
          () => apart(upperSurface.id!, lowerSurface.id!),
        ),
        proveIf(
          "Toasts maintain at least 8px clearance at all times",
          [
            ["upperSurface", upperSurface.id],
            ["lowerSurface", lowerSurface.id],
          ],
          () => gap(upperSurface.id!, lowerSurface.id!).ge(8),
        ),
        proveIfParam(
          ir,
          "Upper toast rests on stage when shown",
          ["topToast"],
          [["upperSurface", upperSurface.id]],
          () =>
            settled("topToast")
              .and(is("topToast", "shown"))
              .implies(onStage(upperSurface.id!)),
        ),
        proveIfParam(
          ir,
          "Lower toast rests on stage when shown",
          ["bottomToast"],
          [["lowerSurface", lowerSurface.id]],
          () =>
            settled("bottomToast")
              .and(is("bottomToast", "shown"))
              .implies(onStage(lowerSurface.id!)),
        ),
        proveIf(
          "Upper label stays inside and fits with 14px padding",
          [
            ["upperLabel", upperLabel.id],
            ["upperSurface", upperSurface.id],
          ],
          () =>
            inside(upperLabel.id!, upperSurface.id!).and(
              fits(upperLabel.id!, upperSurface.id!, { padding: [14, 0] }),
            ),
        ),
        proveIf(
          "Lower label stays inside and fits with 14px padding",
          [
            ["lowerLabel", lowerLabel.id],
            ["lowerSurface", lowerSurface.id],
          ],
          () =>
            inside(lowerLabel.id!, lowerSurface.id!).and(
              fits(lowerLabel.id!, lowerSurface.id!, { padding: [14, 0] }),
            ),
        ),
        proveIf(
          "Both toast labels are legible",
          [
            ["upperLabel", upperLabel.id],
            ["upperSurface", upperSurface.id],
            ["lowerLabel", lowerLabel.id],
            ["lowerSurface", lowerSurface.id],
          ],
          () =>
            legible({
              layers: [upperLabel.id!],
              background: upperSurface.id!,
            }).and(
              legible({
                layers: [lowerLabel.id!],
                background: lowerSurface.id!,
              }),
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
    id: "theme-card",
    title: "Theme & Accent Feature Card",
    category: "legibility-and-scale",
    brief: [
      "Build a theme-switching feature card with scalable heading in `scene.ts` (export one `scene`).",
      "- Canvas: `380×240`, duration: `2` seconds.",
      "- Params:",
      "  - choice `theme` (`light`, `dark`)",
      "  - choice `accent` (`indigo`, `emerald`, `violet`, transition `>= 0.25s`)",
      "  - range `textScale` (`min: 1`, `max: 1.4`, `initial: 1`) scaling `title`.",
      "- Layers:",
      "  - `backdrop`: full-stage background switching with `theme`.",
      "  - `card`: centered rounded card switching surface fill with `theme`.",
      '  - `title`: `"Weekly Digest"`, scaled by `textScale`.',
      '  - `subtitle`: `"Your summary is ready"`, below `title`.',
      '  - `cta` and `ctaLabel` (`"Read now"`): accent-colored button whose fill crossfades smoothly with `accent`.',
      "- Design constraints: `card` stays on stage; `title`, `subtitle`, and `cta` stay inside `card` with at least `6px` spacing between consecutive rows across the ENTIRE `textScale` range `[1, 1.4]`; `ctaLabel` stays inside `cta` with `14px` horizontal padding and stays WCAG AA legible (`>= 4.5`) throughout every accent crossfade (including interrupted switches); `title` and `subtitle` are legible on `card` once `theme` settles; all text is at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const title = layerCheck(ir, "title", "text");
      const subtitle = layerCheck(ir, "subtitle", "text");
      const cta = layerCheck(ir, "cta");
      const ctaLabel = layerCheck(ir, "ctaLabel", "text");
      const lightF = safeFrame(scene, {
        time: 1,
        params: { theme: "light", textScale: 1 },
        events: [],
      });
      const darkF = safeFrame(scene, {
        time: 1,
        params: { theme: "dark", textScale: 1 },
        events: [],
      });
      const bigF = safeFrame(scene, {
        time: 1,
        params: { theme: "light", textScale: 1.4 },
        events: [],
      });
      const themeChanges =
        card.id !== undefined &&
        lightF !== undefined &&
        darkF !== undefined &&
        JSON.stringify(lightF.layer(card.id).fill) !==
          JSON.stringify(darkF.layer(card.id).fill);
      const titleScales =
        title.id !== undefined &&
        lightF !== undefined &&
        bigF !== undefined &&
        distinctValues(
          [boxWidth(lightF.bounds(title.id)), boxWidth(bigF.bounds(title.id))],
          20,
        );
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 380, 240),
        choiceCheck(ir, "theme", ["light", "dark"]),
        choiceCheck(ir, "accent", ["indigo", "emerald", "violet"], 0.25),
        rangeCheck(ir, "textScale", 1, 1.4),
        card.check,
        title.check,
        subtitle.check,
        cta.check,
        ctaLabel.check,
        {
          label: "Card changes fill between light and dark themes",
          pass: themeChanges,
        },
        {
          label: "Title grows with textScale",
          pass: titleScales,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "Title, subtitle, and CTA stay inside card",
          [
            ["card", card.id],
            ["title", title.id],
            ["subtitle", subtitle.id],
            ["cta", cta.id],
          ],
          () =>
            inside(title.id!, card.id!)
              .and(inside(subtitle.id!, card.id!))
              .and(inside(cta.id!, card.id!)),
        ),
        proveIf(
          "Title, subtitle, and CTA keep at least 6px separation across textScale",
          [
            ["title", title.id],
            ["subtitle", subtitle.id],
            ["cta", cta.id],
          ],
          () =>
            apart(title.id!, subtitle.id!, cta.id!)
              .and(gap(title.id!, subtitle.id!).ge(6))
              .and(gap(subtitle.id!, cta.id!).ge(6)),
        ),
        proveIf(
          "CTA label stays inside and fits with 14px horizontal padding",
          [
            ["ctaLabel", ctaLabel.id],
            ["cta", cta.id],
          ],
          () =>
            inside(ctaLabel.id!, cta.id!).and(
              fits(ctaLabel.id!, cta.id!, { padding: [14, 0] }),
            ),
        ),
        proveIf(
          "CTA label stays legible across all accent crossfades",
          [
            ["ctaLabel", ctaLabel.id],
            ["cta", cta.id],
          ],
          () => legible({ layers: [ctaLabel.id!], background: cta.id! }),
        ),
        proveIfParam(
          ir,
          "Title and subtitle are legible on card once theme settles",
          ["theme"],
          [
            ["title", title.id],
            ["subtitle", subtitle.id],
            ["card", card.id],
          ],
          () =>
            settled("theme").implies(
              legible({
                layers: [title.id!, subtitle.id!],
                background: card.id!,
              }),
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
    id: "locale-cta",
    title: "Multilingual & Themed CTA Button (EN / DE / JA)",
    category: "typography-and-i18n",
    brief: [
      "Build a multilingual, themed CTA button supporting English, German, and Japanese in `scene.ts` (export one `scene`).",
      "- Canvas: `420×160`, duration: `2` seconds.",
      "- Fonts: include both `inter` and `notoSansJP` from `motionir/fonts` so Japanese glyphs render and measure accurately.",
      "- Params:",
      "  - choice `locale` (`en`, `de`, `ja`)",
      "  - choice `density` (`compact`, `regular`, transition `>= 0.25s`)",
      "  - choice `theme` (`light`, `dark`).",
      "- Layers:",
      "  - `backdrop`: full-stage background adapting to `theme`.",
      "  - `surface`: centered rounded button (`>= 44×44`) whose size adapts between `compact` and `regular` and whose fill adapts to `theme`.",
      '  - `label`: text displaying `"Save"` (`en`), `"Einstellungen speichern"` (`de`), and `"設定を保存"` (`ja`).',
      "- Design constraints: button stays on stage and at least `44×44`; `label` NEVER overflows `surface` even mid-density transition or when switching `locale` while `density` is in flight; `label` fits inside `surface` with at least `16px` horizontal padding in EVERY `(locale, density, theme)` combination once settled; `label` stays WCAG AA legible against `surface` in every `locale × density × theme` state; text is at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const surface = layerCheck(ir, "surface");
      const label = layerCheck(ir, "label", "text");
      const enF = safeFrame(scene, {
        time: 1,
        params: { locale: "en", density: "compact", theme: "light" },
        events: [],
      });
      const deF = safeFrame(scene, {
        time: 1,
        params: { locale: "de", density: "regular", theme: "dark" },
        events: [],
      });
      const jaF = safeFrame(scene, {
        time: 1,
        params: { locale: "ja", density: "compact", theme: "light" },
        events: [],
      });
      const textsOk =
        label.id !== undefined &&
        enF?.layer(label.id).content === "Save" &&
        deF?.layer(label.id).content === "Einstellungen speichern" &&
        jaF?.layer(label.id).content === "設定を保存";
      const sizeChanges =
        surface.id !== undefined &&
        enF !== undefined &&
        deF !== undefined &&
        (distinctValues(
          [boxWidth(enF.bounds(surface.id)), boxWidth(deF.bounds(surface.id))],
          8,
        ) ||
          distinctValues(
            [
              boxHeight(enF.bounds(surface.id)),
              boxHeight(deF.bounds(surface.id)),
            ],
            4,
          ));
      const themeChanges =
        surface.id !== undefined &&
        enF !== undefined &&
        deF !== undefined &&
        JSON.stringify(enF.layer(surface.id).fill) !==
          JSON.stringify(deF.layer(surface.id).fill);
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 420, 160),
        choiceCheck(ir, "locale", ["en", "de", "ja"]),
        choiceCheck(ir, "density", ["compact", "regular"], 0.25),
        choiceCheck(ir, "theme", ["light", "dark"]),
        surface.check,
        label.check,
        {
          label: "Label renders exact EN, DE, and JA strings",
          pass: textsOk,
        },
        {
          label: "Surface size changes between compact and regular",
          pass: sizeChanges,
        },
        {
          label: "Surface changes fill between light and dark themes",
          pass: themeChanges,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Button stays on stage and at least 44x44",
          [["surface", surface.id]],
          () =>
            onStage(surface.id!)
              .and(width(surface.id!).ge(44))
              .and(height(surface.id!).ge(44)),
        ),
        proveIf(
          "Label never overflows surface even mid-transition",
          [
            ["label", label.id],
            ["surface", surface.id],
          ],
          () => inside(label.id!, surface.id!),
        ),
        proveIfParam(
          ir,
          "Label fits with 16px horizontal padding in every locale, density, and theme",
          ["density"],
          [
            ["label", label.id],
            ["surface", surface.id],
          ],
          () =>
            settled("density").implies(
              fits(label.id!, surface.id!, { padding: [16, 0] }),
            ),
        ),
        proveIf(
          "Label is legible on surface across all locale x density x theme combinations",
          [
            ["label", label.id],
            ["surface", surface.id],
          ],
          () => legible({ layers: [label.id!], background: surface.id! }),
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
    id: "toggle-switch",
    title: "Spring Toggle Switch with Status Label",
    category: "micro-interaction",
    brief: [
      "Build a snappy spring toggle switch with a status label in `scene.ts` (export one `scene`).",
      "- Canvas: `320×140`, duration: `2` seconds.",
      "- Param: choice `state` (`off`, `on`, transition `>= 0.25s`, smooth cubic ease).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `track`: pill-shaped switch track whose fill changes between `off` and `on`.",
      "  - `thumb`: circular knob that slides left (`off`) to right (`on`) inside `track`.",
      '  - `label`: text reading `"Off"` / `"On"` placed clearly beside or below `track`.',
      "- Design constraints: `track` and `label` stay on stage; `thumb` stays strictly INSIDE `track` at EVERY instant—including peak spring overshoot AND rapid interrupted double-taps (`off -> on -> off`); `label` keeps at least `8px` clearance from `track` and stays legible on `backdrop`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const backdrop = layerCheck(ir, "backdrop");
      const track = layerCheck(ir, "track");
      const thumb = layerCheck(ir, "thumb");
      const label = layerCheck(ir, "label", "text");
      const offF = safeFrame(scene, {
        time: 1,
        params: { state: "off" },
        events: [],
      });
      const onF = safeFrame(scene, {
        time: 1,
        params: { state: "on" },
        events: [],
      });
      const moves =
        thumb.id !== undefined &&
        offF !== undefined &&
        onF !== undefined &&
        (boxCenterX(onF.bounds(thumb.id)) ?? 0) -
          (boxCenterX(offF.bounds(thumb.id)) ?? 0) >=
          16;
      const fillChanges =
        track.id !== undefined &&
        offF !== undefined &&
        onF !== undefined &&
        JSON.stringify(offF.layer(track.id).fill) !==
          JSON.stringify(onF.layer(track.id).fill);
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 320, 140),
        choiceCheck(ir, "state", ["off", "on"], 0.25),
        backdrop.check,
        track.check,
        thumb.check,
        label.check,
        { label: "Thumb slides right from off to on", pass: moves },
        { label: "Track fill changes between off and on", pass: fillChanges },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Track and label stay on stage",
          [
            ["track", track.id],
            ["label", label.id],
          ],
          () => onStage(track.id!).and(onStage(label.id!)),
        ),
        proveIf(
          "Thumb stays strictly inside track even during spring overshoot and rapid double-taps",
          [
            ["thumb", thumb.id],
            ["track", track.id],
          ],
          () => inside(thumb.id!, track.id!),
        ),
        proveIf(
          "Label stays at least 8px apart from track",
          [
            ["label", label.id],
            ["track", track.id],
          ],
          () =>
            apart(label.id!, track.id!).and(gap(label.id!, track.id!).ge(8)),
        ),
        proveIf(
          "Label is legible on backdrop",
          [
            ["label", label.id],
            ["backdrop", backdrop.id],
          ],
          () => legible({ layers: [label.id!], background: backdrop.id! }),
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
    id: "volume-slider",
    title: "Range-Driven Volume Slider",
    category: "range-control",
    brief: [
      "Build a range-driven volume slider in `scene.ts` (export one `scene`).",
      "- Canvas: `380×160`, duration: `2` seconds.",
      "- Param: range `volume` (`min: 0`, `max: 100`, `initial: 50`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      '  - `title`: `"Volume"` above the slider on the left.',
      '  - `readout`: dynamic percentage text (`"0%"` at 0, `"50%"` at 50, `"100%"` at 100 via stepped keyframes on `volume`) above the slider on the right.',
      "  - `track`: horizontal slider rail (at least `200px` wide).",
      "  - `fillBar`: active fill rect growing from the left edge of `track` proportionally to `volume`.",
      "  - `thumb`: circular handle moving smoothly along `track` from `0` to `100`.",
      "- Design constraints: `track`, `thumb`, `title`, and `readout` stay on stage across EVERY `volume ∈ [0, 100]` (including extreme endpoints `0` and `100`); `fillBar` stays strictly inside `track` for every `volume`; `title` and `readout` keep at least `12px` separation from each other and at least `6px` clearance from `track` and `thumb`; both labels are legible on `backdrop` and at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const backdrop = layerCheck(ir, "backdrop");
      const title = layerCheck(ir, "title", "text");
      const readout = layerCheck(ir, "readout", "text");
      const track = layerCheck(ir, "track");
      const fillBar = layerCheck(ir, "fillBar");
      const thumb = layerCheck(ir, "thumb");
      const f0 = safeFrame(scene, {
        time: 0,
        params: { volume: 0 },
        events: [],
      });
      const f50 = safeFrame(scene, {
        time: 0,
        params: { volume: 50 },
        events: [],
      });
      const f100 = safeFrame(scene, {
        time: 0,
        params: { volume: 100 },
        events: [],
      });
      const thumbSlides =
        thumb.id !== undefined &&
        f0 !== undefined &&
        f50 !== undefined &&
        f100 !== undefined &&
        (boxCenterX(f50.bounds(thumb.id)) ?? 0) >
          (boxCenterX(f0.bounds(thumb.id)) ?? 0) + 40 &&
        (boxCenterX(f100.bounds(thumb.id)) ?? 0) >
          (boxCenterX(f50.bounds(thumb.id)) ?? 0) + 40;
      const barGrows =
        fillBar.id !== undefined &&
        f0 !== undefined &&
        f100 !== undefined &&
        (boxWidth(f100.bounds(fillBar.id)) ?? 0) -
          (boxWidth(f0.bounds(fillBar.id)) ?? 0) >=
          150;
      const readoutChanges =
        readout.id !== undefined &&
        f0?.layer(readout.id).content === "0%" &&
        f50?.layer(readout.id).content === "50%" &&
        f100?.layer(readout.id).content === "100%";
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 380, 160),
        rangeCheck(ir, "volume", 0, 100),
        backdrop.check,
        title.check,
        readout.check,
        track.check,
        fillBar.check,
        thumb.check,
        {
          label: "Thumb travels monotonically from 0 to 100",
          pass: thumbSlides,
        },
        { label: "Fill bar grows across track", pass: barGrows },
        { label: "Readout shows 0%, 50%, and 100%", pass: readoutChanges },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Track, thumb, title, and readout stay on stage across all volumes",
          [
            ["track", track.id],
            ["thumb", thumb.id],
            ["title", title.id],
            ["readout", readout.id],
          ],
          () =>
            onStage(track.id!)
              .and(onStage(thumb.id!))
              .and(onStage(title.id!))
              .and(onStage(readout.id!)),
        ),
        proveIf(
          "Fill bar stays inside track for all volumes including extremes",
          [
            ["fillBar", fillBar.id],
            ["track", track.id],
          ],
          () => inside(fillBar.id!, track.id!),
        ),
        proveIf(
          "Title and readout keep clearance from each other, track, and thumb",
          [
            ["title", title.id],
            ["readout", readout.id],
            ["track", track.id],
            ["thumb", thumb.id],
          ],
          () =>
            gap(title.id!, readout.id!)
              .ge(12)
              .and(gap(title.id!, track.id!).ge(6))
              .and(gap(readout.id!, track.id!).ge(6))
              .and(gap(title.id!, thumb.id!).ge(6))
              .and(gap(readout.id!, thumb.id!).ge(6)),
        ),
        proveIf(
          "Title and readout are legible on backdrop",
          [
            ["title", title.id],
            ["readout", readout.id],
            ["backdrop", backdrop.id],
          ],
          () =>
            legible({
              layers: [title.id!, readout.id!],
              background: backdrop.id!,
            }),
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
    id: "like-burst",
    title: "Like Button with Enter-Trigger Burst",
    category: "since-trigger",
    brief: [
      "Build a like button with a one-shot burst ring triggered when entering `yes` in `scene.ts` (export one `scene`).",
      "- Canvas: `240×240`, duration: `2` seconds.",
      "- Param: choice `liked` (`no`, `yes`, transition `>= 0.2s`).",
      '- Trigger: `s.since(...)` clock on `liked` with `{ edge: "enter", value: "yes", duration }` (`0.4`–`0.8s`).',
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `button`: circular button surface.",
      "  - `heart`: heart icon (path or shape) centered inside `button` that changes fill when `liked`.",
      "  - `ring`: circular burst ring (ellipse) driven by the `since` trigger that expands visibly wider than `button` (by at least `16px`) and fades out on entering `yes`.",
      '  - `counter`: text below `button` showing `"41"` (`no`) and `"42"` (`yes`).',
      "- Design constraints: `button`, `ring`, and `counter` stay on stage at all times (even at peak burst and re-triggered bursts); `heart` stays strictly inside `button`; `counter` keeps at least `8px` clearance from `button` and stays legible on `backdrop`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const backdrop = layerCheck(ir, "backdrop");
      const button = layerCheck(ir, "button");
      const heart = layerCheck(ir, "heart");
      const ring = layerCheck(ir, "ring");
      const counter = layerCheck(ir, "counter", "text");
      const fNo = safeFrame(scene, {
        time: 0.5,
        params: { liked: "no" },
        events: [],
      });
      const fYes = safeFrame(scene, {
        time: 0.5,
        params: { liked: "yes" },
        events: [],
      });
      const burstWidths = [0.52, 0.62, 0.72, 0.82, 0.92].map((time) => {
        const frame = safeFrame(scene, {
          time,
          params: { liked: "no" },
          events: [{ kind: "choose", at: 0.5, param: "liked", value: "yes" }],
        });
        return ring.id && frame ? boxWidth(frame.bounds(ring.id)) : undefined;
      });
      const finiteRing = burstWidths.filter(
        (v): v is number => v !== undefined && Number.isFinite(v),
      );
      const btnW =
        button.id && fYes ? boxWidth(fYes.bounds(button.id)) : undefined;
      const ringExpands =
        distinctValues(burstWidths, 10) &&
        btnW !== undefined &&
        finiteRing.length > 0 &&
        Math.max(...finiteRing) >= btnW + 16;
      const countChanges =
        counter.id !== undefined &&
        fNo?.layer(counter.id).content === "41" &&
        fYes?.layer(counter.id).content === "42";
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 240, 240),
        choiceCheck(ir, "liked", ["no", "yes"], 0.2),
        sinceCheck(ir, "liked", "enter", "yes"),
        backdrop.check,
        button.check,
        heart.check,
        ring.check,
        counter.check,
        {
          label:
            "Burst ring expands at least 16px wider than button during enter trigger",
          pass: ringExpands,
        },
        { label: "Counter updates from 41 to 42", pass: countChanges },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Button, burst ring, and counter stay on stage",
          [
            ["button", button.id],
            ["ring", ring.id],
            ["counter", counter.id],
          ],
          () =>
            onStage(button.id!)
              .and(onStage(ring.id!))
              .and(onStage(counter.id!)),
        ),
        proveIf(
          "Heart stays inside button at all times",
          [
            ["heart", heart.id],
            ["button", button.id],
          ],
          () => inside(heart.id!, button.id!),
        ),
        proveIf(
          "Counter keeps at least 8px clearance from button",
          [
            ["counter", counter.id],
            ["button", button.id],
          ],
          () =>
            apart(counter.id!, button.id!).and(
              gap(counter.id!, button.id!).ge(8),
            ),
        ),
        proveIf(
          "Counter is legible on backdrop",
          [
            ["counter", counter.id],
            ["backdrop", backdrop.id],
          ],
          () => legible({ layers: [counter.id!], background: backdrop.id! }),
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
    id: "input-shake",
    title: "Form Input with Error Shake",
    category: "since-trigger",
    brief: [
      "Build an email input field with a horizontal error shake in `scene.ts` (export one `scene`).",
      "- Canvas: `400×200`, duration: `2` seconds.",
      "- Param: choice `status` (`idle`, `valid`, `error`, transition `>= 0.2s`).",
      '- Trigger: `s.since(...)` clock on `status` with `{ edge: "enter", value: "error", duration }` (`0.3`–`0.6s`) that shakes `field` and `value` together horizontally.',
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      '  - `fieldLabel`: `"Work email"` above the field.',
      "  - `field`: rounded input box whose border/fill reflects `status`.",
      '  - `value`: `"alex@acme.dev"` inside `field` (must move with `field` during the shake).',
      '  - `hint`: helper text below `field` (`"We never share your email"` in `idle`, `"Looks good"` in `valid`, `"Enter a valid email"` in `error`).',
      "- Design constraints: `field`, `fieldLabel`, and `hint` stay on stage even at peak shake; `value` stays strictly INSIDE `field` at every instant (including mid-shake) with at least `12px` horizontal padding; `fieldLabel` and `hint` keep at least `6px` clearance from `field`; all text is WCAG AA legible at all times and at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const backdrop = layerCheck(ir, "backdrop");
      const fieldLabel = layerCheck(ir, "fieldLabel", "text");
      const field = layerCheck(ir, "field");
      const value = layerCheck(ir, "value", "text");
      const hint = layerCheck(ir, "hint", "text");
      const shakeSamples = [0.5, 0.54, 0.58, 0.62, 0.66, 0.72].map((time) => {
        const frame = safeFrame(scene, {
          time,
          params: { status: "idle" },
          events: [
            { kind: "choose", at: 0.5, param: "status", value: "error" },
          ],
        });
        return field.id && frame
          ? boxCenterX(frame.bounds(field.id))
          : undefined;
      });
      const shakes = distinctValues(shakeSamples, 4);
      const hintSet = new Set(
        hint.id === undefined
          ? []
          : (["idle", "valid", "error"] as const).map(
              (status) =>
                safeFrame(scene, {
                  time: 1,
                  params: { status },
                  events: [],
                })?.layer(hint.id!).content,
            ),
      );
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 400, 200),
        choiceCheck(ir, "status", ["idle", "valid", "error"], 0.2),
        sinceCheck(ir, "status", "enter", "error"),
        backdrop.check,
        fieldLabel.check,
        field.check,
        value.check,
        hint.check,
        { label: "Field deflects horizontally on error trigger", pass: shakes },
        {
          label: "Hint displays distinct copy across all three states",
          pass: hint.id !== undefined && hintSet.size === 3,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Field, label, and hint stay on stage even mid-shake",
          [
            ["field", field.id],
            ["fieldLabel", fieldLabel.id],
            ["hint", hint.id],
          ],
          () =>
            onStage(field.id!)
              .and(onStage(fieldLabel.id!))
              .and(onStage(hint.id!)),
        ),
        proveIf(
          "Value stays strictly inside field at every instant including mid-shake",
          [
            ["value", value.id],
            ["field", field.id],
          ],
          () =>
            inside(value.id!, field.id!).and(
              fits(value.id!, field.id!, { padding: [12, 0] }),
            ),
        ),
        proveIf(
          "Field label and hint keep at least 6px clearance from field",
          [
            ["fieldLabel", fieldLabel.id],
            ["field", field.id],
            ["hint", hint.id],
          ],
          () =>
            gap(fieldLabel.id!, field.id!)
              .ge(6)
              .and(gap(field.id!, hint.id!).ge(6)),
        ),
        proveIf(
          "Value is legible on field at all times",
          [
            ["value", value.id],
            ["field", field.id],
          ],
          () => legible({ layers: [value.id!], background: field.id! }),
        ),
        proveIf(
          "Field label and hint are legible on backdrop at all times",
          [
            ["fieldLabel", fieldLabel.id],
            ["hint", hint.id],
            ["backdrop", backdrop.id],
          ],
          () =>
            legible({
              layers: [fieldLabel.id!, hint.id!],
              background: backdrop.id!,
            }),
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
    id: "tab-bar",
    title: "Segmented Tab Bar with Sliding Indicator",
    category: "navigation",
    brief: [
      "Build a 3-tab segmented control with a sliding highlight indicator in `scene.ts` (export one `scene`).",
      "- Canvas: `420×140`, duration: `2` seconds.",
      "- Param: choice `tab` (`overview`, `activity`, `settings`, transition `>= 0.25s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `bar`: rounded pill container.",
      "  - `indicator`: sliding pill highlight behind the active tab.",
      '  - `tabOverview` (`"Overview"`), `tabActivity` (`"Activity"`), `tabSettings` (`"Settings"`): three evenly spaced tab labels.',
      "- Design constraints: `bar` stays on stage; `indicator` stays strictly inside `bar` across every transition (including interrupted rapid switches); all three labels stay inside `bar` with at least `8px` horizontal clearance between adjacent labels; once settled on any tab, the active label fits inside `indicator` with at least `8px` horizontal padding and is legible on `indicator`, while inactive labels are legible on `bar`; all text is at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const bar = layerCheck(ir, "bar");
      const indicator = layerCheck(ir, "indicator");
      const tabOverview = layerCheck(ir, "tabOverview", "text");
      const tabActivity = layerCheck(ir, "tabActivity", "text");
      const tabSettings = layerCheck(ir, "tabSettings", "text");
      const xs = (["overview", "activity", "settings"] as const).map((tab) => {
        const frame = safeFrame(scene, {
          time: 1,
          params: { tab },
          events: [],
        });
        return indicator.id && frame
          ? boxCenterX(frame.bounds(indicator.id))
          : undefined;
      });
      const ordered =
        xs[0] !== undefined &&
        xs[1] !== undefined &&
        xs[2] !== undefined &&
        xs[1] - xs[0] >= 40 &&
        xs[2] - xs[1] >= 40;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 420, 140),
        choiceCheck(ir, "tab", ["overview", "activity", "settings"], 0.25),
        bar.check,
        indicator.check,
        tabOverview.check,
        tabActivity.check,
        tabSettings.check,
        {
          label: "Indicator moves left-to-right across the three tabs",
          pass: ordered,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Bar stays on stage", [["bar", bar.id]], () =>
          onStage(bar.id!),
        ),
        proveIf(
          "Indicator stays inside bar at all times",
          [
            ["indicator", indicator.id],
            ["bar", bar.id],
          ],
          () => inside(indicator.id!, bar.id!),
        ),
        proveIf(
          "Tab labels stay inside bar with at least 8px separation",
          [
            ["bar", bar.id],
            ["tabOverview", tabOverview.id],
            ["tabActivity", tabActivity.id],
            ["tabSettings", tabSettings.id],
          ],
          () =>
            apart(tabOverview.id!, tabActivity.id!, tabSettings.id!)
              .and(gap(tabOverview.id!, tabActivity.id!).ge(8))
              .and(gap(tabActivity.id!, tabSettings.id!).ge(8))
              .and(inside(tabOverview.id!, bar.id!))
              .and(inside(tabActivity.id!, bar.id!))
              .and(inside(tabSettings.id!, bar.id!)),
        ),
        proveIfParam(
          ir,
          "Active tab label fits inside indicator with 8px padding once settled",
          ["tab"],
          [
            ["indicator", indicator.id],
            ["tabOverview", tabOverview.id],
            ["tabActivity", tabActivity.id],
            ["tabSettings", tabSettings.id],
          ],
          () =>
            settled("tab").implies(
              is("tab", "overview")
                .implies(
                  fits(tabOverview.id!, indicator.id!, { padding: [8, 0] }),
                )
                .and(
                  is("tab", "activity").implies(
                    fits(tabActivity.id!, indicator.id!, { padding: [8, 0] }),
                  ),
                )
                .and(
                  is("tab", "settings").implies(
                    fits(tabSettings.id!, indicator.id!, { padding: [8, 0] }),
                  ),
                ),
            ),
        ),
        proveIfParam(
          ir,
          "Active label is legible on indicator and inactive labels are legible on bar once settled",
          ["tab"],
          [
            ["bar", bar.id],
            ["indicator", indicator.id],
            ["tabOverview", tabOverview.id],
            ["tabActivity", tabActivity.id],
            ["tabSettings", tabSettings.id],
          ],
          () =>
            settled("tab").implies(
              is("tab", "overview")
                .implies(
                  legible({
                    layers: [tabOverview.id!],
                    background: indicator.id!,
                  }).and(
                    legible({
                      layers: [tabActivity.id!, tabSettings.id!],
                      background: bar.id!,
                    }),
                  ),
                )
                .and(
                  is("tab", "activity").implies(
                    legible({
                      layers: [tabActivity.id!],
                      background: indicator.id!,
                    }).and(
                      legible({
                        layers: [tabOverview.id!, tabSettings.id!],
                        background: bar.id!,
                      }),
                    ),
                  ),
                )
                .and(
                  is("tab", "settings").implies(
                    legible({
                      layers: [tabSettings.id!],
                      background: indicator.id!,
                    }).and(
                      legible({
                        layers: [tabOverview.id!, tabActivity.id!],
                        background: bar.id!,
                      }),
                    ),
                  ),
                ),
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
    id: "download-progress",
    title: "File Download Progress Card",
    category: "data-feedback",
    brief: [
      "Build a file download progress card in `scene.ts` (export one `scene`).",
      "- Canvas: `400×180`, duration: `2` seconds.",
      "- Params:",
      "  - range `progress` (`min: 0`, `max: 100`, `initial: 0`)",
      "  - choice `status` (`downloading`, `complete`, transition `>= 0.2s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      '  - `filename`: `"report-q4.pdf"` on the upper-left inside `card`.',
      '  - `statusLabel`: `"Downloading…"` or `"Complete"` on the upper-right inside `card`.',
      "  - `track`: horizontal progress bar track below the text row.",
      "  - `fillBar`: progress fill growing left-to-right inside `track` from `progress = 0` to `100`.",
      "- Design constraints: `card` stays on stage; `fillBar` stays strictly inside `track` across EVERY `progress ∈ [0, 100]` (including endpoints `0` and `100`); `filename`, `statusLabel`, and `track` stay inside `card` with at least `12px` between `filename` and `statusLabel` and `8px` above `track`; both labels are legible on `card` and at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const filename = layerCheck(ir, "filename", "text");
      const statusLabel = layerCheck(ir, "statusLabel", "text");
      const track = layerCheck(ir, "track");
      const fillBar = layerCheck(ir, "fillBar");
      const f0 = safeFrame(scene, {
        time: 0,
        params: { progress: 0, status: "downloading" },
        events: [],
      });
      const f100 = safeFrame(scene, {
        time: 0,
        params: { progress: 100, status: "complete" },
        events: [],
      });
      const grows =
        fillBar.id !== undefined &&
        f0 !== undefined &&
        f100 !== undefined &&
        (boxWidth(f100.bounds(fillBar.id)) ?? 0) -
          (boxWidth(f0.bounds(fillBar.id)) ?? 0) >=
          150;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 400, 180),
        rangeCheck(ir, "progress", 0, 100),
        choiceCheck(ir, "status", ["downloading", "complete"], 0.2),
        card.check,
        filename.check,
        statusLabel.check,
        track.check,
        fillBar.check,
        { label: "Progress fill grows from 0 to 100", pass: grows },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "Fill bar stays inside track for all progress values including extremes",
          [
            ["fillBar", fillBar.id],
            ["track", track.id],
          ],
          () => inside(fillBar.id!, track.id!),
        ),
        proveIf(
          "Filename, status, and track stay inside card",
          [
            ["card", card.id],
            ["filename", filename.id],
            ["statusLabel", statusLabel.id],
            ["track", track.id],
          ],
          () =>
            inside(filename.id!, card.id!)
              .and(inside(statusLabel.id!, card.id!))
              .and(inside(track.id!, card.id!)),
        ),
        proveIf(
          "Filename, status label, and track maintain clearance",
          [
            ["filename", filename.id],
            ["statusLabel", statusLabel.id],
            ["track", track.id],
          ],
          () =>
            gap(filename.id!, statusLabel.id!)
              .ge(12)
              .and(gap(filename.id!, track.id!).ge(8))
              .and(gap(statusLabel.id!, track.id!).ge(8)),
        ),
        proveIf(
          "Filename and status label are legible on card",
          [
            ["filename", filename.id],
            ["statusLabel", statusLabel.id],
            ["card", card.id],
          ],
          () =>
            legible({
              layers: [filename.id!, statusLabel.id!],
              background: card.id!,
            }),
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
    id: "accordion-row",
    title: "Expandable FAQ Accordion",
    category: "disclosure",
    brief: [
      "Build an expandable FAQ accordion card in `scene.ts` (export one `scene`).",
      "- Canvas: `420×260`, duration: `2` seconds.",
      "- Param: choice `open` (`closed`, `open`, transition `>= 0.25s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `panel`: rounded container whose height expands by at least `50px` when `open`.",
      '  - `header`: question text `"How does billing work?"` near the top-left of `panel`.',
      "  - `chevron`: indicator on the top-right of `panel` that rotates between `closed` and `open`.",
      '  - `body`: answer text `"Billed monthly. Cancel anytime."` visible when `open` (clipped or hidden so it NEVER spills outside `panel` even mid-collapse/expand).',
      "- Design constraints: `panel` stays on stage; `header` and `chevron` stay inside `panel` with at least `12px` clearance; `body` stays inside `panel` and apart from `header` whenever visible (including mid-transition); `header` is always legible on `panel`; `body` is legible on `panel` once settled `open`; text is at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const panel = layerCheck(ir, "panel");
      const header = layerCheck(ir, "header", "text");
      const chevron = layerCheck(ir, "chevron");
      const body = layerCheck(ir, "body", "text");
      const closedF = safeFrame(scene, {
        time: 1,
        params: { open: "closed" },
        events: [],
      });
      const openF = safeFrame(scene, {
        time: 1,
        params: { open: "open" },
        events: [],
      });
      const expands =
        panel.id !== undefined &&
        closedF !== undefined &&
        openF !== undefined &&
        (boxHeight(openF.bounds(panel.id)) ?? 0) -
          (boxHeight(closedF.bounds(panel.id)) ?? 0) >=
          40;
      const rotates =
        chevron.id !== undefined &&
        closedF !== undefined &&
        openF !== undefined &&
        Math.abs(
          openF.value(chevron.id, "rotate") -
            closedF.value(chevron.id, "rotate"),
        ) >= 45;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 420, 260),
        choiceCheck(ir, "open", ["closed", "open"], 0.25),
        panel.check,
        header.check,
        chevron.check,
        body.check,
        { label: "Panel expands vertically when open", pass: expands },
        { label: "Chevron rotates between closed and open", pass: rotates },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Panel stays on stage", [["panel", panel.id]], () =>
          onStage(panel.id!),
        ),
        proveIf(
          "Header and chevron stay inside panel with at least 12px separation",
          [
            ["panel", panel.id],
            ["header", header.id],
            ["chevron", chevron.id],
          ],
          () =>
            inside(header.id!, panel.id!)
              .and(inside(chevron.id!, panel.id!))
              .and(gap(header.id!, chevron.id!).ge(12)),
        ),
        proveIf(
          "Body never spills outside panel or collides with header even mid-transition",
          [
            ["panel", panel.id],
            ["header", header.id],
            ["body", body.id],
          ],
          () => inside(body.id!, panel.id!).and(apart(header.id!, body.id!)),
        ),
        proveIf(
          "Header is legible on panel",
          [
            ["header", header.id],
            ["panel", panel.id],
          ],
          () => legible({ layers: [header.id!], background: panel.id! }),
        ),
        proveIfParam(
          ir,
          "Body is legible on panel when settled open",
          ["open"],
          [
            ["body", body.id],
            ["panel", panel.id],
          ],
          () =>
            settled("open")
              .and(is("open", "open"))
              .implies(legible({ layers: [body.id!], background: panel.id! })),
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
    id: "onboarding-slide",
    title: "3-Step Onboarding Card",
    category: "carousel",
    brief: [
      "Build a 3-step onboarding card in `scene.ts` (export one `scene`).",
      "- Canvas: `380×260`, duration: `2` seconds.",
      "- Param: choice `step` (`welcome`, `sync`, `ready`, transition `>= 0.25s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      '  - `headline`: `"Welcome"`, `"Instant Sync"`, `"All Set"` across the 3 steps.',
      '  - `copy`: `"Fast motion specs"`, `"Every device stays current"`, `"Ready to ship today"`.',
      "  - `dot0`, `dot1`, `dot2`: three progress dots in a row where the active dot highlights or widens.",
      '  - `nextBtn` and `nextLabel` (`"Next"` for `welcome`/`sync`, `"Get started"` for `ready`).',
      "- Design constraints: `card` stays on stage; all 3 dots stay inside `card` and at least `4px` apart even mid-transition as the active dot widens; `headline`, `copy`, dots, and `nextBtn` stay inside `card` with at least `6px` vertical separation; `nextLabel` stays inside `nextBtn` at all times and fits with `14px` horizontal padding once settled; all text is legible and at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const headline = layerCheck(ir, "headline", "text");
      const copy = layerCheck(ir, "copy", "text");
      const dot0 = layerCheck(ir, "dot0");
      const dot1 = layerCheck(ir, "dot1");
      const dot2 = layerCheck(ir, "dot2");
      const nextBtn = layerCheck(ir, "nextBtn");
      const nextLabel = layerCheck(ir, "nextLabel", "text");
      const headlines = new Set(
        headline.id === undefined
          ? []
          : (["welcome", "sync", "ready"] as const).map(
              (step) =>
                safeFrame(scene, {
                  time: 1,
                  params: { step },
                  events: [],
                })?.layer(headline.id!).content,
            ),
      );
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 380, 260),
        choiceCheck(ir, "step", ["welcome", "sync", "ready"], 0.25),
        card.check,
        headline.check,
        copy.check,
        dot0.check,
        dot1.check,
        dot2.check,
        nextBtn.check,
        nextLabel.check,
        {
          label: "Headline changes across all 3 onboarding steps",
          pass: headline.id !== undefined && headlines.size === 3,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "Indicator dots stay inside card and at least 4px apart even mid-transition",
          [
            ["card", card.id],
            ["dot0", dot0.id],
            ["dot1", dot1.id],
            ["dot2", dot2.id],
          ],
          () =>
            inside(dot0.id!, card.id!)
              .and(inside(dot1.id!, card.id!))
              .and(inside(dot2.id!, card.id!))
              .and(gap(dot0.id!, dot1.id!).ge(4))
              .and(gap(dot1.id!, dot2.id!).ge(4)),
        ),
        proveIf(
          "Headline, copy, dots, and button stay inside card with 6px separation",
          [
            ["card", card.id],
            ["headline", headline.id],
            ["copy", copy.id],
            ["dot0", dot0.id],
            ["nextBtn", nextBtn.id],
          ],
          () =>
            inside(headline.id!, card.id!)
              .and(inside(copy.id!, card.id!))
              .and(inside(nextBtn.id!, card.id!))
              .and(gap(headline.id!, copy.id!).ge(6))
              .and(gap(copy.id!, dot0.id!).ge(6))
              .and(gap(dot0.id!, nextBtn.id!).ge(6)),
        ),
        proveIf(
          "Next button label never spills outside button even mid-transition",
          [
            ["nextLabel", nextLabel.id],
            ["nextBtn", nextBtn.id],
          ],
          () => inside(nextLabel.id!, nextBtn.id!),
        ),
        proveIfParam(
          ir,
          "Next button label fits with 14px padding once settled",
          ["step"],
          [
            ["nextLabel", nextLabel.id],
            ["nextBtn", nextBtn.id],
          ],
          () =>
            settled("step").implies(
              fits(nextLabel.id!, nextBtn.id!, { padding: [14, 0] }),
            ),
        ),
        proveIf(
          "Card text and button label are legible",
          [
            ["headline", headline.id],
            ["copy", copy.id],
            ["card", card.id],
            ["nextLabel", nextLabel.id],
            ["nextBtn", nextBtn.id],
          ],
          () =>
            legible({
              layers: [headline.id!, copy.id!],
              background: card.id!,
            }).and(
              legible({
                layers: [nextLabel.id!],
                background: nextBtn.id!,
              }),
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
    id: "pricing-toggle",
    title: "Monthly/Yearly Pricing Card",
    category: "pricing-ui",
    brief: [
      "Build a billing-period pricing card with an animated savings badge in `scene.ts` (export one `scene`).",
      "- Canvas: `380×240`, duration: `2` seconds.",
      "- Param: choice `billing` (`monthly`, `yearly`, transition `>= 0.25s`, smooth cubic ease).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      '  - `planName`: `"Pro Plan"`.',
      '  - `price`: `"$19 / mo"` (`monthly`) and `"$15 / mo"` (`yearly`).',
      '  - `badge` and `badgeLabel` (`"Save 20%"`): savings chip visible/shown when `yearly` and hidden when `monthly`.',
      "- Design constraints: `card` stays on stage; `planName`, `price`, and `badge` stay strictly inside `card` whenever shown (even at peak spring overshoot or rapid double-toggle) and keep at least `8px` separation from each other; when settled `yearly`, `badgeLabel` fits `badge` with `8px` horizontal padding and is legible on `badge`; `planName` and `price` are legible on `card`; all text is at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const planName = layerCheck(ir, "planName", "text");
      const price = layerCheck(ir, "price", "text");
      const badge = layerCheck(ir, "badge");
      const badgeLabel = layerCheck(ir, "badgeLabel", "text");
      const mF = safeFrame(scene, {
        time: 1,
        params: { billing: "monthly" },
        events: [],
      });
      const yF = safeFrame(scene, {
        time: 1,
        params: { billing: "yearly" },
        events: [],
      });
      const priceChanges =
        price.id !== undefined &&
        mF?.layer(price.id).content === "$19 / mo" &&
        yF?.layer(price.id).content === "$15 / mo";
      const badgeAppears =
        badge.id !== undefined &&
        mF !== undefined &&
        yF !== undefined &&
        (!mF.visible(badge.id) ||
          mF.opacity(badge.id) < 0.05 ||
          (boxWidth(mF.bounds(badge.id)) ?? 0) < 2) &&
        yF.visible(badge.id) &&
        yF.opacity(badge.id) > 0.9;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 380, 240),
        choiceCheck(ir, "billing", ["monthly", "yearly"], 0.25),
        card.check,
        planName.check,
        price.check,
        badge.check,
        badgeLabel.check,
        {
          label: "Price updates from $19 / mo to $15 / mo",
          pass: priceChanges,
        },
        {
          label: "Savings badge hides on monthly and shows on yearly",
          pass: badgeAppears,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "Plan name, price, and badge stay inside card even at peak overshoot",
          [
            ["card", card.id],
            ["planName", planName.id],
            ["price", price.id],
            ["badge", badge.id],
          ],
          () =>
            inside(planName.id!, card.id!)
              .and(inside(price.id!, card.id!))
              .and(inside(badge.id!, card.id!)),
        ),
        proveIf(
          "Plan name, price, and savings badge keep at least 8px clearance even mid-spring",
          [
            ["badge", badge.id],
            ["planName", planName.id],
            ["price", price.id],
          ],
          () =>
            gap(planName.id!, price.id!)
              .ge(8)
              .and(gap(badge.id!, planName.id!).ge(8))
              .and(gap(badge.id!, price.id!).ge(8)),
        ),
        proveIfParam(
          ir,
          "When yearly, badge label fits with 8px padding and is legible",
          ["billing"],
          [
            ["badge", badge.id],
            ["badgeLabel", badgeLabel.id],
          ],
          () =>
            settled("billing")
              .and(is("billing", "yearly"))
              .implies(
                fits(badgeLabel.id!, badge.id!, { padding: [8, 0] }).and(
                  legible({ layers: [badgeLabel.id!], background: badge.id! }),
                ),
              ),
        ),
        proveIf(
          "Plan name and price are legible on card",
          [
            ["planName", planName.id],
            ["price", price.id],
            ["card", card.id],
          ],
          () =>
            legible({
              layers: [planName.id!, price.id!],
              background: card.id!,
            }),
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
    id: "audio-equalizer",
    title: "Now-Playing Audio Equalizer",
    category: "looping-widget",
    brief: [
      "Build a now-playing equalizer card in `scene.ts` (export one `scene`).",
      "- Canvas: `380×160`, duration: `6` seconds.",
      "- Param: choice `playing` (`paused`, `playing`, transition `>= 0.2s`).",
      "- Clocks: at least two `loop` clocks with distinct periods animating 4 equalizer bars continuously when `playing` (so bars drift naturally out of phase over the 6s duration).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      "  - `meter`: container box on the left side of `card` holding `bar0`, `bar1`, `bar2`, `bar3`.",
      '  - `trackTitle`: `"Midnight Signal"` to the right of `meter`.',
      '  - `artist`: `"Neon Drift"` below `trackTitle`.',
      "- Design constraints: `card` stays on stage; all 4 bars stay strictly inside `meter` and at least `2px` apart across the full 6s loop drift and `playing <-> paused` transitions; `meter`, `trackTitle`, and `artist` stay inside `card` (`>= 10px` between `meter` and text, `>= 4px` between title and artist); text is legible on `card` and at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const meter = layerCheck(ir, "meter");
      const bar0 = layerCheck(ir, "bar0");
      const bar1 = layerCheck(ir, "bar1");
      const bar2 = layerCheck(ir, "bar2");
      const bar3 = layerCheck(ir, "bar3");
      const trackTitle = layerCheck(ir, "trackTitle", "text");
      const artist = layerCheck(ir, "artist", "text");
      const heights = [0, 0.25, 0.5, 0.75, 1.0, 2.5, 4.0].map((time) => {
        const frame = safeFrame(scene, {
          time,
          params: { playing: "playing" },
          events: [],
        });
        return bar0.id && frame ? boxHeight(frame.bounds(bar0.id)) : undefined;
      });
      const animates = distinctValues(heights, 4);
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 380, 160),
        durationCheck(ir, 6),
        choiceCheck(ir, "playing", ["paused", "playing"], 0.2),
        loopCheck(ir, 2),
        card.check,
        meter.check,
        bar0.check,
        bar1.check,
        bar2.check,
        bar3.check,
        trackTitle.check,
        artist.check,
        {
          label: "Equalizer bars animate over time while playing",
          pass: animates,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "All 4 bars stay inside meter with at least 2px gap across full 6s loop drift",
          [
            ["meter", meter.id],
            ["bar0", bar0.id],
            ["bar1", bar1.id],
            ["bar2", bar2.id],
            ["bar3", bar3.id],
          ],
          () =>
            inside(bar0.id!, meter.id!)
              .and(inside(bar1.id!, meter.id!))
              .and(inside(bar2.id!, meter.id!))
              .and(inside(bar3.id!, meter.id!))
              .and(gap(bar0.id!, bar1.id!).ge(2))
              .and(gap(bar1.id!, bar2.id!).ge(2))
              .and(gap(bar2.id!, bar3.id!).ge(2)),
        ),
        proveIf(
          "Meter, track title, and artist stay inside card with clean spacing",
          [
            ["card", card.id],
            ["meter", meter.id],
            ["trackTitle", trackTitle.id],
            ["artist", artist.id],
          ],
          () =>
            inside(meter.id!, card.id!)
              .and(inside(trackTitle.id!, card.id!))
              .and(inside(artist.id!, card.id!))
              .and(gap(meter.id!, trackTitle.id!).ge(10))
              .and(gap(meter.id!, artist.id!).ge(10))
              .and(gap(trackTitle.id!, artist.id!).ge(4)),
        ),
        proveIf(
          "Track title and artist are legible on card",
          [
            ["trackTitle", trackTitle.id],
            ["artist", artist.id],
            ["card", card.id],
          ],
          () =>
            legible({
              layers: [trackTitle.id!, artist.id!],
              background: card.id!,
            }),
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
    id: "status-badge",
    title: "Live Presence Pill with Pulse",
    category: "looping-widget",
    brief: [
      "Build a live status badge with a pulsing indicator in `scene.ts` (export one `scene`).",
      "- Canvas: `300×120`, duration: `4` seconds.",
      "- Param: choice `status` (`online`, `busy`, `offline`, transition `>= 0.25s`).",
      "- Clock: a `loop` clock animating a pulsing ring around the status dot while `online`.",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `pill`: centered rounded pill badge.",
      "  - `dot`: status indicator circle inside the left side of `pill` (changes color per status).",
      "  - `pulse`: expanding/fading halo ring around `dot` (active when `online`, hidden when `offline`).",
      '  - `label`: status text (`"Online"`, `"In a meeting"`, `"Offline"`) to the right of `dot`.',
      '- Design constraints: `pill` and `pulse` stay on stage; `dot` stays inside `pill`; `label` stays strictly inside `pill` and at least `6px` clear of `dot` at EVERY instant—even mid-transition when switching between `"Online"` and `"In a meeting"`; `label` is legible on `pill` at all times; text is at least `12px`.',
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const pill = layerCheck(ir, "pill");
      const dot = layerCheck(ir, "dot");
      const pulse = layerCheck(ir, "pulse");
      const label = layerCheck(ir, "label", "text");
      const pulseWidths = [0, 0.3, 0.6, 0.9, 1.2].map((time) => {
        const frame = safeFrame(scene, {
          time,
          params: { status: "online" },
          events: [],
        });
        return pulse.id && frame ? boxWidth(frame.bounds(pulse.id)) : undefined;
      });
      const pulses = distinctValues(pulseWidths, 4);
      const onF = safeFrame(scene, {
        time: 1,
        params: { status: "online" },
        events: [],
      });
      const busyF = safeFrame(scene, {
        time: 1,
        params: { status: "busy" },
        events: [],
      });
      const dotChanges =
        dot.id !== undefined &&
        onF !== undefined &&
        busyF !== undefined &&
        JSON.stringify(onF.layer(dot.id).fill) !==
          JSON.stringify(busyF.layer(dot.id).fill);
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 300, 120),
        durationCheck(ir, 4),
        choiceCheck(ir, "status", ["online", "busy", "offline"], 0.25),
        loopCheck(ir),
        pill.check,
        dot.check,
        pulse.check,
        label.check,
        { label: "Pulse halo expands over time when online", pass: pulses },
        {
          label: "Dot color changes between online and busy",
          pass: dotChanges,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Pill and pulse stay on stage",
          [
            ["pill", pill.id],
            ["pulse", pulse.id],
          ],
          () => onStage(pill.id!).and(onStage(pulse.id!)),
        ),
        proveIf(
          "Dot stays inside pill and keeps at least 6px gap from label at all times",
          [
            ["dot", dot.id],
            ["pill", pill.id],
            ["label", label.id],
          ],
          () => inside(dot.id!, pill.id!).and(gap(dot.id!, label.id!).ge(6)),
        ),
        proveIf(
          "Label stays strictly inside pill even mid-transition",
          [
            ["label", label.id],
            ["pill", pill.id],
          ],
          () => inside(label.id!, pill.id!),
        ),
        proveIf(
          "Label is legible on pill at all times",
          [
            ["label", label.id],
            ["pill", pill.id],
          ],
          () => legible({ layers: [label.id!], background: pill.id! }),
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
    id: "star-rating",
    title: "5-Star Rating Feedback Card",
    category: "interactive-input",
    brief: [
      "Build a 5-star rating selector card in `scene.ts` (export one `scene`).",
      "- Canvas: `380×180`, duration: `2` seconds.",
      "- Param: choice `rating` (`1`, `2`, `3`, `4`, `5`, transition `>= 0.2s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      "  - `star1`, `star2`, `star3`, `star4`, `star5`: five horizontal star shapes (paths, ellipses, or rects) that highlight up to the selected `rating`.",
      '  - `caption`: feedback text below the stars (`"Poor"`, `"Fair"`, `"Good"`, `"Great"`, `"Amazing"`).',
      "- Design constraints: `card` stays on stage; all 5 stars stay inside `card` and at least `6px` apart at all times (even if active stars scale up mid-transition); `caption` stays inside `card`, at least `8px` clear of the stars, and legible on `card`; text is at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const card = layerCheck(ir, "card");
      const star1 = layerCheck(ir, "star1");
      const star2 = layerCheck(ir, "star2");
      const star3 = layerCheck(ir, "star3");
      const star4 = layerCheck(ir, "star4");
      const star5 = layerCheck(ir, "star5");
      const caption = layerCheck(ir, "caption", "text");
      const captions = new Set(
        caption.id === undefined
          ? []
          : (["1", "2", "3", "4", "5"] as const).map(
              (rating) =>
                safeFrame(scene, {
                  time: 1,
                  params: { rating },
                  events: [],
                })?.layer(caption.id!).content,
            ),
      );
      const r1 = safeFrame(scene, {
        time: 1,
        params: { rating: "1" },
        events: [],
      });
      const r5 = safeFrame(scene, {
        time: 1,
        params: { rating: "5" },
        events: [],
      });
      const star5Changes =
        star5.id !== undefined &&
        r1 !== undefined &&
        r5 !== undefined &&
        JSON.stringify(r1.layer(star5.id).fill) !==
          JSON.stringify(r5.layer(star5.id).fill);
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 380, 180),
        choiceCheck(ir, "rating", ["1", "2", "3", "4", "5"], 0.2),
        card.check,
        star1.check,
        star2.check,
        star3.check,
        star4.check,
        star5.check,
        caption.check,
        {
          label: "Caption shows 5 distinct labels across ratings 1..5",
          pass: caption.id !== undefined && captions.size === 5,
        },
        {
          label: "Fifth star changes fill between rating 1 and 5",
          pass: star5Changes,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Card stays on stage", [["card", card.id]], () =>
          onStage(card.id!),
        ),
        proveIf(
          "All 5 stars stay inside card with at least 6px spacing",
          [
            ["card", card.id],
            ["star1", star1.id],
            ["star2", star2.id],
            ["star3", star3.id],
            ["star4", star4.id],
            ["star5", star5.id],
          ],
          () =>
            inside(star1.id!, card.id!)
              .and(inside(star2.id!, card.id!))
              .and(inside(star3.id!, card.id!))
              .and(inside(star4.id!, card.id!))
              .and(inside(star5.id!, card.id!))
              .and(gap(star1.id!, star2.id!).ge(6))
              .and(gap(star2.id!, star3.id!).ge(6))
              .and(gap(star3.id!, star4.id!).ge(6))
              .and(gap(star4.id!, star5.id!).ge(6)),
        ),
        proveIf(
          "Caption stays inside card and at least 8px clear of stars",
          [
            ["card", card.id],
            ["caption", caption.id],
            ["star1", star1.id],
            ["star3", star3.id],
            ["star5", star5.id],
          ],
          () =>
            inside(caption.id!, card.id!)
              .and(gap(caption.id!, star1.id!).ge(8))
              .and(gap(caption.id!, star3.id!).ge(8))
              .and(gap(caption.id!, star5.id!).ge(8)),
        ),
        proveIf(
          "Caption is legible on card",
          [
            ["caption", caption.id],
            ["card", card.id],
          ],
          () => legible({ layers: [caption.id!], background: card.id! }),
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
    id: "modal-entrance",
    title: "Modal Dialog Entrance",
    category: "time-entrance",
    brief: [
      "Build a time-driven modal confirmation dialog entrance in `scene.ts` (export one `scene`).",
      "- Canvas: `440×300`, duration: `2` seconds.",
      "- Animation: over the first `0.6s`, a dimming `scrim` fades in and the modal `dialog` rises smoothly into center (at a controlled speed <= `1200 px/s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `scrim`: translucent overlay fading in over `backdrop`.",
      "  - `dialog`: rounded modal surface.",
      '  - `title`: `"Delete project?"`.',
      '  - `body`: `"This action cannot be undone."`.',
      '  - `cancelBtn` with `cancelLabel` (`"Cancel"`) and `confirmBtn` with `confirmLabel` (`"Delete"`), side by side at the bottom of `dialog`.',
      "- Design constraints: `dialog` stays on stage at all times and moves at `<= 1200 px/s`; `title`, `body`, `cancelBtn`, and `confirmBtn` stay inside `dialog` with clean spacing (`>= 8px` title-to-body, `>= 12px` body-to-buttons, `>= 10px` between buttons); button labels stay inside their buttons with `12px` horizontal padding; all text stays WCAG AA legible throughout the entire entrance (do not fade text opacity independently of its surface); text is at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const dialog = layerCheck(ir, "dialog");
      const title = layerCheck(ir, "title", "text");
      const body = layerCheck(ir, "body", "text");
      const cancelBtn = layerCheck(ir, "cancelBtn");
      const cancelLabel = layerCheck(ir, "cancelLabel", "text");
      const confirmBtn = layerCheck(ir, "confirmBtn");
      const confirmLabel = layerCheck(ir, "confirmLabel", "text");
      const f0 = safeFrame(scene, { time: 0, params: {}, events: [] });
      const f1 = safeFrame(scene, { time: 1, params: {}, events: [] });
      const rises =
        dialog.id !== undefined &&
        f0 !== undefined &&
        f1 !== undefined &&
        (boxCenterY(f0.bounds(dialog.id)) ?? 0) -
          (boxCenterY(f1.bounds(dialog.id)) ?? 0) >=
          10;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 440, 300),
        durationCheck(ir, 1.5),
        dialog.check,
        title.check,
        body.check,
        cancelBtn.check,
        cancelLabel.check,
        confirmBtn.check,
        confirmLabel.check,
        { label: "Dialog rises vertically during entrance", pass: rises },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Dialog stays on stage", [["dialog", dialog.id]], () =>
          onStage(dialog.id!),
        ),
        proveIf(
          "Dialog motion stays within 1200 px/s speed limit",
          [["dialog", dialog.id]],
          () => speedLimit(dialog.id!, { max: 1200 }),
        ),
        proveIf(
          "Title, body, and buttons stay inside dialog with clean spacing",
          [
            ["dialog", dialog.id],
            ["title", title.id],
            ["body", body.id],
            ["cancelBtn", cancelBtn.id],
            ["confirmBtn", confirmBtn.id],
          ],
          () =>
            inside(title.id!, dialog.id!)
              .and(inside(body.id!, dialog.id!))
              .and(inside(cancelBtn.id!, dialog.id!))
              .and(inside(confirmBtn.id!, dialog.id!))
              .and(gap(title.id!, body.id!).ge(8))
              .and(gap(body.id!, cancelBtn.id!).ge(12))
              .and(gap(body.id!, confirmBtn.id!).ge(12))
              .and(gap(cancelBtn.id!, confirmBtn.id!).ge(10)),
        ),
        proveIf(
          "Button labels stay inside and fit with 12px horizontal padding",
          [
            ["cancelLabel", cancelLabel.id],
            ["cancelBtn", cancelBtn.id],
            ["confirmLabel", confirmLabel.id],
            ["confirmBtn", confirmBtn.id],
          ],
          () =>
            inside(cancelLabel.id!, cancelBtn.id!)
              .and(inside(confirmLabel.id!, confirmBtn.id!))
              .and(fits(cancelLabel.id!, cancelBtn.id!, { padding: [12, 0] }))
              .and(
                fits(confirmLabel.id!, confirmBtn.id!, { padding: [12, 0] }),
              ),
        ),
        proveIf(
          "All modal text is legible throughout the entrance",
          [
            ["title", title.id],
            ["body", body.id],
            ["dialog", dialog.id],
            ["cancelLabel", cancelLabel.id],
            ["cancelBtn", cancelBtn.id],
            ["confirmLabel", confirmLabel.id],
            ["confirmBtn", confirmBtn.id],
          ],
          () =>
            legible({
              layers: [title.id!, body.id!],
              background: dialog.id!,
            })
              .and(
                legible({
                  layers: [cancelLabel.id!],
                  background: cancelBtn.id!,
                }),
              )
              .and(
                legible({
                  layers: [confirmLabel.id!],
                  background: confirmBtn.id!,
                }),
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
    id: "fab-menu",
    title: "Floating Action Button Speed Dial",
    category: "overlay-menu",
    brief: [
      "Build a floating action button (FAB) speed dial menu in `scene.ts` (export one `scene`).",
      "- Canvas: `280×320`, duration: `2` seconds.",
      "- Param: choice `expanded` (`closed`, `open`, transition `>= 0.25s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `fab`: primary circular action button (`>= 48×48`) near the bottom-right.",
      "  - `plus`: icon inside `fab` that rotates (e.g. `0°` -> `45°`) when `expanded`.",
      '  - `action1` with `action1Label` (`"New note"`) and `action2` with `action2Label` (`"Upload file"`): two action pills that fan out upward above `fab` when `open` and hide when `closed`.',
      "- Design constraints: `fab` stays on stage and `>= 48×48`; `plus` stays strictly inside `fab` at all angles of rotation; whenever visible, `action1` and `action2` stay on stage with their labels inside them; when settled `open`, `fab`/`action1`/`action2` keep at least `8px` vertical clearance, labels fit with `12px` horizontal padding and are legible; text is at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const fab = layerCheck(ir, "fab");
      const plus = layerCheck(ir, "plus");
      const action1 = layerCheck(ir, "action1");
      const action1Label = layerCheck(ir, "action1Label", "text");
      const action2 = layerCheck(ir, "action2");
      const action2Label = layerCheck(ir, "action2Label", "text");
      const cF = safeFrame(scene, {
        time: 1,
        params: { expanded: "closed" },
        events: [],
      });
      const oF = safeFrame(scene, {
        time: 1,
        params: { expanded: "open" },
        events: [],
      });
      const rotates =
        plus.id !== undefined &&
        cF !== undefined &&
        oF !== undefined &&
        Math.abs(oF.value(plus.id, "rotate") - cF.value(plus.id, "rotate")) >=
          30;
      const fansOut =
        action1.id !== undefined &&
        action2.id !== undefined &&
        fab.id !== undefined &&
        oF !== undefined &&
        (boxCenterY(oF.bounds(action1.id)) ?? 999) <
          (boxCenterY(oF.bounds(fab.id)) ?? 0) &&
        (boxCenterY(oF.bounds(action2.id)) ?? 999) <
          (boxCenterY(oF.bounds(fab.id)) ?? 0);
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 280, 320),
        choiceCheck(ir, "expanded", ["closed", "open"], 0.25),
        fab.check,
        plus.check,
        action1.check,
        action1Label.check,
        action2.check,
        action2Label.check,
        { label: "Plus icon rotates when expanded", pass: rotates },
        { label: "Action pills fan out above FAB when open", pass: fansOut },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "FAB stays on stage and at least 48x48",
          [["fab", fab.id]],
          () =>
            onStage(fab.id!).and(
              width(fab.id!).ge(48).and(height(fab.id!).ge(48)),
            ),
        ),
        proveIf(
          "Plus icon stays inside FAB throughout rotation",
          [
            ["plus", plus.id],
            ["fab", fab.id],
          ],
          () => inside(plus.id!, fab.id!),
        ),
        proveIf(
          "Visible actions stay on stage with labels inside pills even mid-transition",
          [
            ["action1", action1.id],
            ["action1Label", action1Label.id],
            ["action2", action2.id],
            ["action2Label", action2Label.id],
          ],
          () =>
            onStage(action1.id!)
              .and(onStage(action2.id!))
              .and(inside(action1Label.id!, action1.id!))
              .and(inside(action2Label.id!, action2.id!)),
        ),
        proveIfParam(
          ir,
          "When settled open, actions keep at least 8px clearance from FAB and each other",
          ["expanded"],
          [
            ["fab", fab.id],
            ["action1", action1.id],
            ["action2", action2.id],
          ],
          () =>
            settled("expanded")
              .and(is("expanded", "open"))
              .implies(
                apart(fab.id!, action1.id!, action2.id!)
                  .and(gap(fab.id!, action1.id!).ge(8))
                  .and(gap(action1.id!, action2.id!).ge(8)),
              ),
        ),
        proveIfParam(
          ir,
          "When settled open, action labels fit with 12px padding and are legible",
          ["expanded"],
          [
            ["action1", action1.id],
            ["action1Label", action1Label.id],
            ["action2", action2.id],
            ["action2Label", action2Label.id],
          ],
          () =>
            settled("expanded")
              .and(is("expanded", "open"))
              .implies(
                fits(action1Label.id!, action1.id!, { padding: [12, 0] })
                  .and(
                    fits(action2Label.id!, action2.id!, { padding: [12, 0] }),
                  )
                  .and(
                    legible({
                      layers: [action1Label.id!],
                      background: action1.id!,
                    }),
                  )
                  .and(
                    legible({
                      layers: [action2Label.id!],
                      background: action2.id!,
                    }),
                  ),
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
    id: "stepper-timeline",
    title: "3-Step Horizontal Checkout Stepper",
    category: "navigation",
    brief: [
      "Build a 3-step horizontal checkout stepper in `scene.ts` (export one `scene`).",
      "- Canvas: `440×160`, duration: `2` seconds.",
      "- Param: choice `stage` (`cart`, `shipping`, `payment`, transition `>= 0.25s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `rail`: horizontal connector line spanning behind the step nodes.",
      "  - `progressLine`: active progress bar filling `rail` from step 1 (`cart`) to step 2 (`shipping`) to step 3 (`payment`).",
      "  - `node1`, `node2`, `node3`: three circular step indicators spaced evenly along `rail` (`>= 40px` apart).",
      '  - `label1` (`"Cart"`), `label2` (`"Shipping"`), `label3` (`"Payment"`): step captions centered at least `6px` below each node.',
      "- Design constraints: all nodes and labels stay on stage; `progressLine` stays strictly inside `rail` across every transition (including rapid switching `cart -> payment -> cart`); nodes keep at least `40px` clearance, labels keep at least `6px` clearance below nodes and never overlap each other; all labels are legible on `backdrop` and at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const backdrop = layerCheck(ir, "backdrop");
      const rail = layerCheck(ir, "rail");
      const progressLine = layerCheck(ir, "progressLine");
      const node1 = layerCheck(ir, "node1");
      const node2 = layerCheck(ir, "node2");
      const node3 = layerCheck(ir, "node3");
      const label1 = layerCheck(ir, "label1", "text");
      const label2 = layerCheck(ir, "label2", "text");
      const label3 = layerCheck(ir, "label3", "text");
      const widths = (["cart", "shipping", "payment"] as const).map((stage) => {
        const frame = safeFrame(scene, {
          time: 1,
          params: { stage },
          events: [],
        });
        return progressLine.id && frame
          ? boxWidth(frame.bounds(progressLine.id))
          : undefined;
      });
      const advances =
        widths[0] !== undefined &&
        widths[1] !== undefined &&
        widths[2] !== undefined &&
        widths[1] > widths[0] + 30 &&
        widths[2] > widths[1] + 30;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 440, 160),
        choiceCheck(ir, "stage", ["cart", "shipping", "payment"], 0.25),
        backdrop.check,
        rail.check,
        progressLine.check,
        node1.check,
        node2.check,
        node3.check,
        label1.check,
        label2.check,
        label3.check,
        {
          label: "Progress line grows across cart -> shipping -> payment",
          pass: advances,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "All nodes and labels stay on stage",
          [
            ["node1", node1.id],
            ["node2", node2.id],
            ["node3", node3.id],
            ["label1", label1.id],
            ["label2", label2.id],
            ["label3", label3.id],
          ],
          () =>
            onStage(node1.id!)
              .and(onStage(node2.id!))
              .and(onStage(node3.id!))
              .and(onStage(label1.id!))
              .and(onStage(label2.id!))
              .and(onStage(label3.id!)),
        ),
        proveIf(
          "Progress line stays strictly inside rail at all times",
          [
            ["progressLine", progressLine.id],
            ["rail", rail.id],
          ],
          () => inside(progressLine.id!, rail.id!),
        ),
        proveIf(
          "Nodes keep 40px spacing and labels keep 6px clearance below nodes",
          [
            ["node1", node1.id],
            ["node2", node2.id],
            ["node3", node3.id],
            ["label1", label1.id],
            ["label2", label2.id],
            ["label3", label3.id],
          ],
          () =>
            apart(
              node1.id!,
              node2.id!,
              node3.id!,
              label1.id!,
              label2.id!,
              label3.id!,
            )
              .and(gap(node1.id!, node2.id!).ge(40))
              .and(gap(node2.id!, node3.id!).ge(40))
              .and(gap(node1.id!, label1.id!).ge(6))
              .and(gap(node2.id!, label2.id!).ge(6))
              .and(gap(node3.id!, label3.id!).ge(6)),
        ),
        proveIf(
          "Step labels are legible on backdrop",
          [
            ["label1", label1.id],
            ["label2", label2.id],
            ["label3", label3.id],
            ["backdrop", backdrop.id],
          ],
          () =>
            legible({
              layers: [label1.id!, label2.id!, label3.id!],
              background: backdrop.id!,
            }),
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
    id: "banner-alert",
    title: "Dismissible Announcement Banner",
    category: "layout-motion",
    brief: [
      "Build a top announcement banner that slides in cleanly over page content in `scene.ts` (export one `scene`).",
      "- Canvas: `460×220`, duration: `2` seconds.",
      "- Param: choice `banner` (`hidden`, `shown`, transition `>= 0.25s`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `bar`: top announcement strip sliding in from above when `shown`.",
      '  - `message`: `"Scheduled maintenance Sunday 02:00 UTC"` on the left of `bar`.',
      '  - `actionBtn` and `actionLabel` (`"Details"`): compact pill button on the right of `bar`.',
      "  - `pageCard`: main content card below the banner area that shifts down when `banner` is `shown` so `bar` never crowds it.",
      "- Design constraints: `pageCard` stays on stage at all times; `bar` and `pageCard` keep at least `6px` separation at EVERY instant (including mid-transition and interrupted toggles); `message` and `actionBtn` stay inside `bar` with at least `10px` clearance; `actionLabel` stays inside `actionBtn` with `10px` horizontal padding; all text is legible and at least `12px`.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const bar = layerCheck(ir, "bar");
      const message = layerCheck(ir, "message", "text");
      const actionBtn = layerCheck(ir, "actionBtn");
      const actionLabel = layerCheck(ir, "actionLabel", "text");
      const pageCard = layerCheck(ir, "pageCard");
      const hF = safeFrame(scene, {
        time: 1,
        params: { banner: "hidden" },
        events: [],
      });
      const sF = safeFrame(scene, {
        time: 1,
        params: { banner: "shown" },
        events: [],
      });
      const barSlides =
        bar.id !== undefined &&
        hF !== undefined &&
        sF !== undefined &&
        (boxCenterY(sF.bounds(bar.id)) ?? 0) -
          (boxCenterY(hF.bounds(bar.id)) ?? 0) >=
          25;
      const cardShifts =
        pageCard.id !== undefined &&
        hF !== undefined &&
        sF !== undefined &&
        (boxCenterY(sF.bounds(pageCard.id)) ?? 0) -
          (boxCenterY(hF.bounds(pageCard.id)) ?? 0) >=
          10;
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 460, 220),
        choiceCheck(ir, "banner", ["hidden", "shown"], 0.25),
        bar.check,
        message.check,
        actionBtn.check,
        actionLabel.check,
        pageCard.check,
        { label: "Banner slides down into view when shown", pass: barSlides },
        {
          label: "Page card shifts downward when banner appears",
          pass: cardShifts,
        },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Page card stays on stage", [["pageCard", pageCard.id]], () =>
          onStage(pageCard.id!),
        ),
        proveIf(
          "Banner and page card keep at least 6px separation even mid-transition",
          [
            ["bar", bar.id],
            ["pageCard", pageCard.id],
          ],
          () =>
            apart(bar.id!, pageCard.id!).and(gap(bar.id!, pageCard.id!).ge(6)),
        ),
        proveIfParam(
          ir,
          "Banner rests on stage when settled shown",
          ["banner"],
          [["bar", bar.id]],
          () =>
            settled("banner")
              .and(is("banner", "shown"))
              .implies(onStage(bar.id!)),
        ),
        proveIf(
          "Message and action button stay inside bar with 10px separation",
          [
            ["bar", bar.id],
            ["message", message.id],
            ["actionBtn", actionBtn.id],
          ],
          () =>
            inside(message.id!, bar.id!)
              .and(inside(actionBtn.id!, bar.id!))
              .and(gap(message.id!, actionBtn.id!).ge(10)),
        ),
        proveIf(
          "Action label stays inside and fits with 10px padding",
          [
            ["actionLabel", actionLabel.id],
            ["actionBtn", actionBtn.id],
          ],
          () =>
            inside(actionLabel.id!, actionBtn.id!).and(
              fits(actionLabel.id!, actionBtn.id!, { padding: [10, 0] }),
            ),
        ),
        proveIf(
          "Banner message and action label are legible",
          [
            ["message", message.id],
            ["bar", bar.id],
            ["actionLabel", actionLabel.id],
            ["actionBtn", actionBtn.id],
          ],
          () =>
            legible({ layers: [message.id!], background: bar.id! }).and(
              legible({
                layers: [actionLabel.id!],
                background: actionBtn.id!,
              }),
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
];

export const authorTasks: ReadonlyArray<BenchmarkTask> = rawAuthorTasks.map(
  (task) => ({ ...task, track: "author" }),
);

export { fixTasks };

export const tasks: ReadonlyArray<BenchmarkTask> = [
  ...authorTasks,
  ...fixTasks,
];

export const taskById = (id: string): BenchmarkTask | undefined =>
  tasks.find((task) => task.id === id);
