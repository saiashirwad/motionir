import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = join(import.meta.dir, "..");
const packagesDir = join(root, "packages");

interface WorkspacePackage {
  readonly dir: string;
  readonly name: string;
  readonly exports: Readonly<Record<string, string>>;
  readonly dependencies: Readonly<Record<string, string>>;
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
      readonly dependencies?: Readonly<Record<string, string>>;
    };
    return {
      dir,
      name: pkg.name,
      exports: pkg.exports,
      dependencies: pkg.dependencies ?? {},
    };
  });

const sources = (directory: string): ReadonlyArray<string> =>
  existsSync(directory)
    ? readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory())
          return entry.name === "node_modules" ? [] : sources(path);
        return entry.name.endsWith(".ts") ? [path] : [];
      })
    : [];

const resolveSpecifier = (from: string, specifier: string): string | null => {
  if (specifier.startsWith(".")) {
    const path = resolve(dirname(from), specifier);
    return path.endsWith(".ts") ? path : `${path}.ts`;
  }
  for (const pkg of packages) {
    if (specifier === pkg.name || specifier.startsWith(`${pkg.name}/`)) {
      const key =
        specifier === pkg.name ? "." : `.${specifier.slice(pkg.name.length)}`;
      const target = pkg.exports[key];
      return target === undefined ? null : resolve(pkg.dir, target);
    }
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

const specifiersOf = (
  path: string,
  includeTypes: boolean,
): ReadonlyArray<string> => {
  const text = readFileSync(path, "utf8");
  const found: string[] = [];
  for (const match of text.matchAll(
    /^(?:import|export)\s+([\s\S]*?)\s+from\s+"([^"]+)";/gm,
  )) {
    if (includeTypes || runtime(match[1]!.trim())) found.push(match[2]!);
  }
  for (const match of text.matchAll(/^import\s+"([^"]+)";/gm))
    found.push(match[1]!);
  return found;
};

const importsOf = (path: string, includeTypes = false): ReadonlyArray<string> =>
  specifiersOf(path, includeTypes).flatMap((specifier) => {
    const target = resolveSpecifier(path, specifier);
    return target === null ? [] : [target];
  });

const rel = (path: string) => relative(root, path);
const read = (path: string) => readFileSync(path, "utf8");

const core = packages.filter(
  (pkg) =>
    pkg.name !== "@motionir/cli" &&
    pkg.name !== "@motionir/effect" &&
    pkg.name !== "@motionir/player",
);
const packageSrc = packages.flatMap((pkg) => sources(join(pkg.dir, "src")));
const coreSrc = core.flatMap((pkg) => sources(join(pkg.dir, "src")));
const packageTests = packages.flatMap((pkg) => sources(join(pkg.dir, "test")));
const playerDemo = sources(join(root, "packages", "player", "demo"));
const bench = sources(join(root, "bench"));
const examples = sources(join(root, "examples"));
const scripts = sources(join(root, "scripts"));
const workbench = sources(join(root, "workbench"));
const rootTests = sources(join(root, "test"));
const allTests = [...rootTests, ...packageTests];

test("runtime imports in packages, examples and scripts have no cycles", () => {
  const files = [...packageSrc, ...examples, ...workbench, ...scripts];
  const edges = new Map(files.map((path) => [path, importsOf(path)]));
  const cycles: string[] = [];
  const visit = (path: string, trail: ReadonlyArray<string>) => {
    if (trail.includes(path)) {
      cycles.push(
        [...trail.slice(trail.indexOf(path)), path].map(rel).join(" -> "),
      );
      return;
    }
    for (const next of edges.get(path) ?? []) visit(next, [...trail, path]);
  };
  for (const path of files) visit(path, []);
  expect([...new Set(cycles)]).toEqual([]);
});

