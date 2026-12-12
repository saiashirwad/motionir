# MotionIR

MotionIR is a TypeScript toolkit for creating motion graphics that agents can inspect, verify, and repair before exporting.

[![Penumbra. A swallow crosses an eclipsed sun above a sea of curves.](docs/penumbra.jpg)](examples/kinetic.ts)

[Penumbra](examples/kinetic.ts) is a 12-second loop. The bird's wings change shape, its lift and flight path add together, and the sky changes color as the moon moves across the sun. The scene includes a direction for the shot that doubles as a check. During totality, keep the bird's eye within half a lunar radius of the center.

## Try it

From this checkout with Bun installed, run the following commands.

```sh
bun install
bun run workbench
```

Open [the workbench](http://localhost:4321) to scrub the scene. To inspect the eclipse and compile both vector formats, run these commands in a second terminal.

```sh
bun run motionir check examples/kinetic.ts
bun run motionir frame examples/kinetic.ts --at 6 -o out/eclipse.png
bun run motionir emit examples/kinetic.ts --strict --json
```

For a failure you can replay, run `bun run motionir check examples/bug-diagram-overlap.ts`. It exits with code 1 by design. Run `bun run motionir frame examples/bug-diagram-overlap.ts --check 1` to see the first collision. Frame rendering needs Chrome or Chromium.

## What a check tells you

A failure gives you a time and inputs that reproduce it. A pass means the checker found no violation in the states it searched. Brief events and combinations of continuous inputs can escape the search.

Canvas draws the evaluated scene. The SVG and Lottie compilers report what they baked, approximated or dropped. Strict mode rejects drops. Compare frames and watch the exported motion before judging composition, rhythm or fidelity.

## Finding the frame worth looking at

![The same pose at 3.15 seconds. The original gray silhouette blends into the sunset on the left. A band of light moves across the bird on the right.](docs/penumbra-light.jpg)

Both versions pass the scene checks. The first loses the bird against the sunset. Rendering the bird and backdrop separately helped find the moment to revisit. The second version lets the eclipse travel across the feathers from beak to tail. [Run the comparison](bench/state/reframe.md#finding-the-weakest-silhouette).

## Experiments

- [Splice launch film trial](bench/film/README.md) compares four independent filmmakers using MotionIR and handwritten Canvas on the same brief and a surprise revision.

- [Phase / Shift](docs/phase.md) turns motion into music. Choose when a chord should land and the scene finds where to put the line that plays it.
- [Two cuts of Penumbra](docs/review.md) compares a seven-second edit with uniform playback, looks for competing motion and measures how much of the animation survives export. Open `kinetic` and `penumbra-short` in the workbench to inspect both timelines.
- [Reframing a moving subject](bench/state/reframe.md) compares two agents editing the same shot with different feedback.
- [Searching for collisions](bench/state/checker.md) includes a reproducible false pass.
- [Agent reference](docs/llms.md) covers authoring, querying, checks and exports.

MotionIR grew out of [Svjeez](https://github.com/saiashirwad/svjeez). Run `bun run check` and `bun run fmt:check` to verify the checkout.
