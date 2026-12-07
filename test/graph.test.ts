import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = join(import.meta.dir, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { readonly exports: Readonly<Record<string, string>> };

const sources = (directory: string): ReadonlyArray<string> =>
  existsSync(directory)
    ? readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(path);
        return entry.name.endsWith(".ts") ? [path] : [];
      })
    : [];

const resolveSpecifier = (from: string, specifier: string): string | null => {
  if (specifier.startsWith(".")) {
    const path = resolve(dirname(from), specifier);
    return path.endsWith(".ts") ? path : `${path}.ts`;
  }
  if (specifier === "motionir" || specifier.startsWith("motionir/")) {
    const key = specifier === "motionir" ? "." : `.${specifier.slice("motionir".length)}`;
    const target = pkg.exports[key];
    return target === undefined ? null : resolve(root, target);
  }
  return null;
};

const runtime = (clause: string): boolean => {
  if (clause === "" || clause.startsWith("type ")) return false;
  if (clause.startsWith("{") && clause.endsWith("}")) {
    return clause
      .slice(1, -1)
      .split(",")
      .map((part) => part.trim())
      .some((part) => part !== "" && !part.startsWith("type "));
  }
  return true;
};

const specifiersOf = (path: string, includeTypes: boolean): ReadonlyArray<string> => {
  const text = readFileSync(path, "utf8");
  const found: string[] = [];
  for (const match of text.matchAll(/^(?:import|export)\s+([\s\S]*?)\s+from\s+"([^"]+)";/gm)) {
    if (includeTypes || runtime(match[1]!.trim())) found.push(match[2]!);
  }
  for (const match of text.matchAll(/^import\s+"([^"]+)";/gm)) found.push(match[1]!);
  return found;
};

const importsOf = (path: string, includeTypes = false): ReadonlyArray<string> =>
  specifiersOf(path, includeTypes).flatMap((specifier) => {
    const target = resolveSpecifier(path, specifier);
    return target === null ? [] : [target];
  });

const rel = (path: string) => relative(root, path);
const read = (path: string) => readFileSync(path, "utf8");

const src = sources(join(root, "src"));
const examples = sources(join(root, "examples"));
const scripts = sources(join(root, "scripts"));
const tests = sources(join(root, "test"));

test("runtime imports in src, examples and scripts have no cycles", () => {
  const files = [...src, ...examples, ...scripts];
  const edges = new Map(files.map((path) => [path, importsOf(path)]));
  const cycles: string[] = [];
  const visit = (path: string, trail: ReadonlyArray<string>) => {
    if (trail.includes(path)) {
      cycles.push([...trail.slice(trail.indexOf(path)), path].map(rel).join(" -> "));
      return;
    }
    for (const next of edges.get(path) ?? []) visit(next, [...trail, path]);
  };
  for (const path of files) visit(path, []);
  expect([...new Set(cycles)]).toEqual([]);
});

test("src has no UI or DOM dependencies", () => {
  const offenders = src.flatMap((path) => {
    const text = read(path);
    const found: string[] = [];
    if (text.includes("effect/ui")) found.push(`${rel(path)}: effect/ui`);
    if (importsOf(path, true).some((target) => target.startsWith(join(root, "examples")))) found.push(`${rel(path)}: imports examples`);
    if (/from\s+"[^"]*examples\//.test(text)) found.push(`${rel(path)}: imports examples`);
    if (rel(path) !== "src/canvas.ts") {
      for (const word of ["document", "window", "HTMLElement", "requestAnimationFrame"]) {
        if (new RegExp(`\\b${word}\\b`).test(text)) found.push(`${rel(path)}: ${word}`);
      }
    }
    return found;
  });
  expect([...new Set(offenders)]).toEqual([]);
});

test("canvas only uses the 2D context and image types", () => {
  const text = read(join(root, "src/canvas.ts"));
  const used = [...text.matchAll(/\b(document|window|HTMLElement|HTMLCanvasElement|requestAnimationFrame)\b/g)].map((match) => match[1]);
  expect(used).toEqual([]);
});

test("effect is imported only by src/schema.ts", () => {
  const offenders = src.filter((path) => rel(path) !== "src/schema.ts" && specifiersOf(path, true).some((s) => s === "effect" || s.startsWith("effect/")));
  expect(offenders.map(rel)).toEqual([]);
});

test("public non-schema entrypoints never reach schema or effect", () => {
  const schema = join(root, "src/schema.ts");
  const leaks: string[] = [];
  for (const entry of ["index", "expr", "query", "prove", "canvas"]) {
    const start = join(root, "src", `${entry}.ts`);
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length > 0) {
      const path = stack.pop()!;
      if (seen.has(path)) continue;
      seen.add(path);
      if (path === schema) leaks.push(`${entry} reaches src/schema.ts`);
      for (const specifier of specifiersOf(path, true)) {
        if (specifier === "effect" || specifier.startsWith("effect/")) leaks.push(`${entry} reaches ${specifier} via ${rel(path)}`);
      }
      stack.push(...importsOf(path, true));
    }
  }
  expect(leaks).toEqual([]);
});

test("every package export target exists", () => {
  const missing = Object.entries(pkg.exports).filter(([, target]) => !existsSync(resolve(root, target)));
  expect(missing).toEqual([]);
});

test("examples and scripts import motionir only through its package specifiers", () => {
  const offenders = [...examples, ...scripts].flatMap((path) =>
    specifiersOf(path, true).filter((s) => /^(\.\.\/)+src(\/|$)/.test(s)).map((s) => `${rel(path)}: ${s}`),
  );
  expect(offenders).toEqual([]);
});

const support = join(root, "test", "support");

test("tests import motionir only through its package specifiers", () => {
  const offenders = tests.filter((path) => dirname(path) !== support).flatMap((path) =>
    specifiersOf(path, true).filter((s) => /^(\.\.\/)+src(\/|$)/.test(s)).map((s) => `${rel(path)}: ${s}`),
  );
  expect(offenders).toEqual([]);
});

test("test support helpers may reach into src directly", () => {
  const reaching = tests.filter((path) => specifiersOf(path, true).some((s) => /^(\.\.\/)+src(\/|$)/.test(s)));
  expect(reaching.every((path) => dirname(path) === support)).toBe(true);
});

test("source files contain no comments", () => {
  const files = [...src, ...examples, ...scripts, ...tests].filter((path) => rel(path) !== "examples/playground/sources.json");
  const offenders = files.flatMap((path) =>
    read(path)
      .split("\n")
      .flatMap((line, index) => (/^\s*(\/\/|\/\*)/.test(line) ? [`${rel(path)}:${index + 1}`] : [])),
  );
  expect(offenders).toEqual([]);
});
