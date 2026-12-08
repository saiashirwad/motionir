import {
  Config,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { SvgFont } from "@motionir/svg";
import { RenderError } from "./errors.ts";
import { fontFaces, fontsOf } from "./fonts.ts";
import type { Sheet } from "./sheet.ts";

const browsers = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

const pageEntry = new URL("./page.ts", import.meta.url).pathname;

const documentOf = (
  sheet: Sheet,
  fonts: ReadonlyArray<SvgFont>,
  script: string,
) => `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
html, body { margin: 0; background: transparent; } canvas { display: block; }
${fontFaces(fonts)}
</style>
</head>
<body>
<canvas></canvas>
<script type="application/json" id="sheet">${JSON.stringify(sheet).replaceAll("<", "\\u003c")}</script>
<script type="module">${script}</script>
</body>
</html>
`;

export class Renderer extends Context.Service<
  Renderer,
  {
    render(sheet: Sheet): Effect.Effect<Uint8Array, RenderError>;
  }
>()("@motionir/cli/Renderer") {
  static readonly layerChrome = Layer.effect(
    Renderer,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

      const browser = yield* Effect.cached(
        Effect.gen(function* () {
          const configured = yield* Config.option(
            Config.String("MOTIONIR_CHROME"),
          );
          if (Option.isSome(configured)) return configured.value;
          for (const candidate of browsers)
            if (yield* fs.exists(candidate)) return candidate;
          return yield* new RenderError({
            message:
              "no Chrome or Chromium found; set MOTIONIR_CHROME to its binary",
          });
        }),
      );

      const script = yield* Effect.cached(
        Effect.tryPromise({
          try: async () => {
            const built = await Bun.build({
              entrypoints: [pageEntry],
              target: "browser",
              minify: true,
            });
            return await built.outputs[0]!.text();
          },
          catch: (cause) =>
            new RenderError({ message: `page bundle failed: ${cause}` }),
        }),
      );

      const render = Effect.fn("Renderer.render")(
        function* (sheet: Sheet) {
          const binary = yield* browser;
          const directory = yield* fs.makeTempDirectoryScoped({
            prefix: "motionir-",
          });
          const page = path.join(directory, "page.html");
          const png = path.join(directory, "frame.png");
          yield* fs.writeFileString(
            page,
            documentOf(sheet, yield* fontsOf(sheet.ir), yield* script),
          );
          const [width, height] = sheet.size;
          const log = yield* spawner.string(
            ChildProcess.make(binary, [
              "--headless=new",
              "--disable-gpu",
              "--hide-scrollbars",
              "--virtual-time-budget=10000",
              "--default-background-color=00000000",
              `--force-device-scale-factor=${sheet.scale}`,
              `--window-size=${Math.ceil(width)},${Math.ceil(height)}`,
              `--screenshot=${png}`,
              `file://${page}`,
            ]),
            { includeStderr: true },
          );
          if (!(yield* fs.exists(png)))
            return yield* new RenderError({
              message: `${binary} wrote no screenshot: ${log.trim()}`,
            });
          return yield* fs.readFile(png);
        },
        Effect.scoped,
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.catchTags({
          PlatformError: (cause) =>
            Effect.fail(new RenderError({ message: cause.message })),
          ConfigError: (cause) =>
            Effect.fail(new RenderError({ message: cause.message })),
        }),
      );

      return Renderer.of({ render });
    }),
  );
}
