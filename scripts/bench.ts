import { runChecks } from "motionir/check";
import { architecture } from "../test/fixtures/architecture.ts";
import { protocol } from "../test/fixtures/protocol.ts";
import { telemetry } from "../test/fixtures/telemetry.ts";

const runs = Number(Bun.argv[2] ?? 10);

const scenes = {
  architecture,
  telemetry,
  protocol,
} as const;

for (const [name, scene] of Object.entries(scenes)) {
  const started = performance.now();
  runChecks(scene);
  const cold = performance.now() - started;
  const times = Array.from({ length: runs }, () => {
    const begin = performance.now();
    runChecks(scene);
    return performance.now() - begin;
  }).sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)]!;
  console.log(
    `${name.padEnd(9)} cold ${cold.toFixed(1).padStart(7)} ms   warm median ${median.toFixed(1).padStart(6)} ms   best ${times[0]!.toFixed(1).padStart(6)} ms`,
  );
}
