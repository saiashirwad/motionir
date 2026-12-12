import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const packagesDir = join(import.meta.dir, "..", "packages");

interface WorkspacePackage {
  readonly dir: string;
  readonly name: string;
  readonly exports: Readonly<Record<string, string>>;
}

const packages: ReadonlyArray<WorkspacePackage> = readdirSync(packagesDir, {
  withFileTypes: true,
})
  .filter(
    (entry) =>
      entry.isDirectory() &&
      existsSync(join(packagesDir, entry.name, "package.json")),
  )
  .map((entry) => {
    const dir = join(packagesDir, entry.name);
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      readonly name: string;
      readonly exports: Readonly<Record<string, string>>;
    };
    return { dir, name: pkg.name, exports: pkg.exports };
  });

test("every package export target exists", () => {
  const missing = packages.flatMap((pkg) =>
    Object.entries(pkg.exports)
      .filter(
        ([, target]) => new Bun.Glob(target).scanSync(pkg.dir).next().done,
      )
      .map(([key, target]) => `${pkg.name} ${key} -> ${target}`),
  );
  expect(missing).toEqual([]);
});
