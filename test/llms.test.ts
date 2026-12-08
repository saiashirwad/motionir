import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const llmsPath = join(import.meta.dir, "..", "docs", "llms.md");

interface ModuleSection {
  readonly specifier: string;
  readonly exports: ReadonlyArray<string>;
}

function parseDocumentedExports(
  markdown: string,
): ReadonlyArray<ModuleSection> {
  const sections: ModuleSection[] = [];
  let current: { specifier: string; exports: string[] } | undefined;

  for (const line of markdown.split("\n")) {
    const heading = line.match(/^##\s+`([^`]+)`\s*$/);
    if (heading !== null) {
      current = { specifier: heading[1]!, exports: [] };
      sections.push(current);
      continue;
    }
    if (line.startsWith("## ")) {
      current = undefined;
      continue;
    }
    if (current === undefined) continue;
    const bullet = line.match(/^-\s+((?:`[A-Za-z0-9_$]+`(?:,\s*)?)+)(?::|$)/);
    if (bullet === null) continue;
    for (const name of bullet[1]!.matchAll(/`([A-Za-z0-9_$]+)`/g)) {
      current.exports.push(name[1]!);
    }
  }
  return sections;
}

const sections = parseDocumentedExports(readFileSync(llmsPath, "utf8"));

test("docs/llms.md documents package entrypoints and exports", () => {
  expect(sections.length).toBeGreaterThanOrEqual(10);
  expect(sections.every((section) => section.exports.length > 0)).toBe(true);
});

test("every documented export in docs/llms.md exists in its module", async () => {
  const missing: string[] = [];
  for (const section of sections) {
    const mod = (await import(section.specifier)) as Readonly<
      Record<string, unknown>
    >;
    for (const name of section.exports) {
      if (!Object.hasOwn(mod, name)) {
        missing.push(`${section.specifier}: ${name}`);
      }
    }
  }
  expect(missing).toEqual([]);
});

test("docs/llms.md covers all runtime exports of documented modules", async () => {
  const undocumented: string[] = [];
  for (const section of sections) {
    const mod = (await import(section.specifier)) as Readonly<
      Record<string, unknown>
    >;
    const documented = new Set(section.exports);
    for (const key of Object.keys(mod)) {
      if (!documented.has(key)) {
        undocumented.push(`${section.specifier}: ${key}`);
      }
    }
  }
  expect(undocumented).toEqual([]);
});
