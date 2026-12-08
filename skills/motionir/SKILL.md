---
name: motionir
description: Author, prove, and visually inspect 2D motion scenes in motionir using the write -> prove --json -> frame/sheet -> fix feedback loop.
---

# Authoring motionir Scenes

Build scenes with a tight verification loop: every invariant is proven over all time, param combinations, and interrupted transitions—not merely sampled at a few frames.

## The Loop

1. **Author** `scene.ts`: export one `scene(...)` and an exported array of `check(...)` invariants covering layout, legibility, bounds, collisions, and motion constraints.
2. **Prove**: run `bun run motionir prove scene.ts --json` (or `motionir prove scene.ts --json` if installed on `PATH`).
3. **Inspect failures & visuals**:
   - On any `"fail"`, render its counterexample: `motionir frame scene.ts --check <index> --json`, then open/inspect the output PNG (failing layers are outlined).
   - On any `"unknown"`, read `outcome.reason.limit` and `outcome.reason.causes` to pinpoint the loose binding or overlapping transitions.
   - Run `motionir sheet scene.ts --json` and inspect the contact sheet PNG to check composition, alignment, typography, and motion across timestamps, param values, and triggers.
4. **Fix & repeat** until `prove --json` prints `"ok": true` and `"proved": true`, and the contact sheet looks right.
5. **Optional emit check**: `motionir emit scene.ts --strict --json` to verify clean SVG/Lottie lowering with zero dropped features.

## API Essentials

Imports:

```ts
import {
  cubic,
  easing,
  keyframes,
  linear,
  path,
  radial,
  scene,
  time,
} from "motionir";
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
  within,
} from "motionir/expr";
import { inter, notoSansJP } from "motionir/fonts";
import { check } from "motionir/prove";
```

- **Scene**: `scene({ size: [w, h], duration, fonts? }, (s) => ({ ...refs }))`.
- **Layers**: `s.group(id, [props], body)`, `s.clip(id, { shape?, size?, radius?, ...transform }, body)`, `s.rect(id, props)`, `s.ellipse(id, props)`, `s.path(id, { segments } | { points, closed? })`, `s.text(id, { content, fill, fontSize?, weight?, anchor?, ...transform })`, `s.image(id, { src, size? })`, `s.hole(id, { size? })`.
- **Params**:
  - `s.choice(id, values, { initial?, transition?, ease? })` -> `.match(cases, { default? })`, `.is(...values)`.
  - `s.range(id, { min, max, initial? })` -> drive via `keyframes(rangeRef, [min, v0], [max, v1])`.
- **Clocks**: `time`, `s.span(id, { start? | after?, gap?, duration, parent? })`, `s.stagger(id, { count, step, duration, ... })`, `s.loop(id, { period, parent? })`, `s.since(id, choice, { edge: "enter" | "exit", value, duration })`.
- **Keyframes**: `keyframes(driver, [at, value, ease?], ...)` (`ease` applies to the segment leaving that keyframe).

Key semantics:

- **Center origin**: `[0, 0]` is top-left of the stage; `offset` places a layer's center. Text aligns horizontally by `anchor` (`"start"`, `"middle"`, `"end"`) and vertically at the line middle.
- **Group return**: `group`/`clip` bodies must return `void` or a plain object without keys `ref`, `id`, or `kind`—never return a `LayerRef` directly.
- **Slash IDs**: nested layers join with `/` (`card/title`). Layers, clocks, and params share one ID namespace.
- **Discrete switch**: `content` and `visible` switch at `u <= 0 ? a : b` (first instant of a choice transition). Either cross-fade separate layers with `opacity` or scope resize checks with `settled(choice).implies(...)`.
- **Text opacity & legibility**: fading text `opacity` alone over an opaque background reduces its blended contrast mid-fade; fade text together with its own surface inside a shared group, or toggle with `visible`.
- **Fonts**: real TrueType glyph metrics at build time (`inter` default; pass `fonts: [...inter, ...notoSansJP]` for Japanese). Missing glyphs throw `SceneError`.
- **Radial gradients**: radius scales by `max(w, h)`; use a square ellipse + `scale` for oval glows.

## Check Vocabulary

