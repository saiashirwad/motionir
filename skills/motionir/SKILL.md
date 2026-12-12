---
name: motionir
description: Author, check, and visually inspect 2D programmatic diagrams and motion scenes in motionir using the write -> check --json -> frame/sheet -> fix feedback loop.
---

# Authoring motionir Scenes

A failed check gives you a state to replay. A pass means the search found no violation in sampled states. Inspect important poses and variants separately, especially when the motion depends on continuous inputs.

## The Loop

1. **Author** `scene.ts`: export one `scene(...)` attaching checks directly as the third argument `(refs) => [...]`.
2. **Check**: run `bun run motionir check scene.ts --json` (or `motionir check scene.ts --json` if installed on `PATH`).
3. **Inspect failures & visuals**:
   - On any `"fail"`, render its counterexample: `motionir frame scene.ts --check <index> --json`, then open/inspect the output PNG (failing layers are outlined).
   - Run `motionir sheet scene.ts --json` and inspect the contact sheet PNG to check composition, alignment, typography, and motion across timestamps and variant values.
4. **Fix & repeat** until `check --json` prints `"ok": true`, and the contact sheet looks right.
5. **Optional emit check**: `motionir emit scene.ts --strict --json` fails on dropped features. Read the reports for approximations and baked curves, then inspect the exported motion.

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
  speedLimit,
  width,
  within,
} from "motionir/expr";
import { inter, notoSansJP } from "motionir/fonts";
import { check } from "motionir/check";
```

- **Scene**: `scene({ size: [w, h], duration, fonts? }, (s) => ({ ...refs }), (refs) => [...])`. Exposed `.checks` on the returned scene.
- **Layers**: `s.group(id, { clip?: { shape?, size?, radius? }, ...transform }, body)`, `s.rect(id, props)`, `s.ellipse(id, props)`, `s.path(id, { segments } | { points, closed? })`, `s.text(id, { content, fill, fontSize?, weight?, anchor?, ...transform })`, `s.image(id, { src, size? })`.
- **Params**:
  - `s.choice(id, values, { initial? })` -> `.match(cases, { default? })`, `.is(...values)`.
  - `s.range(id, { min, max, initial? })` -> drive via `keyframes(rangeRef, [min, v0], [max, v1])`.
- **Clocks**: `time`, `s.span(id, { start? | after?, gap?, duration, parent? })`, `s.stagger(id, { count, step, duration, ... })`, `s.loop(id, { period, parent? })`.
- **Keyframes**: `keyframes(driver, [at, value, ease?], ...)` (`ease` applies to the segment leaving that keyframe).

Key semantics:

- **Center origin**: `[0, 0]` is top-left of the stage; `offset` places a layer's center. Text aligns horizontally by `anchor` (`"start"`, `"middle"`, `"end"`) and vertically at the line middle.
- **Group return**: `group` bodies must return `void` or a plain object without keys `ref`, `id`, or `kind`—never return a `LayerRef` directly.
- **Slash IDs**: nested layers join with `/` (`card/title`). Layers, clocks, and params share one ID namespace.
- **Fonts**: real TrueType glyph metrics at build time (`inter` default; pass `fonts: [...inter, ...notoSansJP]` for Japanese). Missing glyphs throw `SceneError`.
- **Radial gradients**: radius scales by `max(w, h)`; use a square ellipse + `scale` for oval glows.

## Check Vocabulary

| Construct                                                                                                                                                                       | Meaning                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `onStage(layer)`                                                                                                                                                                | Visible layer stays inside `[0, width] × [0, height]`                                                           |
| `inside(layer, container)`                                                                                                                                                      | Visible layer's bounds stay inside `container`                                                                  |
| `fits(layer, box, { padding? })`                                                                                                                                                | Unclipped size + `2 * padding` fits inside `box` (reports exact px on failure)                                  |
| `apart(a, b, ...)`                                                                                                                                                              | No two visible layers overlap                                                                                   |
| `legible({ layers?, background?, minContrast?: 4.5 })`                                                                                                                          | WCAG contrast of text over background                                                                           |
| `readableSize({ min?: 12 })`                                                                                                                                                    | Scaled font size of visible text is at least `min` px                                                           |
| `within(layer, prop, [min, max])`                                                                                                                                               | Continuous property stays within range (`[[x0,y0],[x1,y1]]` for Vec)                                            |
| `speedLimit(layer, { max, over?: 1/60 })`                                                                                                                                       | Center speed in px/s over window `over` stays `<= max`                                                          |
| `is(choice, ...vals)`                                                                                                                                                           | Gate checks on specific choice values via `.implies(...)`                                                       |
| `shown(layer)` / `says(text, ...vals)` / `overlaps(a, b)`                                                                                                                       | Boolean predicates composable with `.and()`, `.or()`, `.not()`, `.implies()`                                    |
| `left`, `right`, `top`, `bottom`, `width`, `height`, `centerX`, `centerY`, `gap(a, b)`, `opacity`, `scaleX`, `scaleY`, `prop(layer, channel)`, `clock(c)`, `now`, `chars(text)` | Numeric expressions with `.add`, `.sub`, `.mul`, `.min`, `.max`, `.abs`, `.ge`, `.le`, `.gt`, `.lt`, `.between` |

## Reading `check --json` and Counterexamples

`motionir check scene.ts --json` emits one JSON line (exit `0` when `ok: true`, `1` on failing checks, `2` on load/build error):

```json
{
  "ok": false,
  "coverage": "sampled",
  "outcomes": [
    {
      "index": 1,
      "outcome": {
        "status": "fail",
        "label": "Callouts fit their boxes",
        "message": "request/label exceeds request/box width",
        "data": {
          "request/label": { "min": [24, 184.8], "max": [336, 240.8] }
        },
        "counterexample": {
          "trace": {
            "time": 1.25,
            "params": { "step": "details" }
          }
        }
      },
      "sources": {
        "request/label": {
          "file": "examples/bug-diagram-overlap.ts",
          "line": 42,
          "column": 27
        }
      }
    }
  ]
}
```

## Worked Examples

### 1. Request Flow Diagram (`examples/request-flow.ts`)

```ts
import { cubic, keyframes, scene } from "motionir";
import { apart, fits, legible, onStage } from "motionir/expr";
import { check } from "motionir/check";

