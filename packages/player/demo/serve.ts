#!/usr/bin/env bun
import { BunServices } from "@effect/platform-bun";
import { SceneLoader } from "@motionir/effect";
import { serializeScene } from "@motionir/player/serialize";
import { Effect, Layer, ManagedRuntime, Option } from "effect";
import { existsSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import index from "./index.html";

const root = resolve(import.meta.dir, "../../..");
const examplesDir = join(root, "examples");
const fontsDir = join(root, "packages", "motionir", "fonts");

const exampleNames = () =>
  readdirSync(examplesDir)
    .filter((file) => file.endsWith(".ts"))
    .map((file) => file.slice(0, -3))
    .sort();

const requestedArg = Bun.argv[2];
const available = exampleNames();
const customFile =
  requestedArg !== undefined && existsSync(resolve(requestedArg))
    ? resolve(requestedArg)
    : undefined;
const initialName =
  customFile !== undefined
    ? basename(customFile, ".ts")
    : requestedArg !== undefined && available.includes(requestedArg)
      ? requestedArg
      : (available.find((name) => name === "submit-button") ?? available[0]!);

const catalogNames =
  customFile !== undefined && !available.includes(initialName)
    ? [initialName, ...available]
    : available;

const runtime = ManagedRuntime.make(
  SceneLoader.layer.pipe(Layer.provide(BunServices.layer)),
);

const loadSerialized = Effect.fn("loadSerialized")(function* (name: string) {
  const target =
    customFile !== undefined && name === initialName
      ? customFile
      : join(examplesDir, `${name}.ts`);
  const loaded = yield* (yield* SceneLoader).load(target, Option.none());
  return serializeScene(loaded.scene, {
    fontUrl: (_family, _weight, file) => `/fonts/${file}`,
  });
});

const server = Bun.serve({
  port: Number(Bun.env.PORT ?? 4322),
  development: true,
  routes: {
    "/api/examples": () =>
      Response.json({ examples: catalogNames, initial: initialName }),
    "/api/scene/:name": async (request) => {
      const { name } = request.params;
      if (!catalogNames.includes(name)) {
        return Response.json(
          { error: `no example named ${name}` },
          { status: 404 },
        );
      }
      return Response.json(await runtime.runPromise(loadSerialized(name)));
    },
    "/fonts/:file": (request) => {
      const file = basename(request.params.file);
      const target = join(fontsDir, file);
      if (!file.endsWith(".ttf") || !existsSync(target)) {
        return new Response("not found", { status: 404 });
      }
      return new Response(Bun.file(target), {
        headers: { "content-type": "font/ttf" },
      });
    },
    "/*": index,
  },
});

console.log(`player demo (${initialName}): ${server.url}`);
