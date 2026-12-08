import type { Box, LayerKind, Scene, SceneIR, Trace } from "motionir";
import {
  apart,
  fits,
  height,
  inside,
  is,
  legible,
  onStage,
  readableSize,
  settled,
  speedLimit,
  width,
  type Predicate,
} from "motionir/expr";
import { traceIssues } from "motionir/ir";
import { check } from "motionir/prove";
import { at } from "motionir/query";
import type { BenchmarkTask, PlannedProveCheck, ShapeCheck } from "./types.ts";

const findLayer = (ir: SceneIR, name: string): string | undefined => {
  if (Object.hasOwn(ir.layers, name)) return name;
  const suffix = `/${name}`;
  const matches = Object.keys(ir.layers).filter((id) => id.endsWith(suffix));
  return matches.length === 1 ? matches[0] : undefined;
};

const safeFrame = (scene: Scene, trace: Trace) =>
  traceIssues(scene.ir, trace).length === 0 ? at(scene, trace) : undefined;

const boxWidth = (box: Box | undefined): number | undefined =>
  box === undefined ? undefined : box.max[0] - box.min[0];

const boxHeight = (box: Box | undefined): number | undefined =>
  box === undefined ? undefined : box.max[1] - box.min[1];

const boxCenterX = (box: Box | undefined): number | undefined =>
  box === undefined ? undefined : (box.min[0] + box.max[0]) / 2;

const boxCenterY = (box: Box | undefined): number | undefined =>
  box === undefined ? undefined : (box.min[1] + box.max[1]) / 2;

const sizeCheck = (ir: SceneIR, w: number, h: number): ShapeCheck => {
  const pass = ir.size[0] === w && ir.size[1] === h;
  return {
    label: `Canvas size is ${w}x${h}`,
    pass,
    ...(pass ? {} : { message: `got ${ir.size[0]}x${ir.size[1]}` }),
  };
};

const durationCheck = (ir: SceneIR, min: number): ShapeCheck => {
  const pass = ir.duration >= min;
  return {
    label: `Duration is at least ${min}s`,
    pass,
    ...(pass ? {} : { message: `got ${ir.duration}s` }),
  };
};

const choiceCheck = (
  ir: SceneIR,
  id: string,
  values: ReadonlyArray<string>,
  minTransition = 0,
): ShapeCheck => {
  const param = ir.params[id];
  if (param?.kind !== "choice") {
    return {
      label: `Choice param "${id}" exists`,
      pass: false,
      message: `missing choice param "${id}"`,
    };
  }
  const missing = values.filter((v) => !param.values.includes(v));
  if (missing.length > 0) {
    return {
      label: `Choice param "${id}" has values [${values.join(", ")}]`,
      pass: false,
      message: `missing values: ${missing.join(", ")}`,
    };
  }
  if (param.transition < minTransition) {
    return {
      label: `Choice param "${id}" transitions smoothly`,
      pass: false,
      message: `transition is ${param.transition}s, expected >= ${minTransition}s`,
    };
  }
  return {
    label:
      minTransition > 0
        ? `Choice param "${id}" has values [${values.join(", ")}] with transition`
        : `Choice param "${id}" has values [${values.join(", ")}]`,
    pass: true,
  };
};

const rangeCheck = (
  ir: SceneIR,
  id: string,
  min: number,
  max: number,
): ShapeCheck => {
  const param = ir.params[id];
  const pass = param?.kind === "range" && param.min <= min && param.max >= max;
  return {
    label: `Range param "${id}" spans [${min}, ${max}]`,
    pass,
    ...(pass
      ? {}
      : {
          message:
            param?.kind === "range"
              ? `got [${param.min}, ${param.max}]`
              : `missing range param "${id}"`,
        }),
  };
};

const loopCheck = (ir: SceneIR): ShapeCheck => {
  const pass = Object.values(ir.clocks).some((c) => c.kind === "loop");
  return {
    label: "Scene defines a loop clock",
    pass,
    ...(pass ? {} : { message: "no loop clock found" }),
  };
};

const sinceCheck = (
  ir: SceneIR,
  param: string,
  edge: "enter" | "exit",
  value: string,
): ShapeCheck => {
  const pass = Object.values(ir.clocks).some(
    (c) =>
      c.kind === "since" &&
      c.param === param &&
      c.edge === edge &&
      c.value === value,
  );
  return {
    label: `Since trigger on ${edge} ${param}=${value}`,
    pass,
    ...(pass
      ? {}
      : { message: `missing since clock on ${edge} ${param}=${value}` }),
  };
};

