import type { Binding, Clock } from "./ir.ts";
import { irOf, type Capabilities, type SceneLike } from "./types.ts";

function drivers(binding: Binding<unknown>): ReadonlyArray<string> {
  switch (binding.kind) {
    case "const":
      return [];
    case "keyframes":
      return [binding.clock];
    case "match":
      return [
        ...Object.values(binding.cases),
        ...(binding.default === undefined ? [] : [binding.default]),
      ].flatMap(drivers);
  }
}

function chain(
  clocks: Readonly<Record<string, Clock>>,
  id: string,
): ReadonlyArray<string> {
  const out: string[] = [];
  for (
    let at: string | undefined = id;
    at !== undefined && !out.includes(at);
  ) {
    out.push(at);
    const clock: Clock | undefined = clocks[at];
    at =
      clock === undefined || clock.kind === "since" ? undefined : clock.parent;
  }
  return out;
}

export function capabilities(scene: SceneLike): Capabilities {
  const ir = irOf(scene);
  const used = Object.values(ir.bindings).flatMap((bindings) =>
    Object.values(bindings).flatMap((binding) =>
      drivers(binding as Binding<unknown>),
    ),
  );
  const chains = used.map((id) => chain(ir.clocks, id));
  const kinds = new Set(Object.values(ir.layers).map((layer) => layer.kind));
  return {
    animated: ir.duration > 0 && chains.some((ids) => ids.includes("time")),
    interactive: Object.keys(ir.params).length > 0,
    loops: chains.some((ids) =>
      ids.some((id) => ir.clocks[id]?.kind === "loop"),
    ),
    triggers: chains.some((ids) =>
      ids.some((id) => ir.clocks[id]?.kind === "since"),
    ),
    holes: kinds.has("hole"),
    images: kinds.has("image"),
  };
}
