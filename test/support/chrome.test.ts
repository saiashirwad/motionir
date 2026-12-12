import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chrome } from "./chrome.ts";

const helper = import.meta.resolve("./chrome.ts");

const profiles = (dir: string) =>
  readdirSync(dir).filter((name) => name.startsWith("motionir-chrome-"));

test
  .skipIf(chrome === undefined)
  .each(["SIGINT", "SIGTERM", "SIGKILL"] as const)(
  "Chrome and its profile are gone after %s ends the process using it",
  async (signal) => {
    const dir = mkdtempSync(join(tmpdir(), "motionir-lifecycle-"));
    const proc = Bun.spawn(
      [
        process.execPath,
        "-e",
        `const { measured } = await import(${JSON.stringify(helper)});
await measured('document.body.textContent = "1";');
process.stdout.write("ready");
await Bun.sleep(60_000);`,
      ],
      { env: { ...process.env, TMPDIR: dir }, stdout: "pipe" },
    );
    await proc.stdout.getReader().read();
    expect(profiles(dir)).toHaveLength(1);
    proc.kill(signal);
    while (profiles(dir).length > 0) await Bun.sleep(50);
    rmSync(dir, { recursive: true });
  },
  20_000,
);
