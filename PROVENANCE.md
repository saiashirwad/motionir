# Provenance

Derived on 30 November 2026 from [svjeez](https://github.com/saiashirwad/svjeez) at commit `c910474d`.

1. **Question.** Can svjeez scenes be textures in 3D that stay sharp at any distance?
2. **Spike.** A Canvas2D renderer drew svjeez's scene data directly, not its SVG. Measured: within 1/255 per channel of the SVG across 11 scenes; all 4,835 nodes in 36 examples drawable; 3–11 ms median to draw the visible part of a surface on an Apple M5.
3. **Real code.** svjeez [PR #203](https://github.com/saiashirwad/svjeez/pull/203): `drawList(scene, t)`, `svjeez/canvas`, `@svjeez/gpu`, and an interactive 3D gallery. All of it read the scene data.
4. **Insight.** The value is that the whole animation is known before it plays. svjeez is a compiler for 2D motion; SVG is one backend.
5. **Field check.** Rive (text format and CLI verify), dotLottie (state machines) and Remotion (agent skills) are now agent-friendly. None checks the animation itself (overlap, timing, legibility) without rendering; `svjeez check` does, with 21 rules. Issues [#204](https://github.com/saiashirwad/svjeez/issues/204) and [#205](https://github.com/saiashirwad/svjeez/issues/205).
6. **Limits of svjeez's IR** (`packages/svjeez/src/model/ir.ts`). Shaped by SVG (a color-to-gradient tween throws in `noMix`); host hooks and build leftovers on every node; four kinds of id; time spread across lanes, node marks and nesting; `morph()` is a general diff used only locally.
7. **Design review.** Settled the principles and kinds in `VISION.md`.
