import { prove } from "motionir/prove";
import { demos } from "../examples/demos.ts";

const runs = Number(Bun.argv[2] ?? 10);

for (const [name, demo] of Object.entries(demos)) {
  const started = performance.now();
  prove(demo.scene, demo.checks);
  const cold = performance.now() - started;
  const times = Array.from({ length: runs }, () => {
    const begin = performance.now();
    prove(demo.scene, demo.checks);
    return performance.now() - begin;
  }).sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)]!;
  console.log(
    `${name.padEnd(9)} cold ${cold.toFixed(1).padStart(7)} ms   warm median ${median.toFixed(1).padStart(6)} ms   best ${times[0]!.toFixed(1).padStart(6)} ms`,
  );
}
