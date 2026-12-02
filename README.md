# motionir

An IR for 2D motion, derived from [svjeez](https://github.com/saiashirwad/svjeez). An early prototype.

- `VISION.md`: the idea and its principles
- `OPEN.md`: what is undecided
- `PROVENANCE.md`: how it was derived
- `src/model.ts`: the IR
- `src/build.ts`: the generator builder; every `yield*` declares something and becomes a typed ref
- `src/validate.ts`: the structural rules; passing them yields a `Checked` motion
- `src/lint.ts`: the `Rule` interface and `lint`, open to plugin rules
- `src/evaluate.ts`: `valueAt` for playback and `curve` for exact pieces
- `src/space.ts`: world transforms, bounds and hit testing
- `src/prove.ts`: intervals (`visible`, `overlaps`) and `prove` with counterexample traces
- `src/canvas.ts`: a Canvas 2D renderer and live player

`bun run check` typechecks and runs the tests. `bun run tour` prints facts, proofs and lint for `examples/scene.ts`. `bun run playground` serves it at http://localhost:4321.
