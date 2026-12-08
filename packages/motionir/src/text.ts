import type { Face } from "./font.ts";
import type { Anchor, Box, SceneIR } from "./ir.ts";

function advanceOf(face: Face, codePoint: number): number | undefined {
  let [low, high] = [0, face.advances.length - 1];
  while (low <= high) {
    const middle = (low + high) >> 1;
    const [first, last, advance] = face.advances[middle]!;
    if (codePoint < first) high = middle - 1;
    else if (codePoint > last) low = middle + 1;
    else return advance;
  }
  return undefined;
}

function glyphOf(stack: ReadonlyArray<Face>, codePoint: number) {
  for (const face of stack) {
    const advance = advanceOf(face, codePoint);
    if (advance !== undefined) return { face, advance };
  }
  return undefined;
}

function matched<F extends { readonly weight: number }>(
  family: ReadonlyArray<F>,
  weight: number,
): F {
  const rank = (candidate: number): number => {
    if (candidate === weight) return 0;
    const distance = Math.abs(candidate - weight);
    if (weight < 400) return (candidate < weight ? 1 : 2) * 1000 + distance;
    if (weight > 500) return (candidate > weight ? 1 : 2) * 1000 + distance;
    if (candidate > weight && candidate <= 500) return 1000 + distance;
    return (candidate < weight ? 2 : 3) * 1000 + distance;
  };
  return family.reduce((best, face) =>
    rank(face.weight) < rank(best.weight) ? face : best,
  );
}

export const stackOf = <
  F extends { readonly family: string; readonly weight: number },
>(
  faces: ReadonlyArray<F>,
  weight: number,
): ReadonlyArray<F> =>
  [...Map.groupBy(faces, (face) => face.family).values()].map((family) =>
    matched(family, weight),
  );

export const uncovered = (
  stack: ReadonlyArray<Face>,
  text: string,
): ReadonlyArray<string> =>
  [...new Set(text)].filter(
    (char) => glyphOf(stack, char.codePointAt(0)!) === undefined,
  );

export const baselineOf = (
  [first]: ReadonlyArray<Face>,
  fontSize: number,
): number =>
  (fontSize * (first!.ascent - first!.descent)) / 2 / first!.unitsPerEm;

export function boxOf(
  stack: ReadonlyArray<Face>,
  fontSize: number,
  anchor: Anchor,
  text: string,
): Box {
  const first = stack[0]!;
  let pen = 0;
  let [left, right] = [0, 0];
  let up = (first.ascent * fontSize) / first.unitsPerEm;
  let down = (first.descent * fontSize) / first.unitsPerEm;
  for (const char of text) {
    const codePoint = char.codePointAt(0)!;
    const glyph = glyphOf(stack, codePoint);
    if (glyph === undefined) throw new Error(`no glyph for ${char}`);
    const { face, advance } = glyph;
    const scale = fontSize / face.unitsPerEm;
    const [, xMin, yMin, xMax, yMax] = face.ink.find(
      ([inked]) => inked === codePoint,
    ) ?? [codePoint, 0, -face.descent, advance, face.ascent];
    left = Math.min(left, pen + xMin * scale);
    right = Math.max(right, pen + xMax * scale);
    up = Math.max(up, face.ascent * scale, yMax * scale);
    down = Math.max(down, face.descent * scale, -yMin * scale);
    pen += advance * scale;
  }
  const origin = { start: 0, middle: -pen / 2, end: -pen }[anchor];
  const baseline = baselineOf(stack, fontSize);
  return {
    min: [origin + left, baseline - up],
    max: [origin + Math.max(right, pen), baseline + down],
  };
}

export function facesOf(
  ir: SceneIR,
  faces: ReadonlyArray<Face>,
): ReadonlyArray<Face> {
  const drawn = new Set<Face>();
  for (const layer of Object.values(ir.layers)) {
    if (layer.kind !== "text") continue;
    const families = layer.font.split(", ");
    const stack = stackOf(
      faces.filter((face) => families.includes(face.family)),
      layer.weight,
    ).toSorted(
      (a, b) => families.indexOf(a.family) - families.indexOf(b.family),
    );
    for (const text of Object.keys(layer.metrics))
      for (const char of text) {
        const glyph = glyphOf(stack, char.codePointAt(0)!);
        if (glyph !== undefined) drawn.add(glyph.face);
      }
  }
  return [...drawn];
}
