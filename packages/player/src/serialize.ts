import type { SceneLike } from "motionir";
import { facesOf, inter, notoSansJP } from "motionir/fonts";
import { irOf } from "motionir/target";
import { fontFileName, type FontAsset, type SerializedScene } from "./fonts.ts";

export interface SerializeOptions {
  readonly fontUrl?: (family: string, weight: number, file: string) => string;
}

export function serializeScene(
  scene: SceneLike,
  options: SerializeOptions = {},
): SerializedScene {
  const ir = irOf(scene);
  const resolveUrl =
    options.fontUrl ?? ((_family, _weight, file) => `/fonts/${file}`);
  const fonts: ReadonlyArray<FontAsset> = facesOf(ir, [
    ...inter,
    ...notoSansJP,
  ]).map(({ family, weight }) => ({
    family,
    weight,
    src: resolveUrl(family, weight, fontFileName(family, weight)),
  }));
  return { ir, fonts };
}
