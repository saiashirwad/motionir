# Open

Nothing here is decided.

- The API beyond `scene`, `query` and `prove`. Verbs like transform and emit are directions, not signatures.
- Node contents: geometry, paint, stroke, text, clip, mask, effects, color schemes.
- Which properties are animatable.
- Combining several choice inputs, and choices too large for one variant each.
- How targets declare features, and how much approximation is allowed.
- Whether the TypeScript or the IR is the source of truth.
- The file format, and where fonts and images live.
- What holes can contain, and which targets support them.

## Ideas (tracked in #25)

- Zero-authoring default spatial checks.
- Build-time `measureText` + content-hugging layout & connectors.
- Stroke trim, caps, joins, dash, `pivot` & path morphing.
- Additive & per-channel bindings, and multi-param `match`.
- `format()` numeric text helper.
- Merge `group` & `clip`.
- Lottie importer to check existing animations.
- WebGPU / 3D surface host targets.
