# What survived a five-second cut?

The [original Penumbra](../examples/kinetic.ts) lasts twelve seconds. The [short edit](../examples/penumbra-short.ts) uses the same drawing code. Changing the cut changes the schedule for each part of the scene, including the light moving across the feathers.

## Give the eclipse time

A simple speed change fits all eight wingbeats into seven seconds. The moon covers the sun for just 0.35 seconds. In the directed cut, the swallow opens its wings at 3.56 seconds, near the middle of a 1.06-second eclipse. I prefer the longer pause because I can see the wing silhouette before the dive starts.

| Over seven seconds     | Uniform speed | Directed cut |
| ---------------------- | ------------: | -----------: |
| Wingbeats              |             8 |            5 |
| Foreground wave cycles |             5 |            3 |
| Spray cycles           |            12 |            7 |
| Time in totality       |        0.35 s |       1.06 s |

The wings, lift and tail share a table of poses. The five strokes have unequal durations. The wind and distant flock still cross the frame faster than in the original. The lighting needed separate adjustment when the flight path changed.

Open `kinetic` and `penumbra-short` in the workbench. For a uniform comparison at time `t` in the short edit, seek to `t * 12 / 7` in the original. The [revision experiment](../test/experiments/revision.ts) checks the eye position every millisecond during totality. The farthest sampled position was 119.7 pixels from the center, inside the 165-pixel target.

## Look on either side of the frame

A moving flock and a stationary flock can occupy exactly the same pixels at six seconds. To see the difference, the [competing motion experiment](../test/experiments/competition.md) looks for the strongest change in brightness away from the swallow. It found the crossing in the upper right while the control pointed to the waves.

Moving the sampling grid by 25 milliseconds roughly halved the peak ratio. Both passes located the same event. That makes the location and neighboring frames worth showing to an artist. The ratio alone cannot tell us where viewers looked.

The [silhouette check](../test/experiments/silhouette.ts) from the first edit also transferred to the shorter one. The largest fraction of bird pixels close in brightness to the background was 8.4% at 5.25 seconds, similar to the original's 8.4% peak. This only tests two versions of one scene.

## Keep the curve when the math allows it

When two movements use the same easing over the same interval, their sum can use that easing too. Both the scene evaluator and the compilers now preserve that relationship. Linear motion can also be split at another track's keyframes.

In a [rotating rectangle test](../packages/lottie/test/lottie.test.ts), the offset and pivot move together. At 60 fps the Lottie position track shrank from 61 keys to 2. Combining them into a position curve preserves the trajectory. It does not preserve every original authoring operation as a separate control.

Baking still matters when the easings diverge. The first export of the short film produced 38 SVG and 34 Lottie baking notes. Four sampled Lottie path morphs were missing from the report. Across twelve sampled moments, at most 0.39% of SVG pixels and 0.54% of Lottie pixels differed from Canvas beyond the test's channel threshold of 16. These measurements describe this Chrome run and these timestamps.

## Four follow-up experiments

### Edit the eclipse as one event

Try `sevenSeconds({ cover: 3.34, hold: 1.16 })` in [the scene](../examples/kinetic.ts). The approach moves 300 ms, the wing crest 350 ms and the release 400 ms. The first two strokes and the final stroke keep their timing. The check follows the new interval. With `{ cover: 2.85, hold: 1.89 }`, the eye drifts outside the target before the old check would have started. [Timing tests](../test/choreography.test.ts) cover both edits. Keep these cues local until another film needs the same relationships. They resolve to numbers when the scene is built.

### Ask what disappears when you hide a layer

The whole silhouette can read well even when the eye disappears. [Removing the eye for a second render](../test/experiments/detail.md) showed that its color followed the sky while the head followed the passing light. Switching the eye as the light reaches it improved the weakest sampled contrast in both cuts. The repair lives in the experiment. A blink would require different direction.

### Give two agents the same lighting brief

We changed the moon's arrival and departure in a copy of the short film and deliberately mistimed the lighting. Two fresh agents each had five attempts including the draft. They could adjust the start of each 320 ms sweep and the wing and tail delays. Both saw 24 frames per attempt. One also received the percentage of opaque bird pixels within 25 luma levels of the backdrop every 50 ms around the two sweeps.

[Replay the submitted timings](../test/experiments/lighting-grade.ts) to score each edit across the whole film at 50 Hz. Both grids avoid the review frames. Lower is better.

| Edit                    | Worst at 640 px, 7 ms offset |   Mean | Worst at 480 px, 17 ms offset |   Mean |
| ----------------------- | ---------------------------: | -----: | ----------------------------: | -----: |
| Draft                   |                       78.69% | 12.39% |                        78.44% | 12.41% |
| Frames                  |                       14.05% |  1.78% |                        15.25% |  1.87% |
| Frames and measurements |                        8.48% |  1.52% |                         8.50% |  1.61% |

The assisted edit's worst moment now comes before its first sweep. The measurement guided a useful repair on this brief. The grader uses the same signal as the feedback, so the result says little about taste. One pair also leaves agent variability unresolved. Next, repeat with several scenes and have viewers rank anonymized clips before seeing the measurements.

### Keep partial curves editable

A loop can begin halfway through an eased motion. The compiler now derives the shorter cubic curve where its shape can be preserved. It falls back to sampling for unsafe cases and reports sampled Lottie path morphs. At 60 fps the seven-second cut went from 327,878 to 278,974 bytes of SVG and from 780,302 to 585,428 bytes of Lottie using the direct emitters. Both report one remaining bake, the bird's flight offset. Lift and travel have independent timing. The same twelve Chrome comparisons stayed within tolerance.

## Reproduce the comparisons

From the workspace root with Bun and Chrome installed, run the following commands.

```sh
bun run motionir check examples/penumbra-short.ts
bun run motionir emit examples/penumbra-short.ts --strict --json
bun test test/choreography.test.ts
bun test ./test/experiments/detail-review.ts ./test/experiments/lighting-grade.ts
LIGHTING="feedback 1.625 5.02 .05 .16" bun test ./test/experiments/lighting-preview.ts
bun test ./test/experiments/review.ts ./test/experiments/competition-review.ts ./test/experiments/revision.ts
bun test test/bindings.test.ts packages/svg/test/svg.test.ts packages/lottie/test/lottie.test.ts
```

The earlier API review of the original example gallery is available in Git with `git show f411f9b:docs/review.md`.
