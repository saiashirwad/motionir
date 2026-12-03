import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = join(import.meta.dir, "..");

const sources = (directory: string): ReadonlyArray<string> =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });

const local = (from: string, specifier: string): string | null => {
  if (!specifier.startsWith(".")) return null;
  const path = resolve(dirname(from), specifier);
  return path.endsWith(".ts") ? path : `${path}.ts`;
};

const runtime = (clause: string): boolean => {
  if (clause.startsWith("type ")) return false;
  if (clause === "") return false;
  if (clause.startsWith("{") && clause.endsWith("}")) {
    return clause
      .slice(1, -1)
      .split(",")
      .map((part) => part.trim())
      .some((part) => part !== "" && !part.startsWith("type "));
  }
  return true;
};

const importsOf = (path: string): ReadonlyArray<string> => {
  const text = readFileSync(path, "utf8");
  const found: string[] = [];
  for (const match of text.matchAll(/^import\s+([\s\S]*?)\s+from\s+"([^"]+)";/gm)) {
    if (runtime(match[1]!.trim())) {
      const target = local(path, match[2]!);
      if (target !== null) found.push(target);
    }
  }
  for (const match of text.matchAll(/^export\s+([\s\S]*?)\s+from\s+"([^"]+)";/gm)) {
    if (runtime(match[1]!.trim())) {
      const target = local(path, match[2]!);
      if (target !== null) found.push(target);
    }
  }
  return found;
};

test("runtime imports in src and examples have no cycles", () => {
  const files = [...sources(join(root, "src")), ...sources(join(root, "examples"))];
  const edges = new Map(files.map((path) => [path, importsOf(path)]));
  const cycles: string[] = [];
  const visit = (path: string, trail: ReadonlyArray<string>) => {
    if (trail.includes(path)) {
      const loop = [...trail.slice(trail.indexOf(path)), path].map((each) => relative(root, each));
      cycles.push(loop.join(" -> "));
      return;
    }
    for (const next of edges.get(path) ?? []) visit(next, [...trail, path]);
  };
  for (const path of files) visit(path, []);
  expect([...new Set(cycles)]).toEqual([]);
});

test("src never imports the UI runtime", () => {
  const files = sources(join(root, "src"));
  const offenders = files.flatMap((path) => (readFileSync(path, "utf8").includes("effect/ui") ? [relative(root, path)] : []));
  expect(offenders).toEqual([]);
});

test("playground mounts and views stay below the composition root", () => {
  const playground = join(root, "examples", "playground");
  const violations = [
    ...sources(join(playground, "mounts")).flatMap((path) => (readFileSync(path, "utf8").includes('from "../ui/') ? [relative(root, path)] : [])),
    ...sources(join(playground, "ui")).flatMap((path) => (readFileSync(path, "utf8").includes('from "../main.ts"') ? [relative(root, path)] : [])),
  ];
  expect(violations).toEqual([]);
});
