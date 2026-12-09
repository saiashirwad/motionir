<h1 align="center">motionir</h1>

<p align="center">An IR for 2D motion — author scenes in TypeScript, prove invariants over all time, and emit to Canvas, SVG, or Lottie</p>

<div align="center">
  <a href="VISION.md">Vision</a> · <a href="examples/">Examples</a> · <a href="docs/llms.md">Agent docs</a> · <a href="https://github.com/saiashirwad/motionir/issues/21">What's next</a>
</div>

<br/>

<p align="center">
  <img src="docs/hero.jpg" width="760" alt="motionir: geometric layers gliding along bezier motion trails with bounding boxes, keyframe timeline, and a verification checkmark" />
</p>

<br/>

Describe a UI animation once, as typed data. motionir checks rules like _"the label never overflows"_ or _"toasts never overlap"_ across every moment, every input and every interrupted transition, and returns the exact failing frame when one breaks. The same scene plays in the browser and compiles to SVG and Lottie.

Early prototype, derived from [svjeez](https://github.com/saiashirwad/svjeez).

```sh
bun install && bun run check   # tests
bun run workbench              # http://localhost:4321
bun run motionir prove examples/bug-toast-overlap.ts
```

## Status

✅ done · 🟡 partial · ⬜ not started

### Core

|     |                                                                                   |
| :-: | --------------------------------------------------------------------------------- |
| ✅  | Typed scene builder: keyframes, choices, ranges, loops, stagger, `since` triggers |
| ✅  | Real font metrics (Inter, Noto Sans JP), exact to Chrome on 18/18 strings         |
| ✅  | Zero-dependency core; Effect only at the edges                                    |
| ✅  | Validation rejects malformed colours, out-of-range values, duplicate keyframes    |

### Prover

|     |                                                                                                                                                |
| :-: | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| ✅  | Checks: `onStage` `inside` `fits` `apart` `gap` `within` `legible` `readableSize` `speedLimit`                                                 |
| ✅  | Exact counterexamples with replay commands                                                                                                     |
| ✅  | Fixed: endpoint, event-instant and step-easing false passes ([#19](https://github.com/saiashirwad/motionir/issues/19))                         |
| 🟡  | **Soundness:** a false pass on strict comparisons and `or` across split time ranges ([#21](https://github.com/saiashirwad/motionir/issues/21)) |
| 🟡  | Unknowns: 0/99 on examples, 6/68 on unseen realistic scenes ([#13](https://github.com/saiashirwad/motionir/issues/13))                         |
| ⬜  | Proof certificates checked by a small independent checker ([#21](https://github.com/saiashirwad/motionir/issues/21))                           |
| ⬜  | Reachable states only ([#9](https://github.com/saiashirwad/motionir/issues/9))                                                                 |

### Targets

|     |                                                                                                         |
| :-: | ------------------------------------------------------------------------------------------------------- |
| ✅  | Canvas, SVG + SMIL, Lottie, with honest reports of what each drops                                      |
| ✅  | Pixel-identical across targets on fading groups, pills, gradients, animated text                        |
| ✅  | Browser player, 16 KB gzipped, live inputs                                                              |
| ⬜  | iOS / Android runtimes                                                                                  |
| ⬜  | Lottie importer to check existing animations ([#16](https://github.com/saiashirwad/motionir/issues/16)) |

### Tooling

|     |                                                                                                                |
| :-: | -------------------------------------------------------------------------------------------------------------- |
| ✅  | CLI: `prove` `frame` `sheet` `emit` `diff`, all with `--json`                                                  |
| ✅  | Workbench and player demo                                                                                      |
| ✅  | PR behaviour diffs with a sticky comment                                                                       |
| 🟡  | `diff` misses scenes whose imported helpers changed ([#21](https://github.com/saiashirwad/motionir/issues/21)) |
| ⬜  | Default checks with no authoring ([#10](https://github.com/saiashirwad/motionir/issues/10))                    |
| ⬜  | Fix hints on every failure ([#11](https://github.com/saiashirwad/motionir/issues/11))                          |
| ⬜  | Live dev loop ([#12](https://github.com/saiashirwad/motionir/issues/12))                                       |
| ⬜  | Layout primitives ([#14](https://github.com/saiashirwad/motionir/issues/14))                                   |
| ⬜  | Repair suggestions ([#15](https://github.com/saiashirwad/motionir/issues/15))                                  |

### Agents

|     |                                                                                                                  |
| :-: | ---------------------------------------------------------------------------------------------------------------- |
| ✅  | Agent skill and single-file reference (`docs/llms.md`)                                                           |
| ✅  | Fair benchmark: 27 tasks, sampling-based grader, equal tools except `prove`                                      |
| 🟡  | Result: both arms ~100% correct; with `prove` ~20% faster and fewer tokens. Tasks too easy to show more          |
| ⬜  | Rare-case tasks where sampling misses bugs ([#21](https://github.com/saiashirwad/motionir/issues/21))            |
| ⬜  | Property-based testing across prover, targets and CLI ([#21](https://github.com/saiashirwad/motionir/issues/21)) |

## Packages

| Package                              |                                           |
| ------------------------------------ | ----------------------------------------- |
| `motionir`                           | Core IR, builder, prover, Canvas renderer |
| `@motionir/svg` · `@motionir/lottie` | Compilers                                 |
| `@motionir/player`                   | Browser player                            |
| `@motionir/effect` · `@motionir/cli` | Effect services and the `motionir` CLI    |
