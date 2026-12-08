# motionir: API and tooling review

Written after building the eight showcase examples and three bug examples in `examples/`. Every claim below comes from the code in `packages/*/src`, `workbench/`, `scripts/`, `test/`, or from something that went wrong while writing those scenes. Items marked **Done** have been implemented since; the rest are recommendations.

## Top 5, by impact over effort

| #   | Change                                                                          | Why                                                                                                                                                    | Effort                               |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| 1   | **Done.** A `motionir` CLI with `prove`, `frame` and `emit`, all with `--json`  | An agent currently has to write its own prove script, its own SVG-to-PNG harness and its own per-check timeout before it can see or trust anything     | Medium                               |
| 2   | **Done.** Text anchoring (`"start" \| "middle" \| "end"`) and real font metrics | Centre-only text makes every list row, label and left-aligned layout a hand-tuned guess, and the checks reason about widths the renderer does not draw | Small for anchor, medium for metrics |
| 3   | **Done.** A prove budget, progress, and a reason for every non-proof            | One `prove` call ran for nine minutes with no output; "bounded" and "unknown" say nothing about which construct caused them                            | Small to medium                      |
| 4   | **Done.** Enter/exit and one-shot triggers on choices                           | A choice can only interpolate between states, so bursts, shakes and draw-ons need nested-group tricks or cannot be built at all                        | Large                                |
| 5   | **Done.** A `settled(choice)` predicate and a `fits(text, box, padding)` rule   | The two checks designers ask for most ("fits when at rest", "label has padding") have no direct spelling today                                         | Small                                |

The rest of the document expands these and lists the smaller items.

## a. API surface

### Footguns hit while writing examples

**Text is always centre-anchored.** `packages/svg/src/render.ts` hard-codes `text-anchor="middle"` and `TextProps` has no alignment. The old checkout example shows the cost: "Runner 2" and "Qty 1" are meant to share a left edge and do not. All eight new examples are centred compositions because of this. **Done**: `text(id, { anchor })`, in every target and in the proved box.

```ts
g.text("name", { content: "Runner 2", offset: [-74, 62] });
```

```ts
g.text("name", { content: "Runner 2", offset: [-120, 62], anchor: "start" });
```

**Text width is `0.56 × fontSize` per character** (`estimateTextSize` in `evaluate.ts`). Proofs about fit and collision are proofs about that estimate. `scene({ measureText })` exists but nothing ships a measurer. Ship one backed by real font tables, and record in the IR which measurer produced the baked `metrics`. **Done**: widths are summed glyph advances of the bundled Inter and Noto Sans JP, and each text layer records its family stack, baseline and a box per content. Digits are proportional, so a counter's width now changes with its value; tabular numerals are not offered.

**Group bodies must return a plain object.** Returning a layer ref from an arrow body throws `group return key "ref" collides with LayerRef` at build time. It happened twice (`like-button`, `thermostat`). Either accept a single ref as the return value or make the type reject it; today it type-checks as `never` only at the use site.

**Radial gradients are circular in bounding-box space of the larger side.** A `radial([0.5, 0.5], 0.5, …)` on a non-square ellipse shows a hard edge (seen in `submit-button` and `now-playing`). The fix was a square ellipse plus `scale`. Either define the radius per axis or document the rule and validate it.

**Discrete values switch at the first instant of a transition** (`pick` in `evaluate.ts`: `u <= 0 ? a : b`). A label therefore appears at full size while its button is still small. This is defensible but undocumented, and there is no way to say "switch at the midpoint" or "switch at the end".

**Opacity on a container is applied per layer in the canvas renderer.** A fading group shows its lower children through its upper ones (the spinner through the button face in `submit-button`). SVG and Lottie composite the group. The three renderers should agree, and the difference should at least appear in `capabilities`.

**Strokes have butt caps and mitre joins only.** There is no `cap` or `join`, and no stroke trim. Every tick and cross in the examples is built from rotated rounded rects, and every progress arc from rotating paths behind wedge-shaped clips (`thermostat`, `upload`).

**`speedLimit` reports px/s but reads like px/frame.** The option is `max` with an `over` window; the unit is only visible in the failure message.

### Missing primitives

