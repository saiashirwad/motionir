import { prove } from "motionir/prove";
import {
  architecture,
  architectureChecks,
} from "../test/fixtures/architecture.ts";
import { protocol, protocolChecks } from "../test/fixtures/protocol.ts";
import { telemetry, telemetryChecks } from "../test/fixtures/telemetry.ts";

const runs = Number(Bun.argv[2] ?? 10);

const scenes = {
  architecture: [architecture, architectureChecks],
  telemetry: [telemetry, telemetryChecks],
  protocol: [protocol, protocolChecks],
} as const;

for (const [name, [scene, checks]] of Object.entries(scenes)) {
  const started = performance.now();
  prove(scene, checks);
  const cold = performance.now() - started;
  const times = Array.from({ length: runs }, () => {
    const begin = performance.now();
    prove(scene, checks);
    return performance.now() - begin;
  }).sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)]!;
  console.log(
    `${name.padEnd(9)} cold ${cold.toFixed(1).padStart(7)} ms   warm median ${median.toFixed(1).padStart(6)} ms   best ${times[0]!.toFixed(1).padStart(6)} ms`,
  );
}
