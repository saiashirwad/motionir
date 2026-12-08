export interface Face {
  readonly family: string;
  readonly weight: number;
  readonly unitsPerEm: number;
  readonly ascent: number;
  readonly descent: number;
  readonly advances: ReadonlyArray<
    readonly [first: number, last: number, advance: number]
  >;
  readonly ink: ReadonlyArray<
    readonly [
      codePoint: number,
      xMin: number,
      yMin: number,
      xMax: number,
      yMax: number,
    ]
  >;
}

export function parseFace(bytes: Uint8Array): Face {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at);
  const i16 = (at: number) => view.getInt16(at);
  const u32 = (at: number) => view.getUint32(at);

  if (u32(0) !== 0x00010000)
    throw new Error("font is not TrueType: expected glyf outlines");
  const tables = new Map<string, number>();
  for (let i = 0; i < u16(4); i++) {
    const record = 12 + 16 * i;
    const tag = String.fromCharCode(...bytes.subarray(record, record + 4));
    tables.set(tag, u32(record + 8));
  }
  const table = (tag: string) => {
    const offset = tables.get(tag);
    if (offset === undefined) throw new Error(`font has no ${tag} table`);
    return offset;
  };

  const head = table("head");
  const unitsPerEm = u16(head + 18);
  const longLoca = i16(head + 50) === 1;

  const hhea = table("hhea");
  const ascent = i16(hhea + 4);
  const descent = -i16(hhea + 6);
  const longMetrics = u16(hhea + 34);

  const weight = u16(table("OS/2") + 4);

  const name = table("name");
  const names = Array.from(
    { length: u16(name + 2) },
    (_, i) => name + 6 + 12 * i,
  ).filter((record) => u16(record) === 3 && u16(record + 4) === 0x409);
  const familyRecord =
    names.find((record) => u16(record + 6) === 16) ??
    names.find((record) => u16(record + 6) === 1);
  if (familyRecord === undefined)
    throw new Error("font has no English family name");
  const familyAt = name + u16(name + 4) + u16(familyRecord + 10);
  const family = String.fromCharCode(
    ...Array.from({ length: u16(familyRecord + 8) / 2 }, (_, i) =>
      u16(familyAt + 2 * i),
    ),
  );

  const cmap = table("cmap");
  const unicode = Array.from(
    { length: u16(cmap + 2) },
    (_, i) => cmap + 4 + 8 * i,
  )
    .filter((record) => u16(record) === 0 || u16(record) === 3)
    .map((record) => cmap + u32(record + 4));
  const subtable =
    unicode.find((at) => u16(at) === 12) ?? unicode.find((at) => u16(at) === 4);
  if (subtable === undefined)
    throw new Error("font has no Unicode cmap of format 4 or 12");
  const glyphs: Array<readonly [codePoint: number, glyph: number]> = [];
  if (u16(subtable) === 12) {
    for (let i = 0; i < u32(subtable + 12); i++) {
      const group = subtable + 16 + 12 * i;
      const first = u32(group);
      for (let c = first; c <= u32(group + 4); c++)
        glyphs.push([c, u32(group + 8) + c - first]);
    }
  } else {
    const segments = u16(subtable + 6) / 2;
    for (let i = 0; i < segments; i++) {
      const last = u16(subtable + 14 + 2 * i);
      const first = u16(subtable + 16 + 2 * segments + 2 * i);
      const delta = u16(subtable + 16 + 4 * segments + 2 * i);
      const rangeAt = subtable + 16 + 6 * segments + 2 * i;
      const range = u16(rangeAt);
      for (let c = first; c <= last && c !== 0xffff; c++) {
        const index = range === 0 ? c : u16(rangeAt + range + 2 * (c - first));
        if (range === 0 || index !== 0)
          glyphs.push([c, (index + delta) & 0xffff]);
      }
    }
  }

  const hmtx = table("hmtx");
  const loca = table("loca");
  const glyf = table("glyf");
  const locate = (glyph: number) =>
    longLoca ? u32(loca + 4 * glyph) : 2 * u16(loca + 2 * glyph);

  const advances: Array<[first: number, last: number, advance: number]> = [];
  const ink: Array<Face["ink"][number]> = [];
  for (const [codePoint, glyph] of glyphs) {
    if (glyph === 0) continue;
    const advance = u16(hmtx + 4 * Math.min(glyph, longMetrics - 1));
    const run = advances.at(-1);
    if (run?.[1] === codePoint - 1 && run[2] === advance) run[1] = codePoint;
    else advances.push([codePoint, codePoint, advance]);
    const outline = locate(glyph);
    if (outline === locate(glyph + 1)) continue;
    const box = glyf + outline;
    const [xMin, yMin, xMax, yMax] = [
      i16(box + 2),
      i16(box + 4),
      i16(box + 6),
      i16(box + 8),
    ];
    if (xMin < 0 || yMin < -descent || xMax > advance || yMax > ascent)
      ink.push([codePoint, xMin, yMin, xMax, yMax]);
  }

  return {
    family,
    weight,
    unitsPerEm,
    ascent,
    descent,
    advances,
    ink,
  };
}
