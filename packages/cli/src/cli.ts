import { Prover, SceneLoader } from "@motionir/effect";
import { Layer } from "effect";
import { Command } from "effect/cli";
import { diff } from "./diff.ts";
import { emit } from "./emit.ts";
import { frame, sheet } from "./frame.ts";
import { Git } from "./Git.ts";
import { prove } from "./prove.ts";
import { Renderer } from "./Renderer.ts";

export const cli = Command.make("motionir").pipe(
  Command.withDescription(
    "Prove, look at and compile motionir scenes. Write a scene, prove it, render the frames that matter, fix, repeat.",
  ),
  Command.withSubcommands([prove, frame, sheet, emit, diff]),
);

export const layer = Layer.mergeAll(
  SceneLoader.layer,
  Prover.layer,
  Renderer.layerChrome,
  Git.layer,
);
