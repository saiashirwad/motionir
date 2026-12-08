export interface FontSpec {
  readonly family: string;
  readonly weight: number;
}

export const bundledFaces: ReadonlyArray<FontSpec> = [
  {"family":"Inter","weight":400},
  {"family":"Inter","weight":500},
  {"family":"Inter","weight":600},
  {"family":"Inter","weight":700},
  {"family":"Noto Sans JP","weight":400},
  {"family":"Noto Sans JP","weight":700},
];
