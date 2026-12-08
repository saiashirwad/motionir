import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inter, notoSansJP } from "../../packages/motionir/src/fonts.ts";

export const chrome = [
  process.env.MOTIONIR_CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((path) => path !== undefined && existsSync(path));
if (chrome === undefined)
  console.warn(
    "no Chrome found: set MOTIONIR_CHROME to check text against a browser",
  );

const faces = [...inter, ...notoSansJP].map(({ family, weight }) => [
  family,
  import.meta.resolve(
    `../../packages/motionir/fonts/${family.replaceAll(" ", "")}-${weight}.ttf`,
  ),
  weight,
]);

export function measured<T>(body: string): T {
  const directory = mkdtempSync(join(tmpdir(), "motionir-chrome-"));
  const page = join(directory, "page.html");
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><script type="module">
for (const [family, source, weight] of ${JSON.stringify(faces)})
  document.fonts.add(await new FontFace(family, \`url(\${source})\`, { weight: String(weight) }).load());
const context = document.createElement("canvas").getContext("2d");
context.fontKerning = "none";
context.textRendering = "optimizeSpeed";
context.textBaseline = "alphabetic";
${body}
</script><body></body>`,
  );
  const dom = Bun.spawnSync([
    chrome!,
    "--headless=new",
    "--disable-gpu",
    "--allow-file-access-from-files",
    "--virtual-time-budget=10000",
    "--dump-dom",
    `file://${page}`,
  ]).stdout.toString();
  rmSync(directory, { recursive: true });
  return JSON.parse(dom.match(/<body>(.*)<\/body>/s)![1]!);
}
