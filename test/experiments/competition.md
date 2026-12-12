# What moves when the swallow pauses?

Run `bun test ./test/experiments/competition-review.ts` with Chrome installed. Open `out/critique/competition.png` and follow the small ivory bird at upper right across each row. In the middle row it moves left as the swallow reaches the top of its wingbeat. In the bottom row it flaps in place. The two six-second frames are pixel-identical before annotation.

The middle row doubles the flock's size and slides it 520 scene pixels in 400 ms. The bottom row keeps the larger flock at the midpoint. The top row is the original [Penumbra](../../examples/kinetic.ts).

At 480 × 270, sum squared changes in normalized luma over each 50 ms interval during totality (5.7–6.3 s). Count the swallow wherever its isolated render has alpha in either frame. The cyan box marks the strongest 80 × 90 region clear of that mask, with half-tile strides. Rank intervals by the box sum divided by the swallow sum. Simply counting pixels changing by over 40 luma levels picked the waves in all three versions.

| Sampling     | Peak interval end | Original | Crossing | Held |
| ------------ | ----------------: | -------: | -------: | ---: |
| From 5.700 s |           6.000 s |     0.93 |     1.83 | 0.93 |
| From 5.725 s |           5.975 s |     0.43 |     0.89 | 0.43 |

Both passes locate the flock in the crossing and the waves in the other two. A cutoff at 1 would miss the crossing on the second pass. Inspect the neighboring frames before deciding whether to delay the crossing. A purposeful pause inflates the ratio, a brightness change can register without motion, and a static distraction can escape it. This single staged comparison supplies no evidence about where viewers look.