test("core package sources have no UI or DOM dependencies", () => {
  const offenders = coreSrc.flatMap((path) => {
    const text = read(path);
    const found: string[] = [];
    if (text.includes("effect/ui")) found.push(`${rel(path)}: effect/ui`);
    if (
      importsOf(path, true).some((target) =>
        target.startsWith(join(root, "examples")),
      )
    )
      found.push(`${rel(path)}: imports examples`);
    if (/from\s+"[^"]*examples\//.test(text))
      found.push(`${rel(path)}: imports examples`);
    if (rel(path) !== "packages/motionir/src/canvas.ts") {
      for (const word of [
        "document",
        "window",
        "HTMLElement",
        "requestAnimationFrame",
      ]) {
        if (new RegExp(`\\b${word}\\b`).test(text))
          found.push(`${rel(path)}: ${word}`);
      }
    }
    return found;
  });
  expect([...new Set(offenders)]).toEqual([]);
});

test("canvas only uses the 2D context and image types", () => {
  const text = read(join(root, "packages/motionir/src/canvas.ts"));
  const used = [
    ...text.matchAll(
      /\b(document|window|HTMLElement|HTMLCanvasElement|requestAnimationFrame)\b/g,
    ),
  ].map((match) => match[1]);
  expect(used).toEqual([]);
});

test("core sources import only the core and never read the clock, the process or the runtime", () => {
  const offenders = coreSrc.flatMap((path) => [
    ...specifiersOf(path, true)
      .filter(
        (s) =>
          !s.startsWith(".") &&
          !core.some((pkg) => s === pkg.name || s.startsWith(`${pkg.name}/`)),
      )
      .map(
        (s) =>
          `${rel(path)}: ${s} — move external or Effect imports to @motionir/effect or @motionir/cli`,
      ),
    ...[...read(path).matchAll(/\b(performance\.now|Date|process|Bun)\b/g)].map(
      ([word]) =>
        `${rel(path)}: ${word} — clock, env, and runtime belong in @motionir/effect or @motionir/cli`,
    ),
  ]);
  expect(offenders).toEqual([]);
});

test("core packages declare zero external dependencies", () => {
  const offenders = core.flatMap((pkg) =>
    Object.keys(pkg.dependencies)
      .filter((dep) => !(pkg.name !== "motionir" && dep === "motionir"))
      .map(
        (dep) =>
          `${pkg.name}: dependency "${dep}" — keep core dependency-free; put Effect/runtime deps in @motionir/effect or @motionir/cli`,
      ),
  );
  expect(offenders).toEqual([]);
});

