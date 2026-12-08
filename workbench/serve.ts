import { Schema } from "effect";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import index from "./index.html";
import { Loaded, loadedOf } from "./load.ts";

const examplesDir = join(import.meta.dir, "..", "examples");

const examples = () =>
  readdirSync(examplesDir)
    .filter((file) => file.endsWith(".ts"))
    .map((file) => file.slice(0, -3))
    .sort();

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
      const path = join(examplesDir, `${name}.ts`);
      const module = await import(`${path}?v=${statSync(path).mtimeMs}`);
      return Response.json(Schema.encodeSync(Loaded)(loadedOf(name, module)));
    },
    "/*": index,
  },
});

console.log(`workbench: ${server.url}`);
