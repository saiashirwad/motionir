import type { Rule } from "../src/lint.ts";
import type { Motion } from "../src/model.ts";
import type { Claim } from "../src/prove.ts";
import type { Checked } from "../src/validate.ts";

export interface Demo {
  readonly title: string;
  readonly motion: Motion;
  readonly claims: ReadonlyArray<readonly [label: string, claim: Claim]>;
  readonly rules: ReadonlyArray<Rule>;
  readonly facts: (motion: Checked) => ReadonlyArray<readonly [label: string, value: string]>;
}