test("core sources are synchronous and never catch", () => {
  const offenders = coreSrc.flatMap((path) =>
    read(path)
      .split("\n")
      .flatMap((line, index) => {
        const found: string[] = [];
        if (/\b(?:try\s*\{|catch\b)/.test(line)) {
          found.push(
            `${rel(path)}:${index + 1}: try/catch — core reports data (Issue[], Outcome, EmitReport) and never catches; handle errors in @motionir/effect or @motionir/cli`,
          );
        }
        if (/\b(?:async|Promise)\b/.test(line)) {
          found.push(
            `${rel(path)}:${index + 1}: async/Promise — core is synchronous; move async work to @motionir/effect or @motionir/cli`,
          );
        }
        return found;
      }),
  );
  expect(offenders).toEqual([]);
});

test("only caller.ts captures stack locations, and only build.ts and prove.ts import it", () => {
  const callerPath = join(root, "packages", "motionir", "src", "caller.ts");
  const allowedImporters = new Set([
    join(root, "packages", "motionir", "src", "build.ts"),
    join(root, "packages", "motionir", "src", "prove.ts"),
  ]);
  const offenders = coreSrc.flatMap((path) => {
    const found: string[] = [];
    if (path !== callerPath && /\.stack\b/.test(read(path))) {
      found.push(
        `${rel(path)}: .stack — only packages/motionir/src/caller.ts may capture stack locations`,
      );
    }
    if (
      !allowedImporters.has(path) &&
      importsOf(path, true).includes(callerPath)
    ) {
      found.push(
        `${rel(path)}: imports caller.ts — only build.ts and prove.ts (check()) may use caller()`,
      );
    }
    return found;
  });
  expect(offenders).toEqual([]);
});

test("player sources stay dependency-free and import only motionir", () => {
  const player = packages.find((pkg) => pkg.name === "@motionir/player");
  const playerSrc =
    player === undefined ? [] : sources(join(player.dir, "src"));
  const offenders = playerSrc.flatMap((path) =>
    specifiersOf(path, true)
      .filter(
        (s) =>
          !s.startsWith(".") && s !== "motionir" && !s.startsWith("motionir/"),
      )
      .map((s) => `${rel(path)}: ${s}`),
  );
  expect(offenders).toEqual([]);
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

test("examples, scripts and sibling packages import motionir only through package specifiers", () => {
  const siblings = packages
    .filter((pkg) => pkg.name !== "motionir")
    .flatMap((pkg) => sources(join(pkg.dir, "src")));
  const offenders = [
    ...examples,
    ...workbench,
    ...scripts,
    ...siblings,
  ].flatMap((path) =>
    specifiersOf(path, true)
      .filter((s) => /^(\.\.\/)+(packages\/[^/]+\/)?src(\/|$)/.test(s))
      .map((s) => `${rel(path)}: ${s}`),
  );
  expect(offenders).toEqual([]);
});

const support = join(root, "test", "support");

test("tests import packages only through package specifiers", () => {
  const offenders = allTests
    .filter((path) => dirname(path) !== support)
    .flatMap((path) =>
      specifiersOf(path, true)
        .filter((s) => /^(\.\.\/)+(packages\/[^/]+\/)?src(\/|$)/.test(s))
        .map((s) => `${rel(path)}: ${s}`),
    );
  expect(offenders).toEqual([]);
});

test("test support helpers may reach into packages/motionir/src directly", () => {
  const reaching = allTests.filter((path) =>
    specifiersOf(path, true).some((s) =>
      /^(\.\.\/)+(packages\/[^/]+\/)?src(\/|$)/.test(s),
    ),
  );
  expect(reaching.every((path) => dirname(path) === support)).toBe(true);
});

test("source files contain no comments", () => {
  const files = [
    ...packageSrc,
    ...playerDemo,
    ...bench,
    ...examples,
    ...workbench,
    ...scripts,
    ...allTests,
  ];
  const offenders = files.flatMap((path) =>
    read(path)
      .split("\n")
      .flatMap((line, index) =>
        /^\s*(\/\/|\/\*)/.test(line)
          ? [`${rel(path)}:${index + 1}: remove comment (AGENTS.md)`]
          : [],
      ),
  );
  expect(offenders).toEqual([]);
});

const structuralGuardPatterns: ReadonlyArray<{
  readonly name: string;
  readonly pattern: RegExp;
}> = [
  { name: "isRecord", pattern: /\bisRecord\b/ },
  {
    name: 'typeof ... === "object"',
    pattern: /\btypeof\s+[^&|?:;)]+?[!=]==\s*"object"/,
  },
  { name: "Object.getPrototypeOf", pattern: /\bObject\.getPrototypeOf\b/ },
];

test("source files contain no hand-written structural type guards", () => {
  const files = [
    ...packageSrc,
    ...playerDemo,
    ...examples,
    ...workbench,
    ...scripts,
  ];
  const offenders = files.flatMap((path) =>
    read(path)
      .split("\n")
      .flatMap((line, index) =>
        structuralGuardPatterns
          .filter(({ pattern }) => pattern.test(line))
          .map(
            ({ name }) =>
              `${rel(path)}:${index + 1}: ${name} — use Effect Schema (@motionir/effect/schema) in tooling or discriminated unions / instanceof in core`,
          ),
      ),
  );
  expect(offenders).toEqual([]);
});

const bannedNodeToolingModules = new Set([
  "node:fs",
  "node:fs/promises",
  "node:path",
  "node:os",
  "node:child_process",
]);

test("Effect tooling uses Effect FileSystem/Path/ChildProcess instead of node:* IO", () => {
  const effectTooling = [
    ...sources(join(packagesDir, "cli", "src")),
    ...sources(join(packagesDir, "effect", "src")),
    ...playerDemo,
    ...workbench,
  ];
  const offenders = effectTooling.flatMap((path) =>
    specifiersOf(path, true)
      .filter((s) => bannedNodeToolingModules.has(s))
      .map(
        (s) =>
          `${rel(path)}: ${s} — use Effect FileSystem, Path, or ChildProcess services from "effect" with BunServices.layer`,
      ),
  );
  expect(offenders).toEqual([]);
});
