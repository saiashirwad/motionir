import type { Location } from "motionir";
import { demos } from "../demos.ts";

const relative = (file: string): string => {
  const marker = file.lastIndexOf("/examples/");
  return marker < 0 ? file : file.slice(marker + 1);
};

export const sourceMapOf = (): Record<string, Record<string, Location>> =>
  Object.fromEntries(
    Object.entries(demos).map(([name, demo]) => [
      name,
      Object.fromEntries(
        Object.entries(demo.scene.sources).map(([id, location]) => [
          id,
          { ...location, file: relative(location.file) },
        ]),
      ),
    ]),
  );