| Construct                                                                                                                                                                       | Meaning                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `onStage(layer)`                                                                                                                                                                | Visible layer stays inside `[0, width] × [0, height]`                                                           |
| `inside(layer, container)`                                                                                                                                                      | Visible layer's bounds stay inside `container`                                                                  |
| `fits(layer, box, { padding? })`                                                                                                                                                | Unclipped size + `2 * padding` fits inside `box` (reports exact px on failure)                                  |
| `apart(a, b, ...)`                                                                                                                                                              | No two visible layers overlap                                                                                   |
| `legible({ layers?, background?, minContrast?: 4.5 })`                                                                                                                          | WCAG contrast of text over background (holds even mid-crossfade)                                                |
| `readableSize({ min?: 12 })`                                                                                                                                                    | Scaled font size of visible text is at least `min` px                                                           |
| `within(layer, prop, [min, max])`                                                                                                                                               | Continuous property stays within range (`[[x0,y0],[x1,y1]]` for Vec)                                            |
| `speedLimit(layer, { max, over?: 1/60 })`                                                                                                                                       | Center speed in px/s over window `over` stays `<= max`                                                          |
| `settled(choice)` / `is(choice, ...vals)`                                                                                                                                       | Gate checks on rest states or specific choice values via `.implies(...)`                                        |
| `shown(layer)` / `has(layer)` / `says(text, ...vals)` / `overlaps(a, b)`                                                                                                        | Boolean predicates composable with `.and()`, `.or()`, `.not()`, `.implies()`                                    |
| `left`, `right`, `top`, `bottom`, `width`, `height`, `centerX`, `centerY`, `gap(a, b)`, `opacity`, `scaleX`, `scaleY`, `prop(layer, channel)`, `clock(c)`, `now`, `chars(text)` | Numeric expressions with `.add`, `.sub`, `.mul`, `.min`, `.max`, `.abs`, `.ge`, `.le`, `.gt`, `.lt`, `.between` |

## Reading `prove --json` and Counterexamples

`motionir prove scene.ts --json` emits one JSON line (exit `0` when `ok: true`, `1` on failing/unknown error checks, `2` on load/build error):

```json
{
  "ok": false,
  "proved": false,
  "outcomes": [
    {
      "index": 1,
      "outcome": {
        "status": "fail",
        "label": "Toasts never overlap",
        "message": "transfer/surface overlaps syncing/surface",
        "data": {
          "transfer/surface": { "min": [24, 184.8], "max": [336, 240.8] },
          "syncing/surface": { "min": [24, 136], "max": [336, 192] }
        },
        "counterexample": {
          "trace": {
            "time": 6.25,
            "params": { "sync": "shown", "upload": "hidden" },
            "events": [
              { "kind": "choose", "at": 6, "param": "upload", "value": "done" }
            ]
          },
          "during": [{ "from": 6.08, "to": 6.29 }]
        }
      },
      "sources": {
        "transfer/surface": { "file": "scene.ts", "line": 42, "column": 27 }
      }
    }
  ]
}
```

How to act on each status:

- **`"fail"`**:
  - Read `message` and `data` for the exact pixel/contrast numbers.
  - Render the exact failing instant with layers outlined:
    `motionir frame scene.ts --check <index> --json`
  - Or render a strip around `during`:
    `motionir frame scene.ts --param sync=shown --param upload=hidden --event upload=done@6 --at 6.0 --at 6.15 --at 6.3 --mark transfer/surface --mark syncing/surface --json`
  - Jump to `sources[layerId]` (`file:line:column`) to fix the binding.
- **`"unknown"`**:
  - Read `outcome.reason`: `{ limit, obligation, regions, undecided, replayed, causes }`.
  - `causes` lists the loosest terms (e.g. `{ kind: "property", layer: "dot", property: "offset", param: "side" }`).
  - Typical fixes:
    - `overlap` / `resolution`: avoid multiplying two bindings driven by the same param (e.g. nested `scale` + `offset` on the same choice), or scope a rest-state check with `settled(choice).implies(...)`.
    - `cells` / `regions` / `stopped`: increase `--budget`, or simplify coupled range/choice transforms.

## Worked Examples

### 1. Morphing Action Button (catching a transition-resize overflow)