| Primitive                           | Evidence                                                                                                                                           | Sketch                                                                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Enter/exit and triggers on a choice | **Done.** `s.since(id, choice, { edge: "enter" \| "exit", value, duration })` drives the burst in `like-button` and error shake in `submit-button` | `s.since("pop", state, { edge: "enter", value: "on", duration: 0.6 })` giving a clock that starts at `0` on enter/exit and rests at `duration` |
| Per-property transition timing      | One `transition` and `ease` per choice; the like fill wants overshoot while its sparks want ease-out                                               | `state.match(cases, { ease, delay, duration })`                                                                                                |
| Derived numbers                     | Brightness cannot scale a rotation or an offset; only `scale` and `opacity` multiply, and only by nesting groups                                   | `mul(range, binding)`, or keyframes whose values are bindings                                                                                  |
| Range to text                       | `lamp`, `upload`, `thermostat`, `now-playing` each generate 15 to 37 step keyframes to print a number                                              | `content: format(range, (v) => \`\${v}%\`, { step: 5 })`                                                                                       |
| Stroke trim, caps, joins            | Above                                                                                                                                              | `stroke: { cap: "round", trim: [0, progress] }`                                                                                                |
| Text layout                         | Anchor, max width with wrap or ellipsis, tabular numerals                                                                                          | `text({ anchor, maxWidth, overflow })`                                                                                                         |
| Shadow and blur                     | Every "glow" is a radial-gradient ellipse                                                                                                          | `shadow`, `blur` as paint-level effects with target handling notes                                                                             |
| Loop phase                          | Staggered typing dots needed shifted keyframe times                                                                                                | `loop(id, { period, phase })`                                                                                                                  |
| Choice-driven clocks                | `parent` on `span`/`loop` accepts a clock or range, not a choice                                                                                   | Covered by triggers above                                                                                                                      |

### Remove, merge, rename

- **Merge `group` and `clip`.** They differ by one optional aperture. `group(id, { clip: { size, radius } }, body)` removes a layer kind and the question of which one to reach for.
- **Make the scene the unit, not the file.** `workbench/load.ts` and `scripts/emit.ts` both find "the first export with `ir`" and "any exported array of checks". Attach checks to the scene (`scene(opts, build, checks)` or `scene(...).checks(refs => [...])`) so there is one export and no convention to rediscover.
- **Drop the `is`/`shown`/`has` triple or document it.** Three near-synonyms for "this layer counts right now" with different meanings; `overlaps` needs all of them.
- **`readableSize()` takes no layers.** It is scene-global while every other rule names its subjects. Give it the same `layers` option as `legible`.
- **`within` on a tuple property takes a pair of pairs** (`[[0, 0], [1, 1]]`), which oxfmt explodes to five lines each time. Accept `{ x: [a, b], y: [c, d] }`.
- **`time` is both an exported clock and a reserved id string.** Keep the clock, stop exporting the string.
- **Colour inputs are stringly typed.** `\`#\${string}\``accepts`"#zzz"`. Validate in `hex` and report the layer.
- **`OPEN.md` still lists Lottie as an idea** although `packages/lottie` ships. Keep the open list honest or delete it.

### Prover ergonomics

What the examples ran into, with the construct that caused each:

| Symptom                                  | Cause                                                                                                          | Where                                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| "bounded" on `inside`/`apart`/`width`    | Subject sits inside a clip whose size or children move with a choice; bounds are intersected with the aperture | `submit-button`, `like-button` counter                        |
| "unknown" after 200k cells, or no return | The same param feeds two nested scales, or an offset and a scale, in one expression                            | `lamp` thumb stretch, `now-playing` equaliser, `rating` stars |
| "unknown" on `legible`                   | Four-way colour mix where the per-channel maximum colour fails contrast although every real mix passes         | `submit-button` single surface                                |
| `speedLimit` fails by construction       | Any range in the path: the counterexample is a `set` inside the window                                         | `onboarding`                                                  |
| Fail on text fade-in                     | Opacity on text but not on its background                                                                      | `submit-button` caption                                       |

Recommendations:

