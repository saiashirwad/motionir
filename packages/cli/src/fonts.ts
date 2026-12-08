import type { SvgFont } from "@motionir/svg";
import { Effect, FileSystem } from "effect";
import { Base64 } from "effect/encoding";
import type { SceneIR } from "motionir";
import { facesOf, inter, notoSansJP } from "motionir/fonts";

export const fontsOf = Effect.fn("fontsOf")(function* (ir: SceneIR) {
  const fs = yield* FileSystem.FileSystem;
  return yield* Effect.forEach(
    facesOf(ir, [...inter, ...notoSansJP]),
    ({ family, weight }) =>
      Effect.map(
        fs.readFile(
          new URL(
            import.meta.resolve(
              `motionir/fonts/${family.replaceAll(" ", "")}-${weight}.ttf`,
            ),
          ).pathname,
        ),
        (bytes): SvgFont => ({
          family,
          weight,
          src: `data:font/ttf;base64,${Base64.encode(bytes)}`,
        }),
      ),
  );
});

export const fontFaces = (fonts: ReadonlyArray<SvgFont>) =>
  fonts
    .map(
      ({ family, weight, src }) =>
        `@font-face { font-family: "${family}"; font-weight: ${weight}; src: url("${src}"); }`,
    )
    .join("\n");
