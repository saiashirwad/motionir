import { Layer } from "effect";
import { Command } from "effect/cli";
import { emit } from "./emit.ts";
import { frame, sheet } from "./frame.ts";
import { prove } from "./prove.ts";
import { Prover } from "./Prover.ts";
import { Renderer } from "./Renderer.ts";
import { SceneLoader } from "./SceneLoader.ts";

export const cli = Command.make("motionir").pipe(
  Command.withDescription(
    "Prove, look at and compile motionir scenes. Write a scene, prove it, render the frames that matter, fix, repeat.",
  ),
  Command.withSubcommands([prove, frame, sheet, emit]),
);

export const layer = Layer.mergeAll(
  SceneLoader.layer,
  Prover.layer,
  Renderer.layerChrome,
);