1. **Say why.** A non-proof should name the layers, params and operation that defeated the solver ("product of two scales both reading `power`"). The data is in `reads`/`footprint` already. **Done** for the obligation, the limit and the loosest layers and params (`dot.offset driven by side`); the operation is not named yet.
2. **Budget and progress.** `prove(scene, checks, { budgetMs, onProgress })`, and a per-check `ms` in each outcome. The 20000-region cap in the README did not stop a nine-minute run. **Done** as `stop` in the core and `--budget` with a per-check `ms` in the CLI; there is no bounded pass.
3. **Track correlation for the common cases.** Affine forms over transition weights would prove `a(u) · b(u)` and "offset and scale from the same choice" exactly; `lin.ts` already does this for sums.
4. **Clip-aware rules with an opt-out.** `inside(layer, box, { ignoreClips: true })` or a `geometry(layer)` accessor for unclipped bounds.
5. **Colour mixes as convex hulls, not boxes.** Contrast against a mix is bounded by its vertices for most palettes; check vertices first and split only when that is inconclusive.
6. **`speedLimit` should exclude range sets explicitly** (as its doc says it assumes) so it is provable on range-driven scenes.

## b. Tooling and the agent feedback loop

### What exists

- `bun run emit <file>` writes SVG, Lottie and an HTML preview, and prints one line per target.
- `bun run workbench` serves a UI with inputs, a timeline, proofs and counterexample replay, plus `/api/examples/:name` returning the proved scene as JSON.
- `prove`, `at`, `intervals`, `track` as library calls. Sources for every layer are recorded (`scene.sources`).

### What an agent had to build to use it

- A `bun -e` one-liner to call `prove` and print outcomes.
- A script that emits SVG for a list of `{ params, events, time }`, pauses SMIL with `setCurrentTime`, and screenshots a grid in headless Chrome.
- A wrapper that proves each check in a subprocess with a timeout, because one slow check blocks the report.
- Module-resolution workarounds, because scratch scripts outside the workspace cannot import `motionir`.

### Recommended CLI

One binary, every command with `--json`, exit code non-zero on error-severity failure.

```sh
motionir prove examples/lamp.ts --json --budget 5s
motionir frame examples/lamp.ts --at 1.2 --set brightness=10 --choose power=off@1.0 -o lamp.png
motionir sheet examples/lamp.ts --states auto -o lamp-sheet.png
motionir emit examples/lamp.ts --target svg,lottie --strict
motionir describe examples/lamp.ts --json
motionir watch examples/lamp.ts
```

- **`prove --json`** prints per check: status, scope, ms, layers, source location of the check and of each layer, the counterexample trace, the failing intervals, and the reason for any non-proof.
- **`frame`** rasterises one trace to PNG with no browser. `canvas.ts` already draws to a Canvas 2D context; a server-side canvas makes this a thin wrapper. This removes the single slowest step in the loop.
- **`sheet`** renders a contact sheet: every settled combination of choices (capped), range extremes, mid-transition frames for each choice edge, and every counterexample frame with the offending layers outlined. `--states auto` is the default an agent wants.
- **`describe`** prints the layer tree, params with their values and transitions, clocks, which properties each param drives, and target handling notes. This is the "what does this scene do" answer without reading the source.
- **`watch`** re-proves only checks whose `reads` intersect the changed bindings, and reprints the JSON.

### Errors

- `SceneError` paths are IR paths (`layers.button/icon/heart`). Add the recorded source location (`examples/like-button.ts:164:62`), which `caller()` already captures.
- Failure messages should carry numbers. The bug examples report `condition is false` for `width(label).le(width(pill).sub(32))`; it should say `251 ≤ 184 is false`. `legible` already does this well ("contrast 2.75, needs 4.5"). **Done**: `width(pill) - 32 >= width(label) is false: 184 < 234.688`.
- `Outcome` should include the check's own source location so an agent can jump to it.
- Validation should catch what currently renders wrong silently: non-square radial fills, negative sizes from overshoot eases, a body returning a ref.

### Workbench

- Deep links for state: `/lamp?power=off&brightness=10&t=1.2` and `/lamp?proof=3` to open at a counterexample. Today the route is `/:name` only, so a screenshot can only show defaults at an arbitrary time.
- A "copy trace as JSON" and "copy as CLI flags" on the events panel.
- Proof rows truncate labels at about 28 characters with no tooltip; widen or wrap.
- Group proofs by layer, and show per-check time.
- A filmstrip mode (the `sheet` output) beside the single stage.
- `serve.ts` reads only `examples/`. Accept a path or glob so a scratch scene outside the repo can be opened.

