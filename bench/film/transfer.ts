import type { SceneIR } from "motionir";

const bar = (index: number) => `history/bars/commit${index}`;
const verdict = (round: number) => `history/verdict${round}`;

export function readSearch(ir: SceneIR) {
  const exits = Array.from({ length: 64 }, (_, index) => {
    const scale = ir.bindings[`history/commit${index}`]?.scale;
    if (scale?.kind !== "keyframes")
      throw new Error("Expected a dot scale track");
    const exit = scale.keyframes.find(
      (frame, i) =>
        i > 0 && frame.value[0] < 1 && scale.keyframes[i - 1]!.value[0] >= 1,
    );
    return { index, time: exit?.at ?? Infinity };
  }).sort((a, b) => a.time - b.time);
  if (exits[62]!.time === Infinity || exits[63]!.time !== Infinity)
    throw new Error("Expected one surviving dot");
  let low = 0;
  const decisions: boolean[] = [];
  for (let half = 32; half >= 1; half /= 2) {
    const gone = exits.splice(0, half);
    const pass = gone[0]!.index < low + half;
    const first = pass ? low : low + half;
    if (
      gone.some(({ index }) => index < first || index >= first + half) ||
      gone.at(-1)!.time >= exits[0]!.time
    )
      throw new Error("Ambiguous search round");
    decisions.push(pass);
    if (pass) low += half;
  }
  return decisions;
}

export function replaySearch(
  ir: SceneIR,
  decisions: readonly boolean[],
): SceneIR {
  if (decisions.length !== 6) throw new Error("Expected six decisions");
  const layers = { ...ir.layers };
  const bindings = { ...ir.bindings };
  const original = decisions.map((_, round) => {
    const label = ir.bindings[verdict(round) + "/label"]?.content;
    if (
      label?.kind !== "const" ||
      !["Midpoint passed", "Midpoint failed"].includes(label.value)
    )
      throw new Error("Missing midpoint label");
    return label.value === "Midpoint passed";
  });
  const copyChildren = (from: string, to: string) => {
    const source = ir.layers[from];
    const target = ir.layers[to];
    if (source?.kind !== "group" || target?.kind !== "group")
      throw new Error("Expected verdict groups");
    for (const id of Object.keys(ir.layers)) {
      if (id.startsWith(to + "/")) {
        delete layers[id];
        delete bindings[id];
      }
    }
    const rename = (id: string) => to + id.slice(from.length);
    layers[to] = { ...target, children: source.children.map(rename) };
    for (const [id, layer] of Object.entries(ir.layers)) {
      if (!id.startsWith(from + "/")) continue;
      layers[rename(id)] =
        layer.kind === "group"
          ? { ...layer, children: layer.children.map(rename) }
          : layer;
      if (ir.bindings[id]) bindings[rename(id)] = ir.bindings[id];
    }
  };
  const tracks = Array.from({ length: 64 }, (_, i) => {
    const { offset, segments, fill } = ir.bindings[bar(i)]!;
    if (
      offset?.kind !== "vec" ||
      offset.x.kind !== "keyframes" ||
      segments?.kind !== "keyframes" ||
      fill?.kind !== "keyframes"
    )
      throw new Error("Expected bar tracks");
    return { offset, x: offset.x, segments, fill };
  });
  const positions = tracks.map((t) => [t.x.keyframes[0]!]);
  let oldStart = 0;
  let start = 0;
  const assign = (i: number, role: number, pass?: boolean) => {
    const { offset, x, segments, fill } = tracks[role]!;
    const colors = [...fill.keyframes];
    if (pass !== undefined) {
      const tint =
        ir.bindings[verdict(original.indexOf(pass)) + "/label"]?.fill;
      if (tint?.kind !== "const") throw new Error("Missing verdict color");
      colors[colors.length - 1] = { ...colors.at(-1)!, value: tint.value };
    }
    bindings[bar(i)] = {
      ...ir.bindings[bar(i)],
      offset: { ...offset, x: { ...x, keyframes: positions[i]! } },
      segments: {
        ...segments,
        keyframes: [
          ...tracks[i]!.segments.keyframes.slice(0, 2),
          ...segments.keyframes.slice(2),
        ],
      },
      fill: { ...fill, keyframes: colors },
    };
  };
  for (const [round, pass] of decisions.entries()) {
    const half = 32 >> round;
    const wasPass = original[round]!;
    if (pass !== wasPass)
      copyChildren(verdict(original.indexOf(pass)), verdict(round));
    if (half === 1) {
      for (const side of [0, 1]) {
        const previous = positions[start + side]!;
        const keys = tracks[oldStart + side]!.x.keyframes;
        previous.push(...keys.slice(previous.length, previous.length + 2));
      }
    }
    for (let distance = 0; distance < half; distance++) {
      const i = start + half + (pass ? -1 - distance : distance);
      const role = oldStart + half + (wasPass ? -1 - distance : distance);
      assign(i, role, pass);
    }
    if (pass) start += half;
    if (wasPass) oldStart += half;
    for (let rank = 0; rank < half; rank++) {
      const keys = tracks[oldStart + rank]!.x.keyframes;
      const previous = positions[start + rank]!;
      const cut = keys[previous.length];
      const settled = keys[previous.length + 1];
      if (!cut || !settled) throw new Error("Missing survivor motion");
      previous.push({ ...cut, value: previous.at(-1)!.value }, settled);
    }
  }
  assign(start, oldStart);
  return { ...ir, layers, bindings };
}
