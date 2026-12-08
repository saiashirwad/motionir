import { Console, Duration, Effect, Option, Path, Stream } from "effect";
import { Command, Flag } from "effect/cli";
import { InputError } from "./errors.ts";
import {
  budget,
  event,
  file,
  json,
  out,
  param,
  scene,
  stateOf,
} from "./input.ts";
import { FrameOutput, print, reporting, save } from "./output.ts";
import { Prover } from "./Prover.ts";
import { Renderer } from "./Renderer.ts";
import { SceneLoader, type LoadedScene } from "./SceneLoader.ts";
import {
  counterexamples,
  moments,
  overview,
  sheetOf,
  type Cell,
} from "./sheet.ts";

const scale = Flag.Int("scale").pipe(
  Flag.withDescription("Pixels per scene unit"),
);

const columns = Flag.Int("columns").pipe(
  Flag.withDescription("Frames per row when there are several"),
  Flag.withDefault(4),
);

const shoot = Effect.fn("shoot")(function* (
  loaded: LoadedScene,
  cells: ReadonlyArray<Cell>,
  input: {
    readonly out: Option.Option<string>;
    readonly scale: number;
    readonly columns: number;
    readonly json: boolean;
  },
  name: string,
) {
  const renderer = yield* Renderer;
  const path = yield* Path.Path;
  const sheet = sheetOf(loaded.scene.ir, cells, input);
  const target = Option.getOrElse(input.out, () =>
    path.join("out", path.parse(loaded.file).name, `${name}.png`),
  );
  yield* save(target, yield* renderer.render(sheet));
  yield* input.json
    ? print(FrameOutput)({
        ok: true,
        file: loaded.file,
        scene: loaded.name,
        out: target,
        scale: sheet.scale,
        size: sheet.size,
        cells: sheet.cells,
      })
    : Console.log(
        [
          `${target}  ${sheet.size.map((side) => side * sheet.scale).join("×")} px`,
          ...(sheet.cells.length > 1
            ? sheet.cells.map((cell) => `  ${cell.label}`)
            : []),
        ].join("\n"),
      );
});

export const frame = Command.make(
  "frame",
  {
    file,
    scene,
    json,
    at: Flag.Finite("at").pipe(
      Flag.withDescription(
        "Time in seconds; repeat it for a strip of several moments",
      ),
      Flag.atLeast(0),
    ),
    param,
    event,
    check: Flag.Int("check").pipe(
      Flag.withDescription(
        "Draw the counterexample of this failing check, by its number in prove, with its layers outlined",
      ),
      Flag.optional,
    ),
    mark: Flag.String("mark").pipe(
      Flag.withDescription("Outline this layer's bounds; repeatable"),
      Flag.atLeast(0),
    ),
    budget,
    out,
    scale: Flag.withDefault(scale, 2),
    columns,
  },
  Effect.fn(
    function* (input) {
      const loader = yield* SceneLoader;
      const prover = yield* Prover;
      const loaded = yield* loader.load(input.file, input.scene);
      const { ir } = loaded.scene;
      const stray = input.mark.find((id) => !Object.hasOwn(ir.layers, id));
      if (stray !== undefined)
        return yield* new InputError({
          message: `no layer named ${stray}; the layers are ${Object.keys(ir.layers).join(", ")}`,
        });
      const cells = yield* Option.match(input.check, {
        onNone: () =>
          Effect.map(stateOf(ir, input), (state) =>
            moments(state, input.at.length > 0 ? input.at : [0], input.mark),
          ),
        onSome: Effect.fn(function* (index) {
          const [timed] = yield* Stream.runCollect(
            prover.outcomes(
              loaded.scene,
              loaded.checks.slice(index - 1, index),
              Duration.seconds(input.budget),
            ),
          );
          const outcome = timed?.outcome;
          if (outcome?.status !== "fail")
            return yield* new InputError({
              message:
                outcome === undefined
                  ? `no check ${index}; ${loaded.file} has ${loaded.checks.length}`
                  : `check ${index} is ${outcome.status}: it has no counterexample to draw`,
            });
          const { trace } = outcome.counterexample;
          return moments(trace, input.at.length > 0 ? input.at : [trace.time], [
            ...outcome.layers,
            ...input.mark,
          ]);
        }),
      });
      yield* shoot(loaded, cells, input, "frame");
    },
    (effect, input) => reporting(input.json)(effect),
  ),
).pipe(
  Command.withShortDescription("Render moments of the scene to a PNG"),
  Command.withDescription(
    "Render the scene to a PNG at one moment, or several moments side by side, with any params and events applied.",
  ),
  Command.withExamples([
    {
      command:
        "motionir frame examples/lamp.ts --at 1.2 --param brightness=10 --event power=off@1",
      description: "One frame, 0.2 s into switching off at low brightness",
    },
    {
      command:
        "motionir frame examples/lamp.ts --at 0 --at 0.5 --at 1 -o strip.png",
      description: "Three moments in one image",
    },
    {
      command: "motionir frame examples/bug-toast-overlap.ts --check 1",
      description:
        "The moment check 1 fails, with the layers at fault outlined",
    },
  ]),
);

export const sheet = Command.make(
  "sheet",
  {
    file,
    scene,
    json,
    moments: Flag.Int("moments").pipe(
      Flag.withDescription("How many moments of the untouched scene to show"),
      Flag.withDefault(4),
    ),
    budget,
    out,
    scale: Flag.withDefault(scale, 1),
    columns,
  },
  Effect.fn(
    function* (input) {
      const loader = yield* SceneLoader;
      const prover = yield* Prover;
      const loaded = yield* loader.load(input.file, input.scene);
      const timed = yield* Stream.runCollect(
        prover.outcomes(
          loaded.scene,
          loaded.checks,
          Duration.seconds(input.budget),
        ),
      );
      yield* shoot(
        loaded,
        [
          ...overview(loaded.scene.ir, input.moments),
          ...counterexamples(timed.map(({ outcome }) => outcome)),
        ],
        input,
        "sheet",
      );
    },
    (effect, input) => reporting(input.json)(effect),
  ),
).pipe(
  Command.withShortDescription(
    "Render an overview: states, moments and counterexamples",
  ),
  Command.withDescription(
    "Render a contact sheet: the scene over time, each other value of every param, and the counterexample of every failing check with its layers outlined.",
  ),
  Command.withExamples([
    {
      command: "motionir sheet examples/bug-toast-overlap.ts --json",
      description: "One image to look at, and what each cell shows as JSON",
    },
  ]),
);
