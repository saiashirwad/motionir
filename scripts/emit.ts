import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import type { Scene } from "motionir";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";

const isScene = (value: unknown): value is Scene =>
  typeof value === "object" &&
  value !== null &&
  "ir" in value &&
  "refs" in value &&
  "sources" in value;

const card = (name: string, scene: Scene, lottie: string) => {
  const [width, height] = scene.ir.size;
  return `<section>
  <h2>${name}</h2>
  <div class="pair">
    <figure><img src="./${name}.svg" width="${width}" height="${height}" /><figcaption>SVG</figcaption></figure>
    <figure><div class="lottie" style="width:${width}px;height:${height}px" data-animation='${lottie.replaceAll("'", "&#39;")}'></div><figcaption>Lottie</figcaption></figure>
  </div>
</section>`;
};

const page = (title: string, cards: ReadonlyArray<string>) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
body { margin: 0; padding: 24px; background: #09090b; color: #f4f4f5; font-family: system-ui, sans-serif; }
h2 { font-size: 15px; font-weight: 600; }
.pair { display: flex; flex-wrap: wrap; gap: 24px; }
figure { margin: 0; }
figcaption { margin-top: 6px; color: #a1a1aa; font-size: 12px; }
img, .lottie { display: block; background: #000; border-radius: 8px; }
</style>
<script src="https://unpkg.com/lottie-web@5.12.2/build/player/lottie_svg.min.js"></script>
</head>
<body>
${cards.join("\n")}
<script>
for (const el of document.querySelectorAll(".lottie"))
  lottie.loadAnimation({ container: el, renderer: "svg", loop: true, autoplay: true, animationData: JSON.parse(el.dataset.animation) });
</script>
</body>
</html>
`;

const paths = Bun.argv.slice(2);
if (paths.length === 0)
  throw new Error("usage: bun run emit <scene-file.ts>...");

for (const path of paths) {
  const module: Record<string, unknown> = await import(resolve(path));
  const scenes = Object.entries(module).filter(
    (entry): entry is [string, Scene] => isScene(entry[1]),
  );
  if (scenes.length === 0) throw new Error(`${path} exports no scenes`);

  const outDir = join(
    import.meta.dir,
    "..",
    "out",
    basename(path, extname(path)),
  );
  mkdirSync(outDir, { recursive: true });

  const cards = scenes.map(([name, scene]) => {
    const svg = emitSvg(scene, {
      title: name,
      idPrefix: name,
      repeatCount: "indefinite",
    });
    const lottie = emitLottie(scene, { name, fps: 60 });
    const lottieJson = JSON.stringify(lottie.output);
    writeFileSync(join(outDir, `${name}.svg`), `${svg.output}\n`);
    writeFileSync(join(outDir, `${name}.json`), `${lottieJson}\n`);
    for (const [target, report] of [
      ["svg", svg.report],
      ["lottie", lottie.report],
    ] as const) {
      const { baked, approximated, dropped } = report.counts;
      console.log(
        `${name} ${target}: ok=${report.ok} baked=${baked} approx=${approximated} dropped=${dropped}`,
      );
      for (const note of report.notes)
        if (note.handling !== "native" && note.handling !== "baked")
          console.log(
            `  [${note.handling}] ${note.layer ?? "scene"} ${note.feature}: ${note.detail}`,
          );
    }
    return card(name, scene, lottieJson);
  });

  const index = join(outDir, "index.html");
  writeFileSync(index, page(basename(path), cards));
  console.log(`preview: ${relative(process.cwd(), index)}`);
}
