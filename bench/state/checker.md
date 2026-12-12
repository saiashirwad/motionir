# Can `apart` find a known collision?

Run `bun bench/state/checker.ts` from the workspace root. The script prints false pass counts, the fixed positions it missed and selected controls. It checks each known witness with `at(...).holds(...)` and replays every counterexample returned by `runChecks`.

## Ground truth

Two axis-aligned squares of side `s` share a lane at y = 10. One stays at x. The other moves linearly from 10 to 410 on a 420 × 40 stage. Its center is `10 + 400u`, where u is either time in seconds over one second or a static range parameter in [0, 1] initialized to zero. For every x tested the squares coincide at `u = (x - 10) / 400` and overlap whenever `|10 + 400u - x| < s`. Moving the fixed square to y = 30 keeps them apart throughout.

Each sweep advances x by 20 pixels. The second sweep shifts the centers by 7 pixels and shrinks the overlap window tenfold to test sensitivity to sample placement. These are deliberately constructed cases. The counts do not estimate the probability of missing a collision in an arbitrary scene.

## False passes out of 19 known collisions

| Driver | Side | Fixed x        | Baseline at `6953b4c` | Revised search |
| ------ | ---: | -------------- | --------------------: | -------------: |
| Time   |   10 | 30 through 390 |                     2 |              0 |
| Time   |    1 | 37 through 397 |                     1 |              0 |
| Range  |   10 | 30 through 390 |                    18 |              0 |
| Range  |    1 | 37 through 397 |                    19 |              0 |

At baseline, both drivers detected the centered collision at x = 210 and passed the separate-lane control. Two examples isolate different causes.

- **Time.** With x = 30 and side 10, overlap lasts from 25 to 75 ms. At 50 ms the bounds coincide. The first two grid samples pass, and the closest sample is the first. The solver refined only interior minima, so it missed this collision and its mirror at x = 390.
- **Range.** With x = 110 and side 10, the collision spans (0.225, 0.275). The sampled values 0, 0.5, 0.9999 and 1 all pass. Changing only the initial value to 0.25 turned the result into a failure. A narrower case at x = 123 and side 1 spans (0.28, 0.285). Time caught it and range missed it.

The revised search refines minima at the ends of each time interval and searches a single range parameter at selected timeline knots. It found all 76 sweep collisions, including the three near the time boundaries. It also caught the narrower x = 123 case with either driver and kept both separate-lane controls passing.

## Remaining false pass with two drivers

In the `mixed` rows, one square moves vertically at x = 110, from y = 30 to 10 and back to 30 over one second. The other stays at y = 10 with x = 10 + 400p. Both have side 10. They overlap for `0.25 < time < 0.75` and `0.225 < p < 0.275`.

The revised search catches this at the middle keyframe. In the `crossing` rows the vertical motion instead goes straight from 0 to 20 with no middle keyframe, and the squares have side 1. At time 0.5 and p = 0.25 their bounds coincide. Point evaluation confirms the violation. With p initialized to zero, the checker still returns `pass`. Its extra range search sees separated lanes at both time endpoints, and the original parameter samples miss the horizontal overlap. Initializing p to 0.25 yields `fail` for the same domain. The single-driver results therefore provide no guarantee of coverage across time and parameters together.
