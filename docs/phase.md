# Phase / Shift

Sixteen points oscillate at different rates. A point sounds a note whenever its center crosses the horizontal line. Try the two chord buttons, then put the line somewhere else. The points follow the same paths in every version.

Run `bun test/experiments/phase/build.ts` and open `out/phase/Phase-Shift.html`. The file contains the player, the bundled Inter faces and their license. The workbench and vector exports play the picture only.

## Ask for a chord at a particular moment

At six seconds, eight points share the center line. At eight seconds, ten line up around y = 471.05. The [scene](../examples/phase.ts) finds the most common reachable height at the requested instant. The line can move between y = 224 and 496. At the start all the points are above this region, so the query returns no candidate.

```ts
const chord = chordAt(phase.ir, 8);
if (chord) {
  const edit = instrument({ bridge: chord.bridge });
  const notes = score(edit.ir);
}
```

Moving the line changes the rhythm throughout the piece. It cannot move a single chord while preserving all the others. The search groups centers rounded to a millionth of a scene unit. The example's points cross the line at speed, so sharing a height means sharing an attack. A point resting on the line would need a separate rule.

## How the music follows the picture

The builder first draws the points and line. For each point, `intervals` finds the spans where its center is below the line. Both ends of each span become note times. These events drive the rings in the final scene and a [stereo synthesizer](../test/experiments/phase/sound.ts). The leading strand and its trailing copies interpolate sampled paths. Sound follows the points themselves, so the path sampling rate doesn't set the musical timing.

The interactive player keeps the ribbon scene loaded and updates only the bridge, rings and points. All sixteen voices share the same symmetric easing, so the player finds the crossing fraction on the first swing and applies it to each half swing. It queues 200 ms of audio at a time. A line edit replaces future strikes while notes already playing ring out. If the voices acquire different easings, revisit this shortcut. The timing tests compare the live score with the full interval query at five line positions.

The scene data contains the geometry. The example supplies the naming convention, pitches and timbres. Rebuilding the score from the finished IR needs that mapping. Neither the library nor its vector emitters gained an audio format.

## What we checked

Run `bun test test/phase.test.ts` for the [timing experiments](../test/phase.test.ts). The central line has an independent reference because each crossing occurs on an odd quarter turn. All 336 note times match within a microsecond. Moving the line and shortening the piece to 16 seconds preserves the order and scales the times. Delaying only the eighth point by 120 ms leaves exactly 20 stale cues. Recomputing the score shifts those 20 and leaves the other 316 untouched. That test edits the oscillator clock directly and checks the note list. Rebuild the scene to regenerate dependent artwork.

Run `bun test ./test/experiments/phase/review.ts` with Chrome for the stereo buffer and [seven sampled comparisons](../test/experiments/phase/review.ts) against SVG and Lottie. The tests cover these motions and sample times. They do not measure speaker latency, judge the music, or guarantee every crossing for arbitrary scenes.
