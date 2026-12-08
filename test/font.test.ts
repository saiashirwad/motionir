import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { inter, notoSansJP, parseFace, type Face } from "motionir/fonts";

const files = [
  ...[400, 500, 600, 700].map((weight) => `Inter-${weight}.ttf`),
  ...[400, 700].map((weight) => `NotoSansJP-${weight}.ttf`),
];
const url = (file: string) => import.meta.resolve(`motionir/fonts/${file}`);
const bytes = (file: string) =>
  new Uint8Array(readFileSync(new URL(url(file))));

const advance = (face: Face, codePoint: number) =>
  face.advances.find(
    ([first, last]) => first <= codePoint && codePoint <= last,
  )?.[2];
const ink = (face: Face, char: string) =>
  face.ink.find(([codePoint]) => codePoint === char.codePointAt(0));

test("the generated faces are the parsed bundled fonts", () => {
  expect([...inter, ...notoSansJP]).toEqual(
    files.map((file) => parseFace(bytes(file))),
  );
});

test("faces carry the metrics fontTools reads from the fonts", () => {
  const [regular, , , bold] = inter;
  expect(regular).toMatchObject({
    family: "Inter",
    weight: 400,
    unitsPerEm: 2048,
    ascent: 1984,
    descent: 494,
  });
  expect(bold).toMatchObject({ family: "Inter", weight: 700 });
  expect(
    ["A", "i", " "].map((char) => advance(regular!, char.codePointAt(0)!)),
  ).toEqual([1413, 496, 576]);
  expect(ink(regular!, "A")).toBeUndefined();
  expect(ink(regular!, "j")).toEqual([0x6a, -26, -418, 374, 1539]);
  expect(ink(regular!, "Ǻ")?.[4]).toBe(2269);
  expect(
    notoSansJP.map(({ family, weight, unitsPerEm, ascent, descent }) => [
      family,
      weight,
      unitsPerEm,
      ascent,
      descent,
    ]),
  ).toEqual([
    ["Noto Sans JP", 400, 1000, 1160, 288],
    ["Noto Sans JP", 700, 1000, 1160, 288],
  ]);
  expect(advance(notoSansJP[0]!, 0x65e5)).toBe(1000);
});

test("runs are sorted and disjoint, and code points outside the subsets have none", () => {
  for (const face of [...inter, ...notoSansJP]) {
    face.advances.forEach(([first, last], i) => {
      expect(first).toBeLessThanOrEqual(last);
      expect(first).toBeGreaterThan(face.advances[i - 1]?.[1] ?? -1);
    });
    face.ink.forEach(([codePoint], i) =>
      expect(codePoint).toBeGreaterThan(face.ink[i - 1]?.[0] ?? -1),
    );
  }
  for (const face of inter) expect(advance(face, 0x4e00)).toBeUndefined();
  for (const face of notoSansJP) expect(advance(face, 0x1f600)).toBeUndefined();
});

test("the bundled fonts have no layout tables", () => {
  for (const file of files) {
    const font = bytes(file);
    const count = new DataView(font.buffer, font.byteOffset).getUint16(4);
    const tags = Array.from({ length: count }, (_, i) =>
      new TextDecoder().decode(font.subarray(12 + 16 * i, 16 + 16 * i)),
    );
    expect(tags).toEqual([
      "OS/2",
      "cmap",
      "glyf",
      "head",
      "hhea",
      "hmtx",
      "loca",
      "maxp",
      "name",
      "post",
    ]);
  }
});

test("parseFace rejects bytes that are not a TrueType font", () => {
  expect(() => parseFace(new Uint8Array(64).fill(7))).toThrow("not TrueType");
});