const layerCheck = (
  ir: SceneIR,
  name: string,
  kind?: LayerKind,
): { readonly id: string | undefined; readonly check: ShapeCheck } => {
  const id = findLayer(ir, name);
  if (id === undefined) {
    return {
      id: undefined,
      check: {
        label: `Layer "${name}" exists`,
        pass: false,
        message: `no layer matching "${name}"`,
      },
    };
  }
  const actual = ir.layers[id]!.kind;
  const pass = kind === undefined || actual === kind;
  return {
    id,
    check: {
      label:
        kind === undefined
          ? `Layer "${name}" exists`
          : `Layer "${name}" is a ${kind}`,
      pass,
      ...(pass ? {} : { message: `"${id}" has kind "${actual}"` }),
    },
  };
};

const proveIf = (
  label: string,
  required: ReadonlyArray<readonly [string, string | undefined]>,
  build: () => Predicate,
): PlannedProveCheck => {
  const missing = required
    .filter(([, id]) => id === undefined)
    .map(([name]) => name);
  if (missing.length > 0) {
    return {
      kind: "missing",
      label,
      message: `missing required layer(s): ${missing.join(", ")}`,
    };
  }
  return { kind: "check", check: check(label, build()) };
};

const proveIfParam = (
  ir: SceneIR,
  label: string,
  params: ReadonlyArray<string>,
  required: ReadonlyArray<readonly [string, string | undefined]>,
  build: () => Predicate,
): PlannedProveCheck => {
  const missingParams = params.filter((p) => !Object.hasOwn(ir.params, p));
  if (missingParams.length > 0) {
    return {
      kind: "missing",
      label,
      message: `missing required param(s): ${missingParams.join(", ")}`,
    };
  }
  return proveIf(label, required, build);
};

const distinctValues = (
  values: ReadonlyArray<number | undefined>,
  minSpread: number,
): boolean => {
  const finite = values.filter(
    (v): v is number => v !== undefined && Number.isFinite(v),
  );
  if (finite.length < 2) return false;
  return Math.max(...finite) - Math.min(...finite) >= minSpread;
};

