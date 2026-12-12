import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { sceneModule } from "@motionir/effect/schema";
import {
  measureText,
  scene,
  SceneError,
  type Anchor,
  type SceneOptions,
} from "motionir";
import { facesOf, inter, notoSansJP } from "motionir/fonts";
import { at } from "motionir/query";
import { chrome, measured } from "./support/chrome.ts";

const boxOf = (
  content: string,
  props: { readonly anchor?: Anchor; readonly weight?: number } = {},
  options: Partial<SceneOptions> = {},
) => {
  const { ir } = scene({ size: [10, 10], ...options }, (s) => {
    s.text("t", { content, fontSize: 16, ...props });
  });
  return at(ir, 0).bounds("t")!;
};

test("a box is the summed advances by the line box, centred on the layer", () => {
  expect(boxOf("A A")).toEqual({
    min: [-13.2890625, -9.6796875],
    max: [13.2890625, 9.6796875],
  });
});

test("the anchor fixes the start, middle or end of the advances", () => {
  for (const content of ["A", "A A", "AAAA"]) {
    const start = boxOf(content, { anchor: "start" });
    const middle = boxOf(content);
    const end = boxOf(content, { anchor: "end" });
    expect(start.min[0]).toBe(0);
    expect(middle.min[0]).toBe(-middle.max[0]);
    expect(end.max[0]).toBe(0);
    expect(start.max[0]).toBe(-end.min[0]);
  }
});

test("ink that leaves its advance or the line widens the box", () => {
  expect(boxOf("j", { anchor: "start" }).min[0]).toBe((-26 * 16) / 2048);
  expect(boxOf("Ǻ").min[1]).toBeLessThan(boxOf("A").min[1]);
});

test("a weight uses the face CSS font matching would pick", () => {
  expect(boxOf("Wide", { weight: 450 })).toEqual(
    boxOf("Wide", { weight: 500 }),
  );
  expect(boxOf("Wide", { weight: 800 })).toEqual(
    boxOf("Wide", { weight: 700 }),
  );
  expect(boxOf("Wide", { weight: 700 })).not.toEqual(boxOf("Wide"));
});

test("a code point falls back to the first face of the stack that has it", () => {
  const fonts = [...inter, ...notoSansJP];
  const mixed = boxOf("A分析", { anchor: "start" }, { fonts });
  expect(mixed.max[0]).toBe((1413 * 16) / 2048 + 32);
  expect(mixed.min[1]).toBe(5.8203125 - 1.16 * 16);
  expect(mixed.max[1]).toBe(5.8203125 + 0.288 * 16);
});

test("content with no glyph in the stack fails the build", () => {
  expect(() => boxOf("A分")).toThrow(
    new SceneError([
      { path: "layers.t", message: 'Inter has no glyph for "分"' },
    ]),
  );
});

test("a scene draws with the faces its glyphs fall back to", () => {
  const fonts = [...inter, ...notoSansJP];
  const { ir } = scene({ size: [10, 10], fonts }, (s) => {
    s.text("latin", { content: "Pro plan", weight: 600 });
    s.text("mixed", { content: "¥1,800 / 月", weight: 600 });
  });
  expect(
    facesOf(ir, fonts).map(({ family, weight }) => [family, weight]),
  ).toEqual([
    ["Inter", 600],
    ["Noto Sans JP", 700],
  ]);
});