### Reference for agents

- A generated `llms.txt`: every export with its signature and a two-line example, the list of properties and which are animatable, the semantics that are not in the types (discrete switch instant, centre origin, opacity inheritance, bounds under clips and rotation), and a "what the prover can and cannot decide" table like the one above.
- The README lists `map/forEach/flatMap/push` nowhere and the earlier brief mentioned them as Scope methods; they do not exist. A generated reference cannot drift this way.
- Type-level guidance: make `keyframes` reject discrete values with non-step eases, make `match` exhaustive unless `default` is given (it is silently partial today), and brand px/s versus px.
- Ship the examples as the cookbook, each opening with the checks it demonstrates.

### The one-loop target

Write the scene, run one command, read one JSON document and one PNG:

```sh
motionir check examples/lamp.ts --json --sheet lamp.png
```

returning proof outcomes with reasons, target handling, the describe summary, and a contact sheet that already includes the counterexample frames. Under two seconds for a scene the size of these examples (their proofs take 17 to 120 ms; the time today goes to process start-up and the browser).

## c. Where verification earns its place

Each scenario is something a screenshot of the settled states, or a unit test at sampled times, would pass.

| Scenario                    | What goes wrong                                                                                 | Covered today                                                                                                         | Missing                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Theme cross-fade            | Text and surface both interpolate and meet at mid-grey; contrast drops to 2.75 for a few frames | Yes: `legible`. See `examples/bug-theme-fade.ts`                                                                      | A hint in the failure ("both fills read `theme`")                                              |
| Localisation                | The German label is wider than the compact button; only one of six combinations fails           | Yes: `fits` with real metrics. See `examples/bug-locale-overflow.ts`                                                  | A locale-pack input type                                                                       |
| Overlapping arrivals        | Two independent toasts are apart in all four settled states and collide while one is in flight  | Yes: `apart`. See `examples/bug-toast-overlap.ts`                                                                     | Nothing; this is the strongest case                                                            |
| Interrupted transitions     | A user reverses a toggle mid-flight; values continue from in-flight                             | Yes: trace model and `settled(choice)`                                                                                | Nothing                                                                                        |
| Dynamic text                | A counter goes from 9 to 10 to 1,000 and outgrows its badge                                     | Partly: enumerated strings only                                                                                       | String-set or length-range inputs (`text("count", { oneOf } \| { maxChars })`)                 |
| Touch targets               | A morphing button passes through a 30px-wide state                                              | Yes: `width(...).ge(44)`                                                                                              | A named rule `touchTarget(layer, 44)`                                                          |
| Reduced motion and flashing | Large fast movement, or luminance flicker above 3 Hz                                            | `speedLimit` only, and not with ranges                                                                                | `flashLimit`, `motionBudget`, a reduced-motion variant check                                   |
| Target fidelity             | Lottie approximates a conic gradient; canvas composites group opacity differently               | Emit reports list handling; `test/fidelity.test.ts` pixel-compares SVG and Lottie against Canvas across every example | Checks over targets: "no approximations", and cross-target pixel diff at counterexample frames |
| Reading order and focus     | An element is visible but covered                                                               | `hit` exists on `Frame`                                                                                               | `unobscured(layer)` as a rule                                                                  |
| Text over imagery           | Label over a gradient or photo                                                                  | `legible` with one named background                                                                                   | Worst-case contrast over everything actually beneath, including gradients' stops               |

Rule packs follow directly: an accessibility pack (`legible`, `touchTarget`, `readableSize`, `flashLimit`), a layout pack (`fits`, `apart`, `onStage`, `unobscured`), and a motion pack (`speedLimit`, `settled` duration bounds). Each should be one import and one line per scene.

## The bug examples

Three components in `examples/bug-*.ts`, each with three failing checks labelled `BUG:` beside checks that pass. Every counterexample is a trace the workbench replays: open the example, select the failing proof.

