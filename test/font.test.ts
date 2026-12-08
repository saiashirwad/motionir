import { expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

const chrome = [
  process.env.MOTIONIR_CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((path) => path !== undefined && existsSync(path));
if (chrome === undefined)
  console.warn(
    "font.test.ts: no Chrome found, set MOTIONIR_CHROME to measure the bundled fonts in a browser",
  );

const strings = [
  "Start free trial",
  "Hello, World",
  "Office fifty affine",
  "AVAWAY To Ty Yo",
  "Typography LTA",
  "$12 / month",
  "1:30 -5% -100%",
  "0123456789",
  "Kostenlose Testphase starten",
  "Jetzt kostenlos testen",
  "Jederzeit kündbar",
  "Größe Straße Übermaß",
  "ÄÖÜ äöü ß",
  "12 €/Monat",
  "(“quoted” — ‘text’…)",
  "?!.,;:@#*",
  "Ǻ fj ⁄ ‰",
  "今すぐ始める",
  "¥1,800 / 月",
  "日本語のテキスト、句読点。",
  "プロプラン",
  "無料で試す",
  "いつでも解約可能",
  "カタカナ ひらがな 漢字",
  "「ＡＢＣ」１２３！",
];
const weights = [400, 700];
const size = 100;

const predict = (text: string, weight: number) => {
  const stack = [inter, notoSansJP].map((faces) =>
    faces.find((face) => face.weight === weight)!,
  );
  let pen = 0;
  let [left, right, top, bottom] = [0, 0, 0, 0];
  for (const char of text) {
    const codePoint = char.codePointAt(0)!;
    const face = stack.find((face) => advance(face, codePoint) !== undefined)!;
    const scale = size / face.unitsPerEm;
    const width = advance(face, codePoint)!;
    const [, xMin, yMin, xMax, yMax] = ink(face, char) ?? [
      codePoint,
      0,
      -face.descent,
      width,
      face.ascent,
    ];
    left = Math.min(left, pen + xMin * scale);
    right = Math.max(right, pen + xMax * scale);
    top = Math.max(top, yMax * scale);
    bottom = Math.max(bottom, -yMin * scale);
    pen += width * scale;
  }
  return {
    width: pen,
    left: -left,
    right: Math.max(right, pen),
    ascent: top,
    descent: bottom,
  };
};

const measure = (binary: string) => {
  const directory = mkdtempSync(join(tmpdir(), "motionir-fonts-"));
  const page = join(directory, "page.html");
  const faces = [...inter, ...notoSansJP].map((face, i) => [
    face.family,
    url(files[i]!),
    face.weight,
  ]);
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><script>
(async () => {
  for (const [family, source, weight] of ${JSON.stringify(faces)})
    document.fonts.add(await new FontFace(family, \`url(\${source})\`, { weight: String(weight) }).load());
  const context = document.createElement("canvas").getContext("2d");
  context.fontKerning = "none";
  context.textRendering = "optimizeSpeed";
  const results = [];
  for (const weight of ${JSON.stringify(weights)}) {
    context.font = \`\${weight} ${size}px Inter, Noto Sans JP\`;
    for (const text of ${JSON.stringify(strings)}) {
      const m = context.measureText(text);
      results.push({
        width: m.width,
        left: m.actualBoundingBoxLeft,
        right: m.actualBoundingBoxRight,
        ascent: m.actualBoundingBoxAscent,
        descent: m.actualBoundingBoxDescent,
      });
    }
  }
  document.body.textContent = JSON.stringify(results);
})();
</script><body></body>`,
  );
  const dom = Bun.spawnSync([
    binary,
    "--headless=new",
    "--disable-gpu",
    "--allow-file-access-from-files",
    "--virtual-time-budget=10000",
    "--dump-dom",
    `file://${page}`,
  ]).stdout.toString();
  rmSync(directory, { recursive: true });
  return JSON.parse(dom.match(/<body>(.*)<\/body>/s)![1]!) as ReadonlyArray<
    ReturnType<typeof predict>
  >;
};

test.skipIf(chrome === undefined)(
  "Chrome canvas widths and ink boxes at 100px are what the faces predict",
  () => {
    const measured = measure(chrome!);
    weights
      .flatMap((weight) => strings.map((text) => predict(text, weight)))
      .forEach((predicted, i) => {
        const canvas = measured[i]!;
        expect(Math.abs(canvas.width - predicted.width)).toBeLessThanOrEqual(
          0.01,
        );
        expect(canvas.left).toBeLessThanOrEqual(predicted.left + 0.01);
        expect(canvas.right).toBeLessThanOrEqual(predicted.right + 0.01);
        expect(canvas.ascent).toBeLessThanOrEqual(predicted.ascent + 0.01);
        expect(canvas.descent).toBeLessThanOrEqual(predicted.descent + 0.01);
      });
  },
);