export const tasks: ReadonlyArray<BenchmarkTask> = [
  {
    id: "morph-button",
    title: "Morphing Submit Button",
    category: "interactive-button",
    brief: [
      "Build a morphing submit button scene in `scene.ts` (export one `scene`).",
      "- Canvas: `360×200`, duration: `2` seconds.",
      "- Param: choice `state` with values `idle`, `loading`, `done` and a smooth transition (`> 0`).",
      "- Layers (exact names or nested under a group):",
      "  - `backdrop`: dark full-stage rect.",
      '  - `surface`: centered rounded pill button that morphs width across states (`idle` wide for `"Submit"`, `loading` compact `>= 44×44`, `done` wide for `"Saved"` on a distinct success color).',
      '  - `label`: text showing `"Submit"` in `idle`, hidden in `loading`, and `"Saved"` in `done`.',
      "  - `spinner`: rotating indicator visible in `loading`, driven by a `loop` clock.",
      "- Design constraints: button stays on stage and at least 44×44 in every state, label has at least 16px horizontal padding once settled, label stays WCAG AA legible against `surface`, and all text is at least 12px.",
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
        choiceCheck(ir, "state", ["idle", "loading", "done"], 0.05),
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
          "Label is legible against surface",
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
      "- Params: two independent choices `topToast` (`hidden`, `shown`) and `bottomToast` (`hidden`, `shown`), both with smooth transitions (`> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background rect.",
      '  - `upperSurface` and `upperLabel` (`"Sync complete"`): upper toast card that slides in from off-stage when `topToast` is `shown`.',
      '  - `lowerSurface` and `lowerLabel` (`"Backup uploaded"`): lower toast card that slides in from off-stage when `bottomToast` is `shown`.',
      "- Design constraints: the two toasts must NEVER overlap even while either one is mid-transition; each toast rests on stage when settled `shown`; labels fit inside their surfaces with at least 14px horizontal padding and stay legible.",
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
        choiceCheck(ir, "topToast", ["hidden", "shown"], 0.05),
        choiceCheck(ir, "bottomToast", ["hidden", "shown"], 0.05),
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
          "Upper label fits with 14px padding",
          [
            ["upperLabel", upperLabel.id],
            ["upperSurface", upperSurface.id],
          ],
          () => fits(upperLabel.id!, upperSurface.id!, { padding: [14, 0] }),
        ),
        proveIf(
          "Lower label fits with 14px padding",
          [
            ["lowerLabel", lowerLabel.id],
            ["lowerSurface", lowerSurface.id],
          ],
          () => fits(lowerLabel.id!, lowerSurface.id!, { padding: [14, 0] }),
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
      "  - choice `accent` (`indigo`, `emerald`, `violet`, transition `>= 0.2`)",
      "  - range `textScale` (`min: 1`, `max: 1.3`, `initial: 1`) scaling `title`.",
      "- Layers:",
      "  - `backdrop`: full-stage background switching with `theme`.",
      "  - `card`: centered rounded card switching surface fill with `theme`.",
      '  - `title`: `"Weekly Digest"`, scaled by `textScale`.',
      '  - `subtitle`: `"Your summary is ready"`, below `title`.',
      '  - `cta` and `ctaLabel` (`"Read now"`): accent-colored button whose fill crossfades smoothly with `accent`.',
      "- Design constraints: `card` stays on stage; `title`, `subtitle`, and `cta` stay inside `card` and never overlap across the entire `textScale` range; `ctaLabel` fits `cta` with 14px horizontal padding and stays WCAG AA legible (`>= 4.5`) throughout every accent crossfade; `title` and `subtitle` are legible on `card` once `theme` settles.",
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
        params: { theme: "light", textScale: 1.3 },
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
          15,
        );
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 380, 240),
        choiceCheck(ir, "theme", ["light", "dark"]),
        choiceCheck(ir, "accent", ["indigo", "emerald", "violet"], 0.2),
        rangeCheck(ir, "textScale", 1, 1.3),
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
          "Title, subtitle, and CTA never overlap across textScale",
          [
            ["title", title.id],
            ["subtitle", subtitle.id],
            ["cta", cta.id],
          ],
          () => apart(title.id!, subtitle.id!, cta.id!),
        ),
        proveIf(
          "CTA label fits with 14px horizontal padding",
          [
            ["ctaLabel", ctaLabel.id],
            ["cta", cta.id],
          ],
          () => fits(ctaLabel.id!, cta.id!, { padding: [14, 0] }),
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
      ];
      return { shapeChecks, proveChecks };
    },
  },
  {
    id: "locale-cta",
    title: "Multilingual CTA Button (EN / DE / JA)",
    category: "typography-and-i18n",
    brief: [
      "Build a multilingual CTA button supporting English, German, and Japanese in `scene.ts` (export one `scene`).",
      "- Canvas: `420×160`, duration: `2` seconds.",
      "- Fonts: include both `inter` and `notoSansJP` from `motionir/fonts` so Japanese glyphs render and measure accurately.",
      "- Params:",
      "  - choice `locale` (`en`, `de`, `ja`)",
      "  - choice `density` (`compact`, `regular`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `surface`: centered rounded button whose size adapts between `compact` and `regular`.",
      '  - `label`: text displaying `"Save"` (`en`), `"Einstellungen speichern"` (`de`), and `"設定を保存"` (`ja`).',
      "- Design constraints: button stays on stage, `label` fits inside `surface` with at least 16px horizontal padding for EVERY `(locale, density)` combination once settled, label is legible against `surface`, and font size is at least 12px.",
    ].join("\n"),
    grade(scene) {
      const { ir } = scene;
      const surface = layerCheck(ir, "surface");
      const label = layerCheck(ir, "label", "text");
      const enF = safeFrame(scene, {
        time: 1,
        params: { locale: "en", density: "compact" },
        events: [],
      });
      const deF = safeFrame(scene, {
        time: 1,
        params: { locale: "de", density: "regular" },
        events: [],
      });
      const jaF = safeFrame(scene, {
        time: 1,
        params: { locale: "ja", density: "compact" },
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
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 420, 160),
        choiceCheck(ir, "locale", ["en", "de", "ja"]),
        choiceCheck(ir, "density", ["compact", "regular"], 0.05),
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
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Button stays on stage", [["surface", surface.id]], () =>
          onStage(surface.id!),
        ),
        proveIfParam(
          ir,
          "Label fits with 16px horizontal padding in every locale and density",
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
          "Label is legible on surface",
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
    title: "Toggle Switch with Status Label",
    category: "micro-interaction",
    brief: [
      "Build a toggle switch with a status label in `scene.ts` (export one `scene`).",
      "- Canvas: `320×140`, duration: `2` seconds.",
      "- Param: choice `state` (`off`, `on`, transition `> 0`, smooth cubic easing).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `track`: pill-shaped switch track whose fill changes between `off` and `on`.",
      "  - `thumb`: circular knob that slides left (`off`) to right (`on`) inside `track`.",
      '  - `label`: text reading `"Off"` / `"On"` placed clearly beside or below `track`.',
      "- Design constraints: `track` stays on stage; `thumb` stays strictly INSIDE `track` at every instant (including any spring overshoot and rapid double-toggles); `label` never touches `track` and stays legible on `backdrop`.",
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
        choiceCheck(ir, "state", ["off", "on"], 0.05),
        backdrop.check,
        track.check,
        thumb.check,
        label.check,
        { label: "Thumb slides right from off to on", pass: moves },
        { label: "Track fill changes between off and on", pass: fillChanges },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf("Track stays on stage", [["track", track.id]], () =>
          onStage(track.id!),
        ),
        proveIf(
          "Thumb stays strictly inside track at all times",
          [
            ["thumb", thumb.id],
            ["track", track.id],
          ],
          () => inside(thumb.id!, track.id!),
        ),
        proveIf(
          "Label stays apart from track",
          [
            ["label", label.id],
            ["track", track.id],
          ],
          () => apart(label.id!, track.id!),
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
      "- Design constraints: `track` and `thumb` stay on stage; `fillBar` stays inside `track` for every `volume` in `[0, 100]`; `title` and `readout` stay apart from each other and from `track` and `thumb`; both labels are legible on `backdrop`.",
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
          "Track and thumb stay on stage",
          [
            ["track", track.id],
            ["thumb", thumb.id],
          ],
          () => onStage(track.id!).and(onStage(thumb.id!)),
        ),
        proveIf(
          "Fill bar stays inside track for all volumes",
          [
            ["fillBar", fillBar.id],
            ["track", track.id],
          ],
          () => inside(fillBar.id!, track.id!),
        ),
        proveIf(
          "Title and readout stay apart from each other, track, and thumb",
          [
            ["title", title.id],
            ["readout", readout.id],
            ["track", track.id],
            ["thumb", thumb.id],
          ],
          () =>
            apart(title.id!, readout.id!)
              .and(apart(title.id!, track.id!))
              .and(apart(readout.id!, track.id!))
              .and(apart(title.id!, thumb.id!))
              .and(apart(readout.id!, thumb.id!)),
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
      "- Param: choice `liked` (`no`, `yes`, transition `> 0`).",
      '- Trigger: `s.since(...)` clock on `liked` with `{ edge: "enter", value: "yes", duration }` (`0.4`–`0.8s`).',
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `button`: circular button surface.",
      "  - `heart`: heart icon (path or shape) centered inside `button` that changes fill when `liked`.",
      "  - `ring`: circular burst ring (ellipse) driven by the `since` trigger that expands outward and fades out on entering `yes`.",
      '  - `counter`: text below `button` showing `"41"` (`no`) and `"42"` (`yes`).',
      "- Design constraints: `button` and `ring` stay on stage even at peak burst; `heart` stays inside `button`; `counter` never touches `button` and stays legible on `backdrop`.",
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
      const fEarly = safeFrame(scene, {
        time: 0.52,
        params: { liked: "no" },
        events: [{ kind: "choose", at: 0.5, param: "liked", value: "yes" }],
      });
      const fMid = safeFrame(scene, {
        time: 0.72,
        params: { liked: "no" },
        events: [{ kind: "choose", at: 0.5, param: "liked", value: "yes" }],
      });
      const ringExpands =
        ring.id !== undefined &&
        fEarly !== undefined &&
        fMid !== undefined &&
        distinctValues(
          [boxWidth(fEarly.bounds(ring.id)), boxWidth(fMid.bounds(ring.id))],
          10,
        );
      const countChanges =
        counter.id !== undefined &&
        fNo?.layer(counter.id).content === "41" &&
        fYes?.layer(counter.id).content === "42";
      const shapeChecks: ReadonlyArray<ShapeCheck> = [
        sizeCheck(ir, 240, 240),
        choiceCheck(ir, "liked", ["no", "yes"], 0.05),
        sinceCheck(ir, "liked", "enter", "yes"),
        backdrop.check,
        button.check,
        heart.check,
        ring.check,
        counter.check,
        { label: "Burst ring expands during enter trigger", pass: ringExpands },
        { label: "Counter updates from 41 to 42", pass: countChanges },
      ];
      const proveChecks: ReadonlyArray<PlannedProveCheck> = [
        proveIf(
          "Button and burst ring stay on stage",
          [
            ["button", button.id],
            ["ring", ring.id],
          ],
          () => onStage(button.id!).and(onStage(ring.id!)),
        ),
        proveIf(
          "Heart stays inside button",
          [
            ["heart", heart.id],
            ["button", button.id],
          ],
          () => inside(heart.id!, button.id!),
        ),
        proveIf(
          "Counter stays apart from button",
          [
            ["counter", counter.id],
            ["button", button.id],
          ],
          () => apart(counter.id!, button.id!),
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
      "- Param: choice `status` (`idle`, `valid`, `error`, transition `> 0`).",
      '- Trigger: `s.since(...)` clock on `status` with `{ edge: "enter", value: "error", duration }` (`0.3`–`0.6s`) that shakes `field` and `value` horizontally.',
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      '  - `fieldLabel`: `"Work email"` above the field.',
      "  - `field`: rounded input box whose border/fill reflects `status`.",
      '  - `value`: `"alex@acme.dev"` inside `field`.',
      '  - `hint`: helper text below `field` (`"We never share your email"` in `idle`, `"Looks good"` in `valid`, `"Enter a valid email"` in `error`).',
      "- Design constraints: `field`, `fieldLabel`, and `hint` stay on stage even at peak shake; `value` fits inside `field` with at least 12px horizontal padding; `fieldLabel` and `hint` never touch `field`; all text is WCAG AA legible.",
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
        choiceCheck(ir, "status", ["idle", "valid", "error"], 0.05),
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
          "Value fits inside field with 12px horizontal padding",
          [
            ["value", value.id],
            ["field", field.id],
          ],
          () => fits(value.id!, field.id!, { padding: [12, 0] }),
        ),
        proveIf(
          "Field label and hint stay apart from field",
          [
            ["fieldLabel", fieldLabel.id],
            ["field", field.id],
            ["hint", hint.id],
          ],
          () =>
            apart(fieldLabel.id!, field.id!).and(apart(field.id!, hint.id!)),
        ),
        proveIf(
          "Value is legible on field",
          [
            ["value", value.id],
            ["field", field.id],
          ],
          () => legible({ layers: [value.id!], background: field.id! }),
        ),
        proveIf(
          "Field label and hint are legible on backdrop",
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
      "- Param: choice `tab` (`overview`, `activity`, `settings`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `bar`: rounded pill container.",
      "  - `indicator`: sliding pill highlight behind the active tab.",
      '  - `tabOverview` (`"Overview"`), `tabActivity` (`"Activity"`), `tabSettings` (`"Settings"`): three evenly spaced tab labels.',
      "- Design constraints: `bar` stays on stage; `indicator` stays strictly inside `bar` across every transition; all three labels stay apart and inside `bar`; once settled on any tab, that tab's label fits inside `indicator` with at least 8px horizontal padding and is legible on `indicator`.",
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
        choiceCheck(ir, "tab", ["overview", "activity", "settings"], 0.05),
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
          "Tab labels stay apart and inside bar",
          [
            ["bar", bar.id],
            ["tabOverview", tabOverview.id],
            ["tabActivity", tabActivity.id],
            ["tabSettings", tabSettings.id],
          ],
          () =>
            apart(tabOverview.id!, tabActivity.id!, tabSettings.id!)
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
          "Active tab label is legible on indicator once settled",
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
                  legible({
                    layers: [tabOverview.id!],
                    background: indicator.id!,
                  }),
                )
                .and(
                  is("tab", "activity").implies(
                    legible({
                      layers: [tabActivity.id!],
                      background: indicator.id!,
                    }),
                  ),
                )
                .and(
                  is("tab", "settings").implies(
                    legible({
                      layers: [tabSettings.id!],
                      background: indicator.id!,
                    }),
                  ),
                ),
            ),
        ),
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
      "  - choice `status` (`downloading`, `complete`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      '  - `filename`: `"report-q4.pdf"` on the upper-left inside `card`.',
      '  - `statusLabel`: `"Downloading…"` or `"Complete"` on the upper-right inside `card`.',
      "  - `track`: horizontal progress bar track below the text row.",
      "  - `fillBar`: progress fill growing left-to-right inside `track` from `progress = 0` to `100`.",
      "- Design constraints: `card` stays on stage; `fillBar` stays inside `track` for every `progress` in `[0, 100]`; `filename`, `statusLabel`, and `track` stay inside `card` and never overlap each other; both labels are legible on `card`.",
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
        choiceCheck(ir, "status", ["downloading", "complete"], 0.05),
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
          "Fill bar stays inside track for all progress values",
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
          "Filename, status label, and track stay apart",
          [
            ["filename", filename.id],
            ["statusLabel", statusLabel.id],
            ["track", track.id],
          ],
          () => apart(filename.id!, statusLabel.id!, track.id!),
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
      "- Param: choice `open` (`closed`, `open`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `panel`: rounded container whose height expands by at least `50px` when `open`.",
      '  - `header`: question text `"How does billing work?"` near the top-left of `panel`.',
      "  - `chevron`: indicator on the top-right of `panel` that rotates between `closed` and `open`.",
      '  - `body`: answer text `"Billed monthly. Cancel anytime."` visible when `open` (hidden when `closed`).',
      "- Design constraints: `panel` stays on stage; `header` and `chevron` stay inside `panel` and apart; when settled `open`, `body` is inside `panel`, apart from `header`, and legible on `panel`; `header` is always legible on `panel`.",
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
        choiceCheck(ir, "open", ["closed", "open"], 0.05),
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
          "Header and chevron stay inside panel and apart",
          [
            ["panel", panel.id],
            ["header", header.id],
            ["chevron", chevron.id],
          ],
          () =>
            inside(header.id!, panel.id!)
              .and(inside(chevron.id!, panel.id!))
              .and(apart(header.id!, chevron.id!)),
        ),
        proveIfParam(
          ir,
          "When settled open, body is inside panel and apart from header",
          ["open"],
          [
            ["panel", panel.id],
            ["header", header.id],
            ["body", body.id],
          ],
          () =>
            settled("open")
              .and(is("open", "open"))
              .implies(
                inside(body.id!, panel.id!).and(apart(header.id!, body.id!)),
              ),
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
      "- Param: choice `step` (`welcome`, `sync`, `ready`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      '  - `headline`: `"Welcome"`, `"Instant Sync"`, `"All Set"` across the 3 steps.',
      '  - `copy`: `"Fast motion specs"`, `"Every device stays current"`, `"Ready to ship today"`.',
      "  - `dot0`, `dot1`, `dot2`: three progress dots in a row where the active dot highlights or widens.",
      '  - `nextBtn` and `nextLabel` (`"Next"` for `welcome`/`sync`, `"Get started"` for `ready`).',
      "- Design constraints: `card` stays on stage; dots stay apart; `headline`, `copy`, `dot0`..`dot2`, and `nextBtn` stay inside `card` and apart; `nextLabel` fits `nextBtn` with 14px horizontal padding once settled; all text is legible.",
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
        choiceCheck(ir, "step", ["welcome", "sync", "ready"], 0.05),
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
          "Indicator dots stay apart",
          [
            ["dot0", dot0.id],
            ["dot1", dot1.id],
            ["dot2", dot2.id],
          ],
          () => apart(dot0.id!, dot1.id!, dot2.id!),
        ),
        proveIf(
          "Headline, copy, dots, and button stay apart and inside card",
          [
            ["card", card.id],
            ["headline", headline.id],
            ["copy", copy.id],
            ["dot0", dot0.id],
            ["nextBtn", nextBtn.id],
          ],
          () =>
            apart(headline.id!, copy.id!, dot0.id!, nextBtn.id!)
              .and(inside(headline.id!, card.id!))
              .and(inside(copy.id!, card.id!))
              .and(inside(nextBtn.id!, card.id!)),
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
      ];
      return { shapeChecks, proveChecks };
    },
  },
  {
    id: "pricing-toggle",
    title: "Monthly/Yearly Pricing Card",
    category: "pricing-ui",
    brief: [
      "Build a billing-period pricing card with a savings badge in `scene.ts` (export one `scene`).",
      "- Canvas: `380×240`, duration: `2` seconds.",
      "- Param: choice `billing` (`monthly`, `yearly`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      '  - `planName`: `"Pro Plan"`.',
      '  - `price`: `"$19 / mo"` (`monthly`) and `"$15 / mo"` (`yearly`).',
      '  - `badge` and `badgeLabel` (`"Save 20%"`): savings chip visible/shown when `yearly` and hidden when `monthly`.',
      "- Design constraints: `card` stays on stage; `planName` and `price` stay inside `card` and apart; `badge` never overlaps `planName` or `price` even mid-transition; when settled `yearly`, `badge` is inside `card`, `badgeLabel` fits `badge` with 8px horizontal padding and is legible on `badge`; `planName` and `price` are legible on `card`.",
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
        choiceCheck(ir, "billing", ["monthly", "yearly"], 0.05),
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
          "Plan name and price stay inside card and apart",
          [
            ["card", card.id],
            ["planName", planName.id],
            ["price", price.id],
          ],
          () =>
            inside(planName.id!, card.id!)
              .and(inside(price.id!, card.id!))
              .and(apart(planName.id!, price.id!)),
        ),
        proveIf(
          "Savings badge never overlaps plan name or price",
          [
            ["badge", badge.id],
            ["planName", planName.id],
            ["price", price.id],
          ],
          () => apart(badge.id!, planName.id!).and(apart(badge.id!, price.id!)),
        ),
        proveIfParam(
          ir,
          "When yearly, badge stays inside card and label fits with 8px padding",
          ["billing"],
          [
            ["card", card.id],
            ["badge", badge.id],
            ["badgeLabel", badgeLabel.id],
          ],
          () =>
            settled("billing")
              .and(is("billing", "yearly"))
              .implies(
                inside(badge.id!, card.id!).and(
                  fits(badgeLabel.id!, badge.id!, { padding: [8, 0] }),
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
        proveIfParam(
          ir,
          "Badge label is legible on badge when settled yearly",
          ["billing"],
          [
            ["badgeLabel", badgeLabel.id],
            ["badge", badge.id],
          ],
          () =>
            settled("billing")
              .and(is("billing", "yearly"))
              .implies(
                legible({ layers: [badgeLabel.id!], background: badge.id! }),
              ),
        ),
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
      "- Canvas: `380×160`, duration: `2` seconds.",
      "- Param: choice `playing` (`paused`, `playing`, transition `> 0`).",
      "- Clock: at least one `loop` clock animating 4 equalizer bars continuously when `playing`.",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      "  - `meter`: container box on the left side of `card` holding `bar0`, `bar1`, `bar2`, `bar3`.",
      '  - `trackTitle`: `"Midnight Signal"` to the right of `meter`.',
      '  - `artist`: `"Neon Drift"` below `trackTitle`.',
      "- Design constraints: `card` stays on stage; all 4 bars stay inside `meter` and apart from each other at all times; `meter`, `trackTitle`, and `artist` stay inside `card` and apart; text is legible on `card`.",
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
      const heights = [0, 0.25, 0.5, 0.75, 1.0].map((time) => {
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
        choiceCheck(ir, "playing", ["paused", "playing"], 0.05),
        loopCheck(ir),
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
          "All 4 bars stay apart and inside meter",
          [
            ["meter", meter.id],
            ["bar0", bar0.id],
            ["bar1", bar1.id],
            ["bar2", bar2.id],
            ["bar3", bar3.id],
          ],
          () =>
            apart(bar0.id!, bar1.id!, bar2.id!, bar3.id!)
              .and(inside(bar0.id!, meter.id!))
              .and(inside(bar1.id!, meter.id!))
              .and(inside(bar2.id!, meter.id!))
              .and(inside(bar3.id!, meter.id!)),
        ),
        proveIf(
          "Meter, track title, and artist stay inside card and apart",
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
              .and(apart(meter.id!, trackTitle.id!, artist.id!)),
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
      "- Canvas: `300×120`, duration: `2` seconds.",
      "- Param: choice `status` (`online`, `busy`, `offline`, transition `> 0`).",
      "- Clock: a `loop` clock animating a pulsing ring around the status dot while `online`.",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `pill`: centered rounded pill badge.",
      "  - `dot`: status indicator circle inside the left side of `pill` (changes color per status).",
      "  - `pulse`: expanding/fading halo ring around `dot` (active when `online`, hidden when `offline`).",
      '  - `label`: status text (`"Online"`, `"In a meeting"`, `"Offline"`) to the right of `dot`.',
      "- Design constraints: `pill` and `pulse` stay on stage; `dot` stays inside `pill` and apart from `label`; `label` stays inside `pill` once settled and is legible on `pill`; text is at least 12px.",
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
        choiceCheck(ir, "status", ["online", "busy", "offline"], 0.05),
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
          "Dot stays inside pill and apart from label",
          [
            ["dot", dot.id],
            ["pill", pill.id],
            ["label", label.id],
          ],
          () => inside(dot.id!, pill.id!).and(apart(dot.id!, label.id!)),
        ),
        proveIfParam(
          ir,
          "Label fits inside pill once settled",
          ["status"],
          [
            ["label", label.id],
            ["pill", pill.id],
          ],
          () => settled("status").implies(inside(label.id!, pill.id!)),
        ),
        proveIf(
          "Label is legible on pill",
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
      "- Param: choice `rating` (`1`, `2`, `3`, `4`, `5`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `card`: centered rounded card.",
      "  - `star1`, `star2`, `star3`, `star4`, `star5`: five horizontal star shapes (paths, ellipses, or rects) that highlight up to the selected `rating`.",
      '  - `caption`: feedback text below the stars (`"Poor"`, `"Fair"`, `"Good"`, `"Great"`, `"Amazing"`).',
      "- Design constraints: `card` stays on stage; all 5 stars stay inside `card` and apart from each other; `caption` stays inside `card`, apart from all stars, and legible on `card`.",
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
        choiceCheck(ir, "rating", ["1", "2", "3", "4", "5"], 0.05),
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
          "All 5 stars stay apart and inside card",
          [
            ["card", card.id],
            ["star1", star1.id],
            ["star2", star2.id],
            ["star3", star3.id],
            ["star4", star4.id],
            ["star5", star5.id],
          ],
          () =>
            apart(star1.id!, star2.id!, star3.id!, star4.id!, star5.id!)
              .and(inside(star1.id!, card.id!))
              .and(inside(star5.id!, card.id!)),
        ),
        proveIf(
          "Caption stays inside card and apart from stars",
          [
            ["card", card.id],
            ["caption", caption.id],
            ["star1", star1.id],
            ["star3", star3.id],
            ["star5", star5.id],
          ],
          () =>
            inside(caption.id!, card.id!)
              .and(apart(caption.id!, star1.id!))
              .and(apart(caption.id!, star3.id!))
              .and(apart(caption.id!, star5.id!)),
        ),
        proveIf(
          "Caption is legible on card",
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
      "- Design constraints: `dialog` stays on stage at all times and moves at `<= 1200 px/s`; `title`, `body`, `cancelBtn`, and `confirmBtn` stay inside `dialog` and never overlap; button labels fit with 12px horizontal padding; all text is WCAG AA legible.",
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
          "Title, body, and buttons stay inside dialog and apart",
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
              .and(apart(title.id!, body.id!, cancelBtn.id!, confirmBtn.id!)),
        ),
        proveIf(
          "Button labels fit with 12px horizontal padding",
          [
            ["cancelLabel", cancelLabel.id],
            ["cancelBtn", cancelBtn.id],
            ["confirmLabel", confirmLabel.id],
            ["confirmBtn", confirmBtn.id],
          ],
          () =>
            fits(cancelLabel.id!, cancelBtn.id!, { padding: [12, 0] }).and(
              fits(confirmLabel.id!, confirmBtn.id!, { padding: [12, 0] }),
            ),
        ),
        proveIf(
          "All modal text is legible",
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
      "- Param: choice `expanded` (`closed`, `open`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `fab`: primary circular action button (`>= 48×48`) near the bottom-right.",
      "  - `plus`: icon inside `fab` that rotates (e.g. `0°` -> `45°`) when `expanded`.",
      '  - `action1` with `action1Label` (`"New note"`) and `action2` with `action2Label` (`"Upload file"`): two action pills that fan out upward above `fab` when `open` and hide when `closed`.',
      "- Design constraints: `fab` stays on stage and `>= 48×48`; when settled `open`, `action1` and `action2` stay on stage, `fab`/`action1`/`action2` are all apart, both action labels fit their pills with 12px horizontal padding, and both labels are legible.",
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
        choiceCheck(ir, "expanded", ["closed", "open"], 0.05),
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
        proveIfParam(
          ir,
          "When settled open, actions are on stage and apart from FAB and each other",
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
                onStage(action1.id!)
                  .and(onStage(action2.id!))
                  .and(apart(fab.id!, action1.id!, action2.id!)),
              ),
        ),
        proveIfParam(
          ir,
          "When settled open, action labels fit with 12px padding",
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
                fits(action1Label.id!, action1.id!, { padding: [12, 0] }).and(
                  fits(action2Label.id!, action2.id!, { padding: [12, 0] }),
                ),
              ),
        ),
        proveIfParam(
          ir,
          "When settled open, action labels are legible",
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
                legible({
                  layers: [action1Label.id!],
                  background: action1.id!,
                }).and(
                  legible({
                    layers: [action2Label.id!],
                    background: action2.id!,
                  }),
                ),
              ),
        ),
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
      "- Param: choice `stage` (`cart`, `shipping`, `payment`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `rail`: horizontal connector line spanning behind the step nodes.",
      "  - `progressLine`: active progress bar filling `rail` from step 1 (`cart`) to step 2 (`shipping`) to step 3 (`payment`).",
      "  - `node1`, `node2`, `node3`: three circular step indicators spaced evenly along `rail`.",
      '  - `label1` (`"Cart"`), `label2` (`"Shipping"`), `label3` (`"Payment"`): step captions centered below each node.',
      "- Design constraints: all nodes and labels stay on stage; `progressLine` stays inside `rail`; all 3 nodes stay apart; all 3 labels stay apart from each other and from the nodes; all 3 labels are legible on `backdrop`.",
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
        choiceCheck(ir, "stage", ["cart", "shipping", "payment"], 0.05),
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
          "Nodes and labels stay on stage",
          [
            ["node1", node1.id],
            ["node3", node3.id],
            ["label1", label1.id],
            ["label3", label3.id],
          ],
          () =>
            onStage(node1.id!)
              .and(onStage(node3.id!))
              .and(onStage(label1.id!))
              .and(onStage(label3.id!)),
        ),
        proveIf(
          "Progress line stays inside rail",
          [
            ["progressLine", progressLine.id],
            ["rail", rail.id],
          ],
          () => inside(progressLine.id!, rail.id!),
        ),
        proveIf(
          "Step nodes and captions never overlap",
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
            ),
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
      "- Param: choice `banner` (`hidden`, `shown`, transition `> 0`).",
      "- Layers:",
      "  - `backdrop`: full-stage background.",
      "  - `bar`: top announcement strip sliding in from above when `shown`.",
      '  - `message`: `"Scheduled maintenance Sunday 02:00 UTC"` on the left of `bar`.',
      '  - `actionBtn` and `actionLabel` (`"Details"`): compact pill button on the right of `bar`.',
      "  - `pageCard`: main content card below the banner area that shifts down slightly when `banner` is `shown` so `bar` never covers it.",
      "- Design constraints: `pageCard` stays on stage; `bar` and `pageCard` NEVER overlap even mid-transition; `message` and `actionBtn` stay inside `bar` and apart; `actionLabel` fits `actionBtn` with 10px horizontal padding; all text is legible.",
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
        choiceCheck(ir, "banner", ["hidden", "shown"], 0.05),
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
          "Banner and page card never overlap even mid-transition",
          [
            ["bar", bar.id],
            ["pageCard", pageCard.id],
          ],
          () => apart(bar.id!, pageCard.id!),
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
          "Message and action button stay inside bar and apart",
          [
            ["bar", bar.id],
            ["message", message.id],
            ["actionBtn", actionBtn.id],
          ],
          () =>
            inside(message.id!, bar.id!)
              .and(inside(actionBtn.id!, bar.id!))
              .and(apart(message.id!, actionBtn.id!)),
        ),
        proveIf(
          "Action label fits action button with 10px padding",
          [
            ["actionLabel", actionLabel.id],
            ["actionBtn", actionBtn.id],
          ],
          () => fits(actionLabel.id!, actionBtn.id!, { padding: [10, 0] }),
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
      ];
      return { shapeChecks, proveChecks };
    },
  },
];

export const taskById = (id: string): BenchmarkTask | undefined =>
  tasks.find((task) => task.id === id);
