import type { Scene } from "motionir";
import type { Check } from "motionir/prove";

export interface Demo {
  readonly title: string;
  readonly scene: Scene;
  readonly checks: ReadonlyArray<Check>;
  readonly facts: () => ReadonlyArray<readonly [label: string, value: string]>;
}
