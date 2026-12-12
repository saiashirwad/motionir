#!/usr/bin/env bun
import { BunServices } from "@effect/platform-bun";
import { SceneLoader } from "@motionir/effect";
import { serializeScene } from "@motionir/player/serialize";
import {
  Console,
  Effect,
  FileSystem,
  Layer,
  ManagedRuntime,
  Option,
  Path,
} from "effect";
import index from "./index.html";

const runtime = ManagedRuntime.make(
  SceneLoader.layer.pipe(Layer.provideMerge(BunServices.layer)),
);

const setup = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dir, "../../..");
  const examplesDir = path.join(root, "examples");
  const fontsDir = path.join(root, "packages", "motionir", "fonts");

  const entries = yield* fs.readDirectory(examplesDir);
  const available = entries
    .filter((file) => file.endsWith(".ts"))
    .map((file) => file.slice(0, -3))
    .sort();

  const requestedArg = Bun.argv[2];
  const candidate =
    requestedArg === undefined ? undefined : path.resolve(requestedArg);
  const customFile =
    candidate !== undefined && (yield* fs.exists(candidate))
      ? candidate
      : undefined;
  let initialName: string;
  if (customFile !== undefined) initialName = path.basename(customFile, ".ts");
  else if (requestedArg !== undefined && available.includes(requestedArg))
    initialName = requestedArg;
  else
    initialName =
      available.find((name) => name === "request-flow") ?? available[0]!;
  const catalogNames =
    customFile !== undefined && !available.includes(initialName)
      ? [initialName, ...available]
      : available;

  return { examplesDir, fontsDir, customFile, initialName, catalogNames };
});

const { examplesDir, fontsDir, customFile, initialName, catalogNames } =
  await runtime.runPromise(setup);

const loadSerialized = Effect.fn("loadSerialized")(function* (name: string) {
  const path = yield* Path.Path;
  const target =
    customFile !== undefined && name === initialName
      ? customFile
      : path.join(examplesDir, `${name}.ts`);
  const loaded = yield* (yield* SceneLoader).load(target, Option.none());

  return serializeScene(loaded.scene, {
    fontUrl: (_family, _weight, file) => `/fonts/${file}`,
  });
});

const loadFont = Effect.fn("loadFont")(function* (requested: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.basename(requested);
  if (!file.endsWith(".ttf")) return Option.none<Uint8Array>();
  const target = path.join(fontsDir, file);
  if (!(yield* fs.exists(target))) return Option.none<Uint8Array>();
  return Option.some(yield* fs.readFile(target));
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
    "/fonts/:file": async (request) => {
      const bytes = await runtime.runPromise(loadFont(request.params.file));
      if (Option.isNone(bytes))
        return new Response("not found", { status: 404 });
      return new Response(new Uint8Array(bytes.value), {
        headers: { "content-type": "font/ttf" },
      });
    },
    "/*": index,
  },
});

await runtime.runPromise(
  Console.log(`player demo (${initialName}): ${server.url}`),
);
