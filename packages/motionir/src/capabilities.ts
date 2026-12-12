import { own, type Binding, type Clock } from "./ir.ts";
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
    case "vec":
      return [...drivers(binding.x), ...drivers(binding.y)];
    case "add":
      return binding.terms.flatMap(drivers);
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
    const clock: Clock | undefined = own(clocks, at);
    at = clock?.parent;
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
      ids.some((id) => own(ir.clocks, id)?.kind === "loop"),
    ),
    images: kinds.has("image"),
  };
}
