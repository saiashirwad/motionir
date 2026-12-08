import type { SceneIR } from "motionir";

export interface FontAsset {
  readonly family: string;
  readonly weight: number;
  readonly src: string;
}

export interface SerializedScene {
  readonly ir: SceneIR;
  readonly fonts?: ReadonlyArray<FontAsset>;
}

export interface FontSpec {
  readonly family: string;
  readonly weight: number;
}

const bundledWeights: Readonly<Record<string, ReadonlyArray<number>>> = {
  Inter: [400, 500, 600, 700],
  "Noto Sans JP": [400, 700],
};

const matchWeight = (
  weights: ReadonlyArray<number>,
  target: number,
): number => {
  if (weights.includes(target)) return target;
  const lighter = weights.filter((w) => w < target).toSorted((a, b) => b - a);
  const heavier = weights.filter((w) => w > target).toSorted((a, b) => a - b);
  const ordered =
    target < 400
      ? [...lighter, ...heavier]
      : target > 500
        ? [...heavier, ...lighter]
        : [...heavier.filter((w) => w <= 500), ...lighter, ...heavier];
  return ordered[0] ?? weights[0]!;
};

export const fontFileName = (family: string, weight: number): string =>
  `${family.replaceAll(" ", "")}-${weight}.ttf`;

export function fontSpecsOf(ir: SceneIR): ReadonlyArray<FontSpec> {
  const seen = new Set<string>();
  const out: FontSpec[] = [];
  for (const layer of Object.values(ir.layers)) {
    if (layer.kind !== "text") continue;
    for (const family of layer.font.split(", ")) {
      const weights = bundledWeights[family];
      if (weights === undefined) continue;
      const weight = matchWeight(weights, layer.weight);
      const key = `${family}\u0000${weight}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ family, weight });
    }
  }
  return out;
}

const loadedFaces = new Map<string, Promise<void>>();

export async function loadFonts(
  fonts: ReadonlyArray<FontAsset>,
): Promise<void> {
  if (typeof FontFace === "undefined" || typeof document === "undefined")
    return;
  await Promise.all(
    fonts.map(({ family, weight, src }) => {
      const key = `${family}\u0000${weight}\u0000${src}`;
      let pending = loadedFaces.get(key);
      if (pending === undefined) {
        pending = new FontFace(family, `url(${JSON.stringify(src)})`, {
          weight: String(weight),
        })
          .load()
          .then((face) => {
            document.fonts.add(face);
          });
        loadedFaces.set(key, pending);
      }
      return pending;
    }),
  );
  await document.fonts.ready;
}
