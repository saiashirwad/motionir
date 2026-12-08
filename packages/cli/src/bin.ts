#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { Command } from "effect/cli";
import manifest from "../package.json" with { type: "json" };
import { cli, layer } from "./cli.ts";

cli.pipe(
  Command.run({ version: manifest.version }),
  Effect.provide(Layer.provideMerge(layer, BunServices.layer)),
  BunRuntime.runMain,
);
