import { emit as emitLottie } from "@motionir/lottie";
import { SceneLoader } from "@motionir/effect";
import { emit as emitSvg, type SvgFont } from "@motionir/svg";
import { Console, Effect, Option, Path } from "effect";
import { Command, Flag } from "effect/cli";
import type { Scene } from "motionir";
import type { EmitOptions } from "motionir/target";
import { EmitError, FileError } from "./errors.ts";
import { fontFaces, fontsOf } from "./fonts.ts";
import { event, file, json, out, param, scene, stateOf } from "./input.ts";
import { EmitOutput, print, reporting, save } from "./output.ts";

const targets = {
  svg: {
    extension: "svg",
    emit: (
      scene: Scene,
      name: string,
      options: EmitOptions,
      fonts: ReadonlyArray<SvgFont>,
    ) => {
      const { output, report } = emitSvg(scene, {
        ...options,
        fonts,
        title: name,
        idPrefix: name,
        repeatCount: "indefinite",
      });
      return { text: output, report };
    },
    preview: (name: string) => `<img src="./${name}.svg" />`,
  },
  lottie: {
    extension: "json",
    emit: (scene: Scene, name: string, options: EmitOptions) => {
      const { output, report } = emitLottie(scene, { ...options, name });
      return { text: JSON.stringify(output), report };
    },
    preview: (name: string) => `<div data-lottie="./${name}.json"></div>`,
  },
};

const previewOf = (
  name: string,
  [width, height]: Scene["ir"]["size"],
  fonts: ReadonlyArray<SvgFont>,
  figures: ReadonlyArray<string>,
) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${name}</title>
<style>
body { margin: 0; padding: 24px; display: flex; flex-wrap: wrap; gap: 24px; background: #09090b; }
img, div { width: ${width}px; height: ${height}px; background: #000; border-radius: 8px; }
${fontFaces(fonts)}
</style>
<script src="https://unpkg.com/lottie-web@5.12.2/build/player/lottie_svg.min.js"></script>
</head>
<body>
${figures.join("\n")}
<script type="module">
await Promise.all([...document.fonts].map((face) => face.load()));
for (const container of document.querySelectorAll("[data-lottie]"))
  lottie.loadAnimation({ container, renderer: "svg", loop: true, autoplay: true, path: container.dataset.lottie });
</script>
</body>
</html>
`;

export const emit = Command.make(
  "emit",
  {
    file,
    scene,
    json,
    target: Flag.Literals("target", ["svg", "lottie"]).pipe(
      Flag.withAlias("t"),
      Flag.withDescription("Target to compile to; repeatable, both by default"),
      Flag.atLeast(0),
    ),
    param,
    event,
    fps: Flag.Int("fps").pipe(
      Flag.withDescription("Frame rate for baked samples"),
      Flag.withDefault(60),
    ),
    strict: Flag.Boolean("strict").pipe(
      Flag.withDescription("Fail when a target would drop a feature"),
      Flag.withDefault(false),
    ),
    preview: Flag.Boolean("preview").pipe(
      Flag.withDescription(
        "Also write index.html, which plays the outputs side by side",
      ),
      Flag.withDefault(false),
    ),
    out,
  },
  Effect.fn(
    function* (input) {
      const loader = yield* SceneLoader;
      const path = yield* Path.Path;
      const loaded = yield* loader.load(input.file, input.scene);
      const { scene, name } = loaded;
      const state = yield* stateOf(scene.ir, input);
      const directory = Option.getOrElse(input.out, () =>
        path.join("out", path.parse(loaded.file).name),
      );
      const chosen =
        input.target.length > 0 ? input.target : (["svg", "lottie"] as const);
      const fonts = yield* Effect.mapError(
        fontsOf(scene.ir),
        ({ message }) => new FileError({ path: "motionir/fonts", message }),
      );
      const outputs = yield* Effect.forEach(
        chosen,
        Effect.fn(function* (target) {
          const { extension, emit } = targets[target];
          const { text, report } = emit(
            scene,
            name,
            { ...state, fps: input.fps },
            fonts,
          );
          const dropped = report.notes.filter(
            ({ handling }) => handling === "dropped",
          );
          if (input.strict && !report.ok)
            return yield* new EmitError({
              target,
              message: `${target} dropped ${dropped.length} feature${dropped.length === 1 ? "" : "s"}: ${dropped
                .map(
                  ({ layer, feature, detail }) =>
                    `${layer === undefined ? "" : `${layer}: `}${feature} (${detail})`,
                )
                .join("; ")}`,
            });
          const written = path.join(directory, `${name}.${extension}`);
          yield* save(written, `${text}\n`);
          return { path: written, report };
        }),
      );
      if (input.preview)
        yield* save(
          path.join(directory, "index.html"),
          previewOf(
            name,
            scene.ir.size,
            fonts,
            chosen.map((target) => targets[target].preview(name)),
          ),
        );
      yield* input.json
        ? print(EmitOutput)({
            ok: outputs.every(({ report }) => report.ok),
            file: loaded.file,
            scene: name,
            outputs,
          })
        : Console.log(
            outputs
              .flatMap(({ path: written, report: { counts, notes } }) => [
                `${written}  ${counts.baked} baked, ${counts.approximated} approximated, ${counts.dropped} dropped`,
                ...notes
                  .filter(
                    ({ handling }) =>
                      handling === "approximated" || handling === "dropped",
                  )
                  .map(
                    (note) =>
                      `    ${note.handling}  ${note.layer ?? "scene"} ${note.feature}: ${note.detail}`,
                  ),
              ])
              .join("\n"),
          );
    },
    (effect, input) => reporting(input.json)(effect),
  ),
).pipe(
  Command.withShortDescription("Compile the scene to SVG and Lottie"),
  Command.withDescription(
    "Compile the scene to SVG and Lottie, and report what each target drew natively, baked, approximated or dropped.",
  ),
  Command.withExamples([
    {
      command: "motionir emit examples/request-flow.ts",
      description: "Write out/request-flow/requestFlow.svg and .json",
    },
    {
      command:
        "motionir emit examples/request-flow.ts --target lottie --param theme=light --strict --json",
      description:
        "Lottie only, from another state, failing on dropped features",
    },
  ]),
);
