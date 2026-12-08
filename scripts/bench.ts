import { prove } from "motionir/prove";
import { checkout, checkoutChecks } from "../test/fixtures/checkout.ts";
import { deploy, deployChecks } from "../test/fixtures/deploy.ts";
import { launch, launchChecks } from "../test/fixtures/launch.ts";

const runs = Number(Bun.argv[2] ?? 10);

const scenes = {
  launch: [launch, launchChecks],
  checkout: [checkout, checkoutChecks],
  deploy: [deploy, deployChecks],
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
