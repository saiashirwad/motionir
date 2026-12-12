import { Checker, SceneLoader } from "@motionir/effect";
import { Layer } from "effect";
import { Command } from "effect/cli";
import { diff } from "./diff.ts";
import { emit } from "./emit.ts";
import { frame, sheet } from "./frame.ts";
import { Git } from "./Git.ts";
import { checkCommand } from "./check.ts";
import { Renderer } from "./Renderer.ts";

export const cli = Command.make("motionir").pipe(
  Command.withDescription(
    "Check scene states, inspect individual frames and export motion graphics.",
  ),
  Command.withSubcommands([checkCommand, frame, sheet, emit, diff]),
);

export const layer = Layer.mergeAll(
  SceneLoader.layer,
  Checker.layer,
  Renderer.layerChrome,
  Git.layer,
);
