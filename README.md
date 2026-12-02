# motionir

An IR for 2D motion, derived from [svjeez](https://github.com/saiashirwad/svjeez). An early prototype.

- `VISION.md`: the idea and its principles
- `OPEN.md`: what is undecided
- `PROVENANCE.md`: how it was derived
- `src/model.ts`: the core shape
- `src/build.ts`: the generator builder; every `yield*` declares something and becomes a typed ref
- `src/lint.ts`: the `Rule` interface and `lint`, open to plugin rules
- `src/validate.ts`: the structural rules; passing them yields a `Checked` motion
- `src/evaluate.ts`: `curve` gives each property as exact linear pieces over its driver; `valueAt` reads a value from a trace of input events

`bun run check` typechecks and runs the tests. `bun examples/hover-card.ts` builds, validates, lints and evaluates an example.