test("measureText matches scene text bounds and baseline", () => {
  const fonts = [...inter, ...notoSansJP];
  const styles = [
    { content: "Gateway" },
    { content: "Request Pipeline", fontSize: 20, weight: 700 },
    { content: "j", anchor: "start" as const },
    { content: "Wide", anchor: "end" as const, weight: 600 },
    { content: "ゲートウェイ", fontSize: 14, weight: 600, fonts },
    { content: "" },
  ];
  for (const { content, ...style } of styles) {
    const measured = measureText(content, style);
    const { fonts: customFonts, ...textStyle } = style;
    const { ir } = scene(
      { size: [10, 10], ...(customFonts ? { fonts: customFonts } : {}) },
      (s) => {
        s.text("t", { content, ...textStyle });
      },
    );
    const layer = ir.layers.t!;
    expect(layer.kind).toBe("text");
    if (layer.kind !== "text") continue;
    const expectedBox = at(ir, 0).bounds("t")!;
    expect(measured.box).toEqual(expectedBox);
    expect(measured.width).toBe(expectedBox.max[0] - expectedBox.min[0]);
    expect(measured.height).toBe(expectedBox.max[1] - expectedBox.min[1]);
    expect(measured.baseline).toBe(layer.baseline);
  }
});

test("measureText throws SceneError on invalid style or uncovered glyphs", () => {
  expect(() => measureText("A", { fonts: [] })).toThrow(
    new SceneError([
      {
        path: "measureText.fonts",
        message: "measureText requires at least one font",
      },
    ]),
  );
  expect(() => measureText("A", { fontSize: 0 })).toThrow(
    new SceneError([
      {
        path: "measureText.fontSize",
        message: "fontSize must be a positive finite number",
      },
    ]),
  );
  expect(() => measureText("A", { weight: -100 })).toThrow(
    new SceneError([
      {
        path: "measureText.weight",
        message: "weight must be a positive finite number",
      },
    ]),
  );
  expect(() => measureText("A分")).toThrow(
    new SceneError([
      {
        path: "measureText.content",
        message: 'Inter has no glyph for "分"',
      },
    ]),
  );
});

const examples = join(import.meta.dir, "..", "examples");
const texts = (
  await Promise.all(
    readdirSync(examples).map(async (file) =>
      Object.values(sceneModule(await import(join(examples, file)))),
    ),
  )
).flatMap((scenes) =>
  scenes.flatMap(({ ir }) =>
    Object.values(ir.layers).flatMap((layer) =>
      layer.kind === "text"
        ? Object.entries(layer.metrics).map(([content, box]) => ({
            ...layer,
            metrics: {},
            content,
            box,
          }))
        : [],
    ),
  ),
);

test.skipIf(chrome === undefined)(
  "Chrome draws every example string inside its metrics box",
  async () => {
    const drawn = await measured<
      ReadonlyArray<{
        readonly min: readonly [number, number];
        readonly max: readonly [number, number];
        readonly advance: number;
      }>
    >(`
const align = { start: "left", middle: "center", end: "right" };
const zoom = 100;
document.body.textContent = JSON.stringify(
  ${JSON.stringify(texts)}.map(({ font, fontSize, weight, anchor, baseline, content }) => {
    context.font = \`\${weight} \${fontSize * zoom}px \${font}\`;
    context.textAlign = align[anchor];
    const m = context.measureText(content);
    return {
      min: [-m.actualBoundingBoxLeft / zoom, baseline - m.actualBoundingBoxAscent / zoom],
      max: [m.actualBoundingBoxRight / zoom, baseline + m.actualBoundingBoxDescent / zoom],
      advance: m.width / zoom,
    };
  }),
);`);
    expect(drawn).toHaveLength(texts.length);
    texts.forEach(({ box, anchor }, i) => {
      const { min, max, advance } = drawn[i]!;
      const lead = { start: 0, middle: 0.5, end: 1 }[anchor];
      for (const axis of [0, 1] as const) {
        expect(min[axis]).toBeGreaterThanOrEqual(box.min[axis] - 0.01);
        expect(max[axis]).toBeLessThanOrEqual(box.max[axis] + 0.01);
      }
      expect(-lead * advance).toBeGreaterThanOrEqual(box.min[0] - 0.01);
      expect((1 - lead) * advance).toBeLessThanOrEqual(box.max[0] + 0.01);
    });
  },
  60_000,
);
