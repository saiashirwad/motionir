# Splice screening

We gave four independent agents the [same launch brief](brief.md) and revealed the [revision](revision.md) after saving each first cut. One GPT-6.3 Astra medium agent and one Claude Opus 5.5 medium agent used MotionIR. A second agent of each model used handwritten Canvas. Each had up to six minutes for the first cut and five for the edit, including inspection. These were author budgets, not timed speed trials.

All four used Bun, the same Skia Canvas renderer (@napi-rs/canvas 1.2.1), the same Inter files and the same logical frame dimensions. We rendered 900 frames per silent cut. MotionIR filmmakers could build scenes and select shots or map time at playback. Canvas filmmakers could compute the artwork at every frame. No renderer or engine edits were available to the filmmakers. The renderer drew the 400, 600 and 700 weights identically in a separate test of the tagline. That limits conclusions about type.

## How to judge it

Watch the films at the same size before revealing the tools. Look for the cause of the failure, how the search narrows, what the developer did and why the build recovers. Check whether a viewer can follow the portrait version without having seen the wide one.

We randomized the numbers and withheld authorship, tools and source code from the visual reviewers. The first reviewer saw 15 stills per first cut. A still can mislead. For example, the apparent 36 suspects in film 03 is an intermediate value during a countdown from 64 to 32. The reviewers were models, not an audience study. There is one attempt per model and tool, and different art direction in each film.

## What the films caught

Two default spatial checks illustrate the limits of mechanical review. At 2.715 seconds in 04, the text overlap diagnostic points at a clean failure card. At 0.746 seconds in 01 the title is entering through a mask. Both deserve a look before deciding to move anything. We ran the defaults separately on 01 because that filmmaker disabled them.

In the original 04, each slanted bar begins at zero height. Its first and last vertices coincide, so Lottie export removed the fourth vertex from the first pose but kept it in the next. The renderer drew triangles even though the export report said nothing was dropped. The [regression test](../../packages/lottie/test/path.test.ts) now requires the same four vertices throughout the morph. Static paths still use compact geometry.

![Film 04 at 13.7 seconds. The faulty Lottie triangles on the left and the fixed parallelograms on the right.](../../docs/splice-vertices.jpg)

The fraction of pixels beyond a 16-level channel difference fell from 10.56% to 0.004% at that timestamp. The comparison uses Chrome Canvas and lottie-web, separate from the Skia film render. All 12 sampled times in each MotionIR original passed the existing SVG and Lottie tolerances after the fix. These checks say nothing about unsampled moments. The films used in the blind review were unchanged.

## What survived the edit

Two fresh reviewers saw numbered frame sheets for the revised landscape and portrait cuts. One also saw a frame every quarter second from each revised landscape film. Both picked 04 in both formats. The reviewers did not play the videos in real time. The ranks below are from the first-cut reviewer and the revision reviewer with the denser samples. The other reviewer gave preferences rather than a full ranking.

| Film | Author          | First | Revised | Portrait | Original ending preserved |
| ---- | --------------- | ----: | ------: | -------: | ------------------------: |
| 01   | Opus, MotionIR  |     3 |       4 |        2 |                   180/180 |
| 02   | Astra, Canvas   |     2 |       2 |        3 |                   180/180 |
| 03   | Opus, Canvas    |     4 |       3 |        4 |                   175/180 |
| 04   | Astra, MotionIR |     1 |       1 |        1 |                   180/180 |

All 12 videos rendered 900 frames. We compared raw frame checksums from 24 seconds onward across each pair of landscape cuts. In 03 the removed diff originally faded past the scene boundary. Cleaning it up changed the first five frames of the locked ending. Every revised cut held a single image for its last 60 frames.

04 makes the result of pressing Enter visible through the returning test dots. Its plain language midpoint captions survived portrait reflow. One caveat is that the red discarded half looks like it could include the failed midpoint. 02 has an expressive opening wave, but the small test labels carry too much explanatory weight. 01 shows how a revert adds a new commit, especially clearly in portrait. 03 gives the clearest cost comparison, seven tests for 128 commits. Its sixth probe names commit 77 as `d7731ac`, then the reveal calls it `a81f3c2`. The search logic and the decorative hashes were authored separately.

The authoring evidence is mixed. Both MotionIR authors built their own helpers for keyframes and caption motion. One disabled the default checks and used an untyped keyframe wrapper. Both Canvas authors wrote their own easing and interpolation helpers. All four used visual inspection and explicit portrait layout decisions. Losing a frame at a cut was a problem of editorial intent that any renderer can expose with a frame comparison.

