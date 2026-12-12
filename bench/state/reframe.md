# Can a checker help reframe a shot?

Two fresh GPT-6.3 Astra medium agents edited the same draft of [Penumbra](../../examples/kinetic.ts). Both had the source, point queries, manual arithmetic and a budget of twelve inspected poses per brief. One also had interval queries and the state checker. Neither could sweep frames automatically.

The only permitted edits were translations at seven existing keyframes. Preserve the seamless loop, rotation, lift and scale. Keep the entire bird inside x = 430–1470 and y = 120–740. Place the eye at x = 1110–1125 and y = 410–425 at six seconds. Its x coordinate should reach at least 1320 at 4.2 seconds and fall to 955 or less at 7.9 seconds. Minimize the sum of squared changes to the seven translations.

The original brief required x ≥ 450. Both agents found that the eye targets made this impossible around 7.3 seconds. I relaxed the limit to 430 for both agents and renewed the inspection budget.

## Replay the edits

Run `bun bench/state/reframe.ts`. It applies the recorded coordinates to the finished film and independently checks the world bounds every millisecond, including both endpoints. The final artwork includes detail added after the agents received their draft. The original draft missed the crop at 4,211 samples and the finished original misses it at 4,212. Both edits cleared both versions.

| Finished film         | Outside crop out of 12,001 | Eye targets | Squared displacement in px² |
| --------------------- | -------------------------: | ----------- | --------------------------: |
| Original              |                      4,212 | Miss        |                           0 |
| Point queries         |                          0 | Hit         |                   64,989.42 |
| With interval queries |                          0 | Hit         |                   64,947.92 |

The interval-assisted edit changed the poses by slightly less, but left about 0.000005 pixels of clearance. That precision has little artistic value. A director might prefer a larger margin to protect the silhouette after another revision. One paired trial cannot establish an agent advantage. The replay uses the same scene evaluator and checks sampled geometry, so it cannot establish continuous coverage or visual quality either.

## Finding the weakest silhouette

Run `bun test ./test/experiments/review.ts` with Chrome installed. The experiment compares two lighting treatments on the same geometry. It draws the bird and background separately at 480 × 270 every 50 ms. For each pose, it counts the fraction of nearly opaque bird pixels (alpha ≥ 250) with less than 25 levels of luma difference from the background on an 8-bit scale. It returns five review times at least half a second apart.

The original whole-bird fade peaked at 57.8% at 3.15 seconds. The revised lighting moves across the beak, wing and tail in sequence. Its worst sample was 8.4% at 1.7 seconds. The median moved slightly in the other direction, from 1.4% to 1.6%. This is a way to prioritize frames for an artist to inspect. It ignores hue, the importance of individual features, motion perception and intentional camouflage.

![Before and after the lighting change at 3.15 seconds](../../docs/penumbra-light.jpg)

## Export cost of the shot

An eased value on one axis paired with a constant on the other used to lose its cubic representation. The sun's rays and the spray above the waves exposed this. On the original fade, preserving the easing instead of sampling it at 60 fps reduced SVG from 1,902,232 to 388,199 bytes and Lottie from 9,509,426 to 919,511 bytes. With the final lighting sweep the files are 390,092 and 921,868 bytes respectively. Both still bake some motion. Run `bun run motionir emit examples/kinetic.ts --strict --json` to inspect the current notes.
