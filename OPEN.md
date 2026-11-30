# Open

Nothing here is decided.

- How a scene is authored. The builder syntax is undecided.
- The API. Verbs like query, check, prove, transform and emit are directions, not signatures.
- Node contents: geometry, paint, stroke, text, clip, mask, effects, color schemes.
- Which properties are animatable.
- Combining several choice inputs, and choices too large for one variant each.
- How nodes enter and leave between states, and what holds when a transition is interrupted.
- How targets declare features, and how much approximation is allowed.
- Whether the TypeScript or the IR is the source of truth.
- The file format, and where fonts and images live.
- Features beyond SVG: path operations, variable-width strokes, bones, conic gradients, per-glyph text.
- What holes can contain, and which targets support them.

## Ideas

- Lottie export as the second target, for its reach.
- A small player for Interactive motions.
- Behavior diffs in pull requests.
- Rule packs: accessibility, brand, size and frame budgets.
- Comparing every target's output with an independent reference evaluator.
- GPU rasterizers behind the draw list; WebXR and other 3D hosts.
