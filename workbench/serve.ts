import { BunServices } from "@effect/platform-bun";
import { Checker, SceneLoader } from "@motionir/effect";
import {
  Console,
  Effect,
  FileSystem,
  Layer,
  ManagedRuntime,
  Option,
  Path,
  Schema,
  Stream,
} from "effect";
import index from "./index.html";
import { Loaded, loadedOf } from "./load.ts";

const runtime = ManagedRuntime.make(
  Layer.mergeAll(SceneLoader.layer, Checker.layer).pipe(
    Layer.provideMerge(BunServices.layer),
  ),
);

const listExamples = Effect.fn("listExamples")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const examplesDir = path.join(import.meta.dir, "..", "examples");
  const entries = yield* fs.readDirectory(examplesDir);

  return entries
    .filter((file) => file.endsWith(".ts"))
    .map((file) => file.slice(0, -3))
    .sort();
});

const cache = new Map<
  string,
  { stamp: string; value: (typeof Loaded)["Encoded"] }
>();

const example = Effect.fn("example")(function* (name: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const examplesDir = path.join(import.meta.dir, "..", "examples");
  const file = path.join(examplesDir, `${name}.ts`);
  const info = yield* fs.stat(file);
  const stamp = `${Option.getOrUndefined(info.mtime)?.getTime() ?? 0}:${info.size}`;
  const hit = cache.get(name);
  if (hit?.stamp === stamp) return hit.value;
  const loaded = yield* (yield* SceneLoader).load(file, Option.none());
  const timed = yield* Stream.runCollect(
    (yield* Checker).outcomes(loaded.scene, loaded.checks),
  );
  const value = Schema.encodeSync(Loaded)(
    loadedOf(
      name,
      loaded,
      timed.map(({ outcome }) => outcome),
    ),
  );
  cache.set(name, { stamp, value });
  return value;
});

const server = Bun.serve({
  port: Number(Bun.env.PORT ?? 4321),
  development: true,
  routes: {
    "/api/examples": async () =>
      Response.json(await runtime.runPromise(listExamples())),
    "/api/examples/:name": async (request) => {
      const { name } = request.params;
      const available = await runtime.runPromise(listExamples());
      if (!available.includes(name))
        return Response.json(
          { error: `no example named ${name}` },
          { status: 404 },
        );
      return Response.json(await runtime.runPromise(example(name)));
    },
    "/*": index,
  },
});

await runtime.runPromise(Console.log(`workbench: ${server.url}`));
