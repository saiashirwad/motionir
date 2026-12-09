import type { SceneIR } from "motionir";
import { bundledFaces, stackOf, type FontSpec } from "motionir/fonts";

export type { FontSpec };

export interface FontAsset {
  readonly family: string;
  readonly weight: number;
  readonly src: string;
}

export interface SerializedScene {
  readonly ir: SceneIR;
  readonly fonts?: ReadonlyArray<FontAsset>;
}

export const fontFileName = (family: string, weight: number): string =>
  `${family.replaceAll(" ", "")}-${weight}.ttf`;

export function fontSpecsOf(ir: SceneIR): ReadonlyArray<FontSpec> {
  const seen = new Set<string>();
  const out: FontSpec[] = [];
  for (const layer of Object.values(ir.layers)) {
    if (layer.kind !== "text") continue;
    const families = layer.font.split(", ");
    const faces = stackOf(
      bundledFaces.filter((face) => families.includes(face.family)),
      layer.weight,
    ).toSorted(
      (a, b) => families.indexOf(a.family) - families.indexOf(b.family),
    );
    for (const face of faces) {
      const key = `${face.family}\u0000${face.weight}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(face);
    }
  }
  return out;
}

const loadedFaces = new Map<string, Promise<void>>();

export async function loadFonts(
  fonts: ReadonlyArray<FontAsset>,
): Promise<void> {
  if (fonts.length === 0) return;
  await Promise.all(
    fonts.map(({ family, weight, src }) => {
      const key = `${family}\u0000${weight}\u0000${src}`;
      let pending = loadedFaces.get(key);
      if (pending === undefined) {
        pending = new FontFace(family, `url(${JSON.stringify(src)})`, {
          weight: String(weight),
        })
          .load()
          .then(
            (face) => {
              document.fonts.add(face);
            },
            (error) => {
              if (loadedFaces.get(key) === pending) loadedFaces.delete(key);
              throw error;
            },
          );
        loadedFaces.set(key, pending);
      }
      return pending;
    }),
  );
  await document.fonts.ready;
}
