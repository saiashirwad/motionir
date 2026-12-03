import type { Scene } from "motionir";

export interface Demo {
  readonly title: string;
  readonly scene: Scene;
  readonly facts: () => ReadonlyArray<readonly [label: string, value: string]>;
}
