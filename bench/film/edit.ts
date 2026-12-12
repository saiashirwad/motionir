import { measureText, type SceneIR } from "motionir";
import { at } from "motionir/query";

export function replaceLabel(
  ir: SceneIR,
  before: string,
  after: string,
  fit = true,
) {
  const layers = { ...ir.layers };
  const bindings = { ...ir.bindings };
  const changed: string[] = [];
  for (const [id, layer] of Object.entries(ir.layers)) {
    if (layer.kind !== "text") continue;
    const content = ir.bindings[id]?.content;
    if (content?.kind !== "const" || content.value !== before) continue;
    if (layer.font !== "Inter" || layer.anchor !== "middle")
      throw new Error("Expected a centered Inter label");
    const { fontSize, weight, anchor } = layer;
    const original = layer.metrics[before]!;
    const width = original.max[0] - original.min[0];
    const ratio =
      width / measureText(after, { fontSize, weight, anchor }).width;
    const size = fit ? fontSize * Math.min(1, ratio) : fontSize;
    const { box, baseline } = measureText(after, {
      fontSize: size,
      weight,
      anchor,
    });
    layers[id] = {
      ...layer,
      fontSize: size,
      baseline,
      metrics: { [after]: box },
    };
    bindings[id] = {
      ...ir.bindings[id],
      content: { kind: "const", value: after },
    };
    changed.push(id);
  }
  if (!changed.length) throw new Error("No matching constant label");
  return { ir: { ...ir, layers, bindings }, changed };
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function inspect(
  ir: SceneIR,
  hash: string,
  fps: number,
  blocked: readonly (readonly string[])[] = [],
) {
  const labels = Object.keys(ir.layers).filter(
    (id) => ir.layers[id]!.kind === "text",
  );
  return Array.from({ length: Math.round(ir.duration * fps) }, (_, i) => {
    const frame = at(ir, i / fps);
    const visible = labels.filter(
      (id) => frame.visible(id) && frame.opacity(id) > 0,
    );
    const words = new Set<string>();
    for (const id of visible) {
      if (frame.opacity(id) < 0.9 || blocked[i]?.includes(id)) continue;
      const box = frame.bounds(id);
      if (
        !box ||
        box.min[0] < 0 ||
        box.min[1] < 0 ||
        box.max[0] > ir.size[0] ||
        box.max[1] > ir.size[1]
      )
        continue;
      words.add(normalize(frame.value(id, "content")));
    }
    const passed =
      words.has("buildpassed") || (words.has("build") && words.has("passed"));
    const failure =
      words.has("buildfailed") || (words.has("build") && words.has("failed"));
    const commit = words.has(normalize(hash));
    const revert = words.has("gitrevert");
    const brand = words.has("splice") && words.has("findthefirstbadcommit");
    return {
      visible,
      failure,
      commit: commit && !revert && !passed,
      command: commit && revert && !passed,
      passed,
      brand,
    };
  });
}

type Sample = ReturnType<typeof inspect>[number];
type Beat = Exclude<keyof Sample, "visible">;

function longest(samples: readonly Sample[], key: Beat) {
  let start = 0,
    best = 0,
    length = 0;
  for (const [i, row] of samples.entries()) {
    if (!row[key]) start = i + 1;
    else if (i - start + 1 > length) {
      best = start;
      length = i - start + 1;
    }
  }
  return { start: best, length };
}

export function cut(
  samples: readonly Sample[],
  frames: number,
  minimum: Record<Beat, number>,
) {
  if (!Number.isInteger(frames) || frames <= 0 || frames > samples.length)
    throw new Error("Expected a shorter cut");
  const windows = (Object.keys(minimum) as Beat[])
    .map((key) => {
      const { start, length } = longest(samples, key);
      const floor = minimum[key];
      if (!Number.isInteger(floor) || floor < 1 || length < floor)
        throw new Error("Insufficient source frames for " + key);
      return { key, start, length, floor };
    })
    .sort((a, b) => a.start - b.start);
  const spans = [];
  let cursor = 0;
  for (const { start, length, floor } of windows) {
    if (start < cursor) throw new Error("Overlapping reading windows");
    if (start > cursor)
      spans.push({ start: cursor, length: start - cursor, keep: 1 });
    spans.push({ start, length, keep: floor });
    cursor = start + length;
  }
  if (cursor < samples.length)
    spans.push({ start: cursor, length: samples.length - cursor, keep: 1 });
  const reserved = spans.reduce((n, s) => n + s.keep, 0);
  if (reserved > frames) throw new Error("Reading time exceeds edit budget");
  for (let i = reserved; i < frames; i++) {
    const fastest = spans.reduce((a, b) =>
      a.length / a.keep > b.length / b.keep ? a : b,
    );
    fastest.keep++;
  }
  const source = spans.flatMap(({ start, length, keep }) =>
    Array.from(
      { length: keep },
      (_, i) => start + Math.floor(((i + 0.5) * length) / keep),
    ),
  );
  const uniform = Array.from(
    { length: frames },
    (_, i) => samples[Math.floor(((i + 0.5) * samples.length) / frames)]!,
  );
  const edited = source.map((i) => samples[i]!);
  const report = windows.map(({ key, length, floor }) => ({
    key,
    length,
    floor,
    uniform: longest(uniform, key).length,
    edited: longest(edited, key).length,
  }));
  return { source, report };
}
