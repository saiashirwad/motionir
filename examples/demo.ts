import type { Location } from "../src/build.ts";
import type { Outcome } from "../src/lint.ts";
import type { Motion } from "../src/model.ts";
import type { Checked } from "../src/validate.ts";

export interface Demo {
  readonly title: string;
  readonly motion: Motion;
  readonly sources: Readonly<Record<string, Location>>;
  readonly audit: (motion: Checked) => ReadonlyArray<Outcome>;
  readonly facts: (motion: Checked) => ReadonlyArray<readonly [label: string, value: string]>;
}