export const requestFlow = scene(
  { size: [600, 300], duration: 3 },
  (s) => {
    const mode = s.choice("mode", ["client", "server"], { initial: "client" });
    s.rect("bg", { size: [600, 300], offset: [300, 150], fill: "#0f172a" });
    const clientBox = s.rect("client", {
      size: [140, 80],
      offset: [120, 150],
      fill: "#3b82f6",
      radius: 12,
    });
    const serverBox = s.rect("server", {
      size: [140, 80],
      offset: [480, 150],
      fill: "#10b981",
      radius: 12,
    });
    return { mode, clientBox, serverBox };
  },
  (refs) => [
    check("Boxes never overlap", apart(refs.clientBox, refs.serverBox)),
    check(
      "Boxes stay on stage",
      onStage(refs.clientBox).and(onStage(refs.serverBox)),
    ),
  ],
);
```

### 2. Diagram Element Overlap (`examples/bug-diagram-overlap.ts`)

```ts
import { scene } from "motionir";
import { apart, onStage } from "motionir/expr";
import { check } from "motionir/check";

export const bugDiagramOverlap = scene(
  { size: [400, 200], duration: 2 },
  (s) => {
    const boxA = s.rect("boxA", {
      size: [200, 80],
      offset: [150, 100],
      fill: "#ef4444",
      radius: 8,
    });
    const boxB = s.rect("boxB", {
      size: [200, 80],
      offset: [250, 100],
      fill: "#3b82f6",
      radius: 8,
    });
    return { boxA, boxB };
  },
  (refs) => [
    check("Boxes never overlap", apart(refs.boxA, refs.boxB)),
    check("Box A on stage", onStage(refs.boxA)),
    check("Box B on stage", onStage(refs.boxB)),
  ],
);
```
