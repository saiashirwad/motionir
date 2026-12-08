import { BunServices } from "@effect/platform-bun";
import { Prover, SceneLoader } from "@motionir/effect";
import { Effect, Layer, ManagedRuntime, Option, Schema, Stream } from "effect";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import index from "./index.html";
import { Loaded, loadedOf } from "./load.ts";

const examplesDir = join(import.meta.dir, "..", "examples");

const examples = () =>
  readdirSync(examplesDir)
    .filter((file) => file.endsWith(".ts"))
    .map((file) => file.slice(0, -3))
    .sort();

const runtime = ManagedRuntime.make(
  Layer.mergeAll(SceneLoader.layer, Prover.layer).pipe(
    Layer.provide(BunServices.layer),
  ),
);

const example = Effect.fn("example")(function* (name: string) {
  const loaded = yield* (yield* SceneLoader).load(
    join(examplesDir, `${name}.ts`),
    Option.none(),
  );
  const timed = yield* Stream.runCollect(
    (yield* Prover).outcomes(loaded.scene, loaded.checks, "10 seconds"),
  );
  return Schema.encodeSync(Loaded)(
    loadedOf(
      name,
      loaded,
      timed.map(({ outcome }) => outcome),
    ),
  );
});

const server = Bun.serve({
  port: Number(Bun.env.PORT ?? 4321),
  development: true,
  routes: {
    "/api/examples": () => Response.json(examples()),
    "/api/examples/:name": async (request) => {
      const { name } = request.params;
      if (!examples().includes(name))
        return Response.json(
          { error: `no example named ${name}` },
          { status: 404 },
        );
      return Response.json(await runtime.runPromise(example(name)));
    },
    "/*": index,
  },
});

console.log(`workbench: ${server.url}`);