| Example               | Bug                                                      | Counterexample                                                                         | Why review and screenshots miss it                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bug-theme-fade`      | Title contrast drops to 2.75 while the theme cross-fades | Choose `dark` at 1.61 s; fails from 1.71 to 1.82 s                                     | Both themes pass at rest. The dip lasts about 110 ms and exists only because text and surface interpolate together                                                                                                           |
|                       | Accent ring pokes out of its tray                        | Choose `violet` at 1.55 s, then `blue` at 1.80 s; fails from 2.01 to 2.04 s            | A single spring overshoots 8.6 px and the tray allows 9.2 px, so every direct change passes. Only a second tap near the peak of the first carries the overshoot far enough. It needs two events 250 ms apart and lasts 30 ms |
|                       | Title touches the hint                                   | `textScale` above about 1.499                                                          | Fine across the first 99.8% of the range. A reviewer checks 100% and perhaps the maximum of a different component                                                                                                            |
| `bug-locale-overflow` | Button label overflows                                   | `locale=de` with `layout=compact`                                                      | One of six locale and layout combinations. English and Japanese fit both layouts; German fits the regular one                                                                                                                |
|                       | Savings chip touches the price                           | `locale=ja`, choose `yearly` at 1.61 s; fails from 1.82 to 1.93 s                      | Needs the widest price string and the overshoot of the chip's spring at the same moment. At rest every locale clears it                                                                                                      |
|                       | Savings label overflows its chip                         | `discount=100` while `yearly`                                                          | Every value from 0 to 95 has at most four characters. Only the maximum gains a fifth                                                                                                                                         |
| `bug-toast-overlap`   | Toasts overlap                                           | `sync=shown`, then choose `upload=done` at 6.00 s; fails from 6.08 to 6.29 s (~210 ms) | All six settled combinations are apart. The upload toast crosses the upper slot on its way down                                                                                                                              |
|                       | Upload label leaves its toast                            | `uploading` to `done` at 6.22 s; fails from 6.22 to 6.27 s (~48 ms)                    | Text switches at the first instant of a transition while the toast is still narrow. `hidden` to `done` is fine because the hidden toast is already wide                                                                      |
|                       | Spinner dots collide                                     | First at 7.05 s with no input at all                                                   | The two orbits have periods of 2.0 s and 2.2 s, so they start opposite and drift together. A three-second preview never reaches it                                                                                           |

Two things these make concrete. First, the failures are narrow in different dimensions (a time window, a pair of inputs, a band of a range, a pair of events, a multiple of two periods), and no fixed test matrix samples all of them. Second, the passing checks in the same files matter as much: they show the rest of the component was proved, not just screenshotted.

What the examples exposed about the tool:

- Arithmetic checks fail with `condition is false`. The label and button widths should be in the message. **Done.**
- The counterexample for the discount bug carries an unrelated `set` event. Traces should be minimised over events as well as params. **Done** for settled range endpoints (`variants()` now checks `[span.lo, span.hi]` directly without synthesizing a `set` event).
- The spinner collision is reported for a toast that is off stage unless the check is wrapped in `is(sync, "shown").implies(...)`. A `visibleOnStage(layer)` guard, or rules that ignore off-stage layers by default, would remove that boilerplate.

## Smaller items

- `scripts/emit.ts` always writes all targets and an HTML page that loads lottie-web from a CDN; make the preview optional and offline.
- `emit` output is ignored by git but `bun run emit` leaves `out/` behind; add `--out`.
- `scripts/bench.ts` and the core tests depended on showcase examples; they now use `test/fixtures/`. Keep fixtures and showcase separate.
- The workbench default example is a string constant in two places (`workbench/routes.ts`, `workbench/ui/app.ts`); derive it from the example list.
- `graph.test.ts` forbids comment lines in examples. The examples are the documentation; a one-line header naming what each demonstrates would help more than it costs.
- `Scene.refs` is the only way to name layers in checks, and group members must be threaded out by hand through every level. A `scene.layer("card/toggle/thumb")` lookup typed from the id strings would remove most of the `return { … }` plumbing.
- Line count: the showcase files run 258 to 408 lines, largely because oxfmt at 80 columns puts each prop on its own line. A terser prop form for the common case (`rect(id, size, fill, { … })`) would roughly halve them.