We repeated the Chrome export comparison at 12 times per revised cut and format. Lottie rounded some normalized color channels down, then lottie-web truncated them to the next darker byte. Preserving byte colors for solid fills and strokes reduced mean absolute error across the 48 Lottie samples from 0.49 to 0.06.

Both landscape films and 01 portrait stayed within tolerance. In 04 portrait the dense rotated bars exceeded the pixel thresholds at two SVG samples and three Lottie samples. At 4.8 seconds, 1.24% and 2.71% of pixels respectively exceeded the 16-level channel threshold. Both emitters reported no drops.

At all five failing samples, every flagged pixel had a change in the reference red channel within its 3×3 neighborhood. As a control we bypassed both compilers and drew 64 static slanted bars with identical path strings in Chrome Canvas and SVG. Even that comparison flagged 1.14% of pixels, above the 0.6% limit. Edge rasterization can explain a failure here. The control cannot rule out small geometry errors in the films.

The next useful trial would give two editors the same existing design, a locked ending and an unannounced change to an earlier event. Ask them to identify and explain every affected shot before they make the edit. Measure unintended changes separately from taste. That would test whether the scene representation helps an editor predict consequences.

## Can someone else edit the finished scene?

We serialized the four revised MotionIR scenes from 01 and 04, then put their authors' programs aside. The [editor](edit.ts) takes decoded scene data, the old and new label and a timing budget. It has no shot timestamps or film-specific layer names. It does know the Splice copy, the centered Inter treatment and the vocabulary of these films.

The new commit ID `f09de41b72ca` replaces `a81f3c2`. A direct substitution overlaps the command or clips the reveal. We measured the longer string, reduced the font size to fit the old width and recomputed the baseline and metrics. The tradeoff is a smaller identifier beside the command. An editor who needs large text should consider reflowing the line.

We predicted affected frames from layer visibility and opacity before comparing pixels. Across 3,600 source frames the shortlist contained 920 frames. Exactly 904 changed. All 16 false positives were in film 04, eight per format. No changed frame fell outside the list. This describes a single text-only patch before retiming.

The second edit condenses each film to 360 frames at 30 fps. The editor looks for five messages, allowing split text such as “BUILD” and “PASSED”. Each layer needs at least 90% opacity and an on-stage box. We also rendered frames with each relevant layer removed. We excluded layers where fewer than 4% of the pixels in their bounds changed by more than 32 levels in any RGB channel. These are experimental thresholds. They cannot establish that someone can read a message.

We kept at least 27 frames for failure, 30 for the commit, 54 for the command, 33 for recovery and 54 for the brand lockup. These are editorial choices for this test. The editor reserves consecutive frames from each message's longest qualifying span, then gives spare frames to the most compressed regions. It returns source frame numbers, rejects infeasible budgets and never invents intermediate poses. It keeps the search in order but can make the individual tests very fast.

All 20 minimum holds were met, versus two with uniform playback. The search itself has no reading constraint. This compares against a uniform speed change, not a human editor or a Canvas author. Neither creative preference nor effort was measured.

## Can one film perform the other film’s search?

In 01 the shrinking dots reveal which half the search discarded in each round. [The experiment](transfer.ts) reads their scale tracks, orders the exits and checks that each group of exits forms a contiguous half of the remaining range. The six decisions select index 42 in both formats. Film 04 originally selects 45. The first three decisions agree and the last three differ.

We applied those decisions to 04’s scene data. Each disappearing bar takes the motion of the old bar at the same distance from the cut. Each survivor moves into the corresponding slot in the next row. We reused the existing pass and fail graphics and left the entrance, shot timing, hash and ending alone. The hash is fixed copy in these fictional films, with no mapping to real commits.

For comparison we made the six booleans in 04’s original TypeScript a function argument. Across all 64 sequences in landscape and portrait, the edited scenes passed validation and matched the corresponding freshly built scenes by deep equality after JSON serialization. That includes keyframes between the displayed samples. Both routes use the same renderer.

Changing the six booleans in source is far easier. The experiment required knowledge of layer names, the shape of the position tracks, the two-bar pause and the meaning of a shrinking dot. It transfers decisions between two specific designs. The reusable part may be the sequence of events itself. A third, independently authored design would test that.
