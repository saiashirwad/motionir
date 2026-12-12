#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun";
import { cli, Git, Renderer } from "@motionir/cli";
import { Checker, SceneLoader } from "@motionir/effect";
import { Effect, Layer, Stream } from "effect";
import { Command } from "effect/cli";

const blockedSubcommands = new Set(["check", "diff"]);

export function findBlockedArg(
  argv: ReadonlyArray<string>,
): string | undefined {
  let subcommand: string | undefined;
  for (const arg of argv) {
    if (arg === "--check" || arg.startsWith("--check=")) {
      return "--check";
    }
    if (subcommand === undefined && !arg.startsWith("-")) {
      subcommand = arg;
      if (blockedSubcommands.has(subcommand)) {
        return subcommand;
      }
    }
  }
  return undefined;
}

const baselineCliLayer = Layer.mergeAll(
  SceneLoader.layer,
  Layer.succeed(
    Checker,
    Checker.of({
      outcomes: () => Stream.empty,
    }),
  ),
  Renderer.layerChrome,
  Git.layer,
);

if (import.meta.main) {
  const blocked = findBlockedArg(process.argv.slice(2));
  if (blocked !== undefined) {
    process.stderr.write(
      `motionir: "${blocked}" is not available in this workspace\n`,
    );
    process.exit(1);
  }
  cli.pipe(
    Command.run({ version: "0.1.0" }),
    Effect.provide(Layer.provideMerge(baselineCliLayer, BunServices.layer)),
    BunRuntime.runMain,
  );
}
