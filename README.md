<h1 align="center">motionir</h1>

<p align="center">An IR for programmatic 2D motion & diagrams — author scenes in TypeScript, check spatial and contrast invariants across timelines and variants, and emit to Canvas, zero-JS SVG, or Lottie</p>

<div align="center">
  <a href="VISION.md">Vision</a> · <a href="examples/">Examples</a> · <a href="docs/llms.md">Agent docs</a> · <a href="https://github.com/saiashirwad/motionir/issues/25">What's next</a>
</div>

<br/>

<p align="center">
  <img src="docs/hero.jpg" width="760" alt="motionir: geometric layers gliding along bezier motion trails with bounding boxes, keyframe timeline, and a verification checkmark" />
</p>

<br/>

Describe a programmatic diagram or explainer once, as typed data. motionir checks rules like _"labels never collide"_, _"callouts fit their boxes"_, or _"contrast holds through every cross-fade"_ across every moment, parameter combination, and timeline span, and returns the exact failing frame when one breaks. The same scene plays in the browser and compiles to SVG and Lottie.

Early prototype, derived from [svjeez](https://github.com/saiashirwad/svjeez).

```sh
bun install && bun run check   # tests
bun run workbench              # http://localhost:4321
bun run motionir prove examples/bug-diagram-overlap.ts
```

## Status

✅ done · 🟡 partial · ⬜ not started

### Core

|     |                                                                                       |
| :-: | ------------------------------------------------------------------------------------- |
| ✅  | Typed scene builder: keyframes, static choice & range variants, spans, loops, stagger |
| ✅  | Real font metrics (Inter, Noto Sans JP), exact to Chrome on 18/18 strings             |
| ✅  | Zero-dependency core; Effect only at the edges                                        |
| ✅  | Validation rejects malformed colours, out-of-range values, duplicate keyframes        |

### Checker / Prover

|     |                                                                                                                                             |
| :-: | ------------------------------------------------------------------------------------------------------------------------------------------- |
| ✅  | Deterministic knot + timeline sweep checker: `onStage`, `inside`, `fits`, `apart`, `gap`, `within`, `legible`, `readableSize`, `speedLimit` |
| ✅  | Exact `pass` / `fail` verdicts (no unknowns) with replayable counterexamples                                                                |

### Targets

|     |                                                                                                         |
| :-: | ------------------------------------------------------------------------------------------------------- |
| ✅  | Canvas, SVG + SMIL, Lottie, with honest reports of what each drops                                      |
| ✅  | Pixel-identical across targets on fading groups, pills, gradients, animated text                        |
| ✅  | Browser player, 16 KB gzipped, live inputs                                                              |
| ⬜  | iOS / Android runtimes                                                                                  |
| ⬜  | Lottie importer to check existing animations ([#16](https://github.com/saiashirwad/motionir/issues/16)) |

### Tooling

|     |                                                                                                                                                                 |
| :-: | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ✅  | CLI: `prove` `frame` `sheet` `emit` `diff`, all with `--json`                                                                                                   |
| ✅  | Workbench and player demo                                                                                                                                       |
| ✅  | PR behaviour diffs with a sticky comment                                                                                                                        |
| ⬜  | Zero-authoring default checks ([#10](https://github.com/saiashirwad/motionir/issues/10))                                                                        |
| ⬜  | Build-time layout & measurement ([#14](https://github.com/saiashirwad/motionir/issues/14))                                                                      |
| ⬜  | Stroke trim, connectors, pivot, path morph ([#22](https://github.com/saiashirwad/motionir/issues/22), [#24](https://github.com/saiashirwad/motionir/issues/24)) |

### Agents

|     |                                                                                                         |
| :-: | ------------------------------------------------------------------------------------------------------- |
| ✅  | Agent skill and single-file reference (`docs/llms.md`)                                                  |
| ✅  | Fair benchmark: 27 tasks, sampling-based grader, equal tools except `prove`                             |
| 🟡  | Result: both arms ~100% correct; with `prove` ~20% faster and fewer tokens. Tasks too easy to show more |

## Packages

| Package                              |                                           |
| ------------------------------------ | ----------------------------------------- |
| `motionir`                           | Core IR, builder, prover, Canvas renderer |
| `@motionir/svg` · `@motionir/lottie` | Compilers                                 |
| `@motionir/player`                   | Browser player                            |
| `@motionir/effect` · `@motionir/cli` | Effect services and the `motionir` CLI    |