```ts
import { cubic, keyframes, scene } from "motionir";
import { fits, height, legible, onStage, settled, width } from "motionir/expr";
import { check } from "motionir/prove";

export const actionButton = scene({ size: [320, 140], duration: 2 }, (s) => {
  const state = s.choice("state", ["idle", "loading", "error"], {
    transition: 0.35,
    ease: cubic(0.3, 0, 0.15, 1),
  });
  const shake = s.since("shake", state, {
    edge: "enter",
    value: "error",
    duration: 0.36,
  });
  s.rect("backdrop", { size: [320, 140], offset: [160, 70], fill: "#09090b" });
  const pill = s.group(
    "pill",
    {
      offset: keyframes(
        shake,
        [0, [160, 70]],
        [0.09, [152, 70]],
        [0.18, [167, 70]],
        [0.27, [156, 70]],
        [0.36, [160, 70]],
      ),
    },
    (g) => {
      const surface = g.rect("surface", {
        size: state.match({
          idle: [160, 48],
          loading: [56, 48],
          error: [152, 48],
        }),
        radius: 24,
        fill: state.match({
          idle: "#4338ca",
          loading: "#3f3f46",
          error: "#b91c1c",
        }),
      });
      const label = g.text("label", {
        content: state.match({
          idle: "Submit",
          loading: "",
          error: "Try again",
        }),
        visible: state.is("idle", "error"),
        fontSize: 16,
        weight: 600,
        fill: "#ffffff",
      });
      return { surface, label };
    },
  );
  return { state, pill };
});

const { state, pill } = actionButton.refs;

export const checks = [
  check("Button stays on stage even mid-shake", onStage(pill.surface)),
  check(
    "Touch target stays at least 44px",
    width(pill.surface).ge(44).and(height(pill.surface).ge(44)),
  ),
  check(
    "Label fits with 16px horizontal padding once settled",
    settled(state).implies(
      fits(pill.label, pill.surface, { padding: [16, 0] }),
    ),
  ),
  check(
    "Label stays legible on every surface color",
    legible({ layers: [pill.label], background: pill.surface }),
  ),
];
```

Loop trace: if you wrote `fits(pill.label, pill.surface)` without `settled(state)`, `prove --json` fails right after `loading -> error` because `content` switches immediately at `u <= 0` while `surface` is still `56px` wide. `motionir frame scene.ts --check 3` shows `"Try again"` overhanging the narrow pill; scoping with `settled(state).implies(...)` (or cross-fading separate state groups) and re-running `prove --json` yields `"ok": true`.

### 2. Stacked Toasts (catching an in-flight collision)

```ts
import { cubic, scene } from "motionir";
import { apart, fits, is, legible, onStage, settled } from "motionir/expr";
import { check } from "motionir/prove";

const settle = { transition: 0.4, ease: cubic(0.2, 0.7, 0.2, 1) } as const;

export const toasts = scene({ size: [360, 260], duration: 3 }, (s) => {
  const topState = s.choice("topState", ["hidden", "shown"], settle);
  const bottomState = s.choice("bottomState", ["hidden", "shown"], settle);
  s.rect("backdrop", { size: [360, 260], offset: [180, 130], fill: "#111114" });
  const upper = s.group(
    "upper",
    { offset: topState.match({ hidden: [540, 110], shown: [180, 110] }) },
    (g) => {
      const surface = g.rect("surface", {
        size: [280, 48],
        radius: 14,
        fill: "#1f2937",
      });
      const label = g.text("label", {
        content: "Synced 3 devices",
        fontSize: 14,
        weight: 600,
        fill: "#f9fafb",
      });
      return { surface, label };
    },
  );
  const lower = s.group(
    "lower",
    { offset: bottomState.match({ hidden: [180, 310], shown: [180, 180] }) },
    (g) => {
      const surface = g.rect("surface", {
        size: [280, 48],
        radius: 14,
        fill: "#1f2937",
      });
      const label = g.text("label", {
        content: "Upload complete",
        fontSize: 14,
        weight: 600,
        fill: "#f9fafb",
      });
      return { surface, label };
    },
  );
  return { upper, lower, topState, bottomState };
});

const { upper, lower, topState, bottomState } = toasts.refs;

export const checks = [
  check(
    "Toasts never collide, even mid-flight",
    apart(upper.surface, lower.surface),
  ),
  check(
    "Labels fit their toasts",
    fits(upper.label, upper.surface, { padding: [16, 0] }).and(
      fits(lower.label, lower.surface, { padding: [16, 0] }),
    ),
  ),
  check(
    "Labels are legible",
    legible({ layers: [upper.label], background: upper.surface }).and(
      legible({ layers: [lower.label], background: lower.surface }),
    ),
  ),
  check(
    "Shown toasts rest on stage",
    settled(topState)
      .and(is(topState, "shown"))
      .implies(onStage(upper.surface))
      .and(
        settled(bottomState)
          .and(is(bottomState, "shown"))
          .implies(onStage(lower.surface)),
      ),
  ),
];
```

Loop trace: if `lower` entered from the top (`hidden: [180, -40]`), settled screenshots look fine, yet `prove --json` reports `apart` failing while `lower` crosses `y = 110`. Running `motionir frame scene.ts --check 1` shows the mid-flight collision; moving `lower`'s hidden position below the stage (`[180, 310]`) and running `motionir sheet scene.ts` + `prove --json` confirms clean motion and `"ok": true`.
