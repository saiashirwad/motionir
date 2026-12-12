# What does the eye contribute?

Run `bun test ./test/experiments/detail-review.ts` with Chrome installed. Inspect `out/critique/detail.png` for magnified crops. The top row shows the 12-second original and the bottom row shows the seven-second cut. Each row uses the frame where the existing eye makes the least difference.

The eye changes color with the sky. The head changes color when the lighting wipe reaches it. The two events drift apart, so a pale eye briefly sits on ivory feathers.

Render a crop twice, once with the eye and once with that layer hidden. Measure the largest absolute pixel difference in luma on a 0–255 scale. Scan both films at 30 fps at native resolution. Each value below is the minimum across that version's frames. The minima can occur at different times.

| Film | Original minimum |    When | Synced minimum | 150 ms late |
| ---- | ---------------: | ------: | -------------: | ----------: |
| 12 s |               42 | 3.033 s |            165 |           0 |
| 7 s  |               37 | 1.500 s |            223 |           0 |

To generate the proposed edit, sample the head underneath the eye every 100 ms. Refine each crossing of 130 luma by bisection. Switch the eye between ivory and ink at those two times, leaving all other tracks intact. Delaying both switches by 150 ms makes the eye disappear in some frames.

Repeat within 400 ms of each crossing at half resolution, with a half-frame sampling offset, and with both changes. In all eight comparisons the synced eye has at least twice the original's minimum contribution. A maximum can reward one bright pixel even if the rest of a feature vanishes. This test assumes a named detail intended to stay visible against two tones. It cannot tell whether the abrupt color switch feels good in motion, and it would penalize an intentional blink. The edit only exists in the experiment.
