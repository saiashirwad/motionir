# Provenance

Derived on 30 November 2026 from [svjeez](https://github.com/saiashirwad/svjeez) at commit `c910474d`.

1. **Question.** Can svjeez scenes be textures in 3D that stay sharp at any distance?
2. **Spike.** A Canvas2D renderer drew svjeez's scene data directly, not its SVG. Measured: within 1/255 per channel of the SVG across 11 scenes; all 4,835 nodes in 36 examples drawable; 3–11 ms median to draw the visible part of a surface on an Apple M5.
3. **Real code.** svjeez [PR #203](https://github.com/saiashirwad/svjeez/pull/203): `drawList(scene, t)`, `svjeez/canvas`, `@svjeez/gpu`, and an interactive 3D gallery. All of it read the scene data.
4. **Insight.** The value is that the whole animation is known before it plays. svjeez is a compiler for 2D motion; SVG is one backend.
5. **Field check.** Rive (text format and CLI verify), dotLottie (state machines) and Remotion (agent skills) are now agent-friendly. None checks the animation itself (overlap, timing, legibility) without rendering; `svjeez check` does, with 21 rules. Issues [#204](https://github.com/saiashirwad/svjeez/issues/204) and [#205](https://github.com/saiashirwad/svjeez/issues/205).
6. **Limits of svjeez's IR** (`packages/svjeez/src/model/ir.ts`). Shaped by SVG (a color-to-gradient tween throws in `noMix`); host hooks and build leftovers on every node; four kinds of id; time spread across lanes, node marks and nesting; `morph()` is a general diff used only locally.
7. **Design review.** Settled the principles and kinds in `VISION.md`.

## Fonts

`packages/motionir/fonts` holds [Inter 4.1](https://github.com/rsms/inter/releases/tag/v4.1) at weights 400, 500, 600 and 700, and Noto Sans JP at 400 and 700, cut from the variable TrueType font in [google/fonts](https://github.com/google/fonts/tree/66a36c8c94b1a5d992ee4e7f392fccfe4945767c/ofl/notosansjp). Both are under the SIL Open Font License 1.1 (`Inter-OFL.txt`, `NotoSansJP-OFL.txt`).

Inter keeps Latin, general punctuation, currency and letterlike symbols, arrows, mathematical operators, geometric shapes and dingbats. Noto Sans JP keeps ASCII, CJK punctuation, kana, full-width forms and the 2,965 JIS X 0208 level-1 kanji. Hinting and the GSUB, GPOS, GDEF and kern tables are removed, so no engine can kern or substitute glyphs. Made with fontTools 4.68 in bash; a rerun gives the same files apart from `head.modified`:

```sh
curl -LO https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip
unzip -q Inter-4.1.zip -d inter
curl -L -o NotoSansJP.ttf 'https://raw.githubusercontent.com/google/fonts/66a36c8c94b1a5d992ee4e7f392fccfe4945767c/ofl/notosansjp/NotoSansJP%5Bwght%5D.ttf'
python3 -c "print(''.join(bytes([r, c]).decode('euc_jp') for r in range(0xB0, 0xD0) for c in range(0xA1, 0xFF) if (r, c) < (0xCF, 0xD4)))" > jis1.txt
flags='--no-hinting --name-IDs=* --layout-features= --drop-tables+=GSUB,GPOS,GDEF,kern,BASE,STAT,gasp,vhea,vmtx'
for face in 400:Regular 500:Medium 600:SemiBold 700:Bold; do
  pyftsubset inter/extras/ttf/Inter-${face#*:}.ttf $flags --unicodes=U+0020-024F,U+2000-206F,U+20A0-20CF,U+2100-214F,U+2190-21FF,U+2200-22FF,U+25A0-25FF,U+2700-27BF --output-file=Inter-${face%:*}.ttf
done
for weight in 400 700; do
  fonttools varLib.instancer NotoSansJP.ttf wght=$weight --update-name-table -o NotoSansJP-$weight-static.ttf
  pyftsubset NotoSansJP-$weight-static.ttf $flags --unicodes=U+0020-007E,U+3000-30FF,U+FF00-FFEF --text-file=jis1.txt --output-file=NotoSansJP-$weight.ttf
done
```

`bun scripts/fonts.ts` regenerates `packages/motionir/src/fonts/*.ts` from these files.
