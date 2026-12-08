# motionir

An IR for 2D motion, derived from [svjeez](https://github.com/saiashirwad/svjeez). An early prototype. Agents write a scene, programs query and prove things about it, and target compilers lower it into Canvas, SVG, or Lottie. The scene is plain JSON: every value at every moment is described, not sampled, so facts are lookups over intervals of time and properties can be proven over all time and inputs, with a counterexample when they fail.

## Packages

- `motionir` (`packages/motionir`): core IR, authoring DSL, expression language, interval query engine, prover, Canvas 2D renderer, and the shared target contract; synchronous, with no dependencies
  - `motionir`: author scenes (`scene`, `keyframes`, `time`, `easing`, `cubic`, `hex`, `solid`, `linear`, `radial`, `conic`, `path`), `capabilities`, `SceneError`, and the IR types
  - `motionir/expr`: composable predicates and rules (`onStage`, `inside`, `apart`, `fits`, `within`, `legible`, `readableSize`, `speedLimit`, `overlaps`, `gap`, `shown`, `has`, `is`, `settled`, `says`, `contrast`, `and`, `or`, `not`, `now`, `clock`, `prop`, `left`, `right`, `top`, `bottom`, `width`, `height`, `centerX`, `centerY`, `opacity`, `scaleX`, `scaleY`, `chars`, `pick`, `delay`, plus fluent arithmetic, comparison and logic methods)
  - `motionir/query`: `at`, `intervals`, `track` (all accept `Scene` or `SceneIR`)
  - `motionir/prove`: `prove`, `proveCheck`, `summarize`, `check`
  - `motionir/ir`: what boundaries need to check and rebuild plain data: `validateIR`, `traceIssues`, `freeze`, `properties` (every property name), and the expression constructors and guards (`mkNum`, `mkBool`, `mkRule`, `isNum`, `isBool`, `isPredicate`, `channels`)
  - `motionir/fonts`: the bundled faces `inter` (400, 500, 600, 700) and `notoSansJP` (400, 700), `parseFace` to read another TrueType font's tables into a `Face`, and `facesOf(ir, faces)`, the faces a scene's text draws with; the font files are `motionir/fonts/*.ttf`
  - `motionir/canvas`: `draw` to a Canvas 2D context
  - `motionir/target`: shared compiler contract (`Target`, `EmitOptions`, `EmitReport`, `EmitResult`, `Handling`, `FeatureNote`)
- `@motionir/svg` (`packages/svg`): declarative SVG + SMIL compiler (`emit`, `target`, `supports`)
- `@motionir/lottie` (`packages/lottie`): Lottie / Bodymovin v5 JSON compiler (`emit`, `target`, `supports`)
- `@motionir/effect` (`packages/effect`): the core's boundary with `effect`
  - `@motionir/effect`: the `SceneLoader` service, which imports a module afresh whenever it changes and finds its scene and checks (`SceneLoadError` otherwise), and the `Prover` service, whose `outcomes(scene, checks, budget)` streams each check as `{ outcome, ms }`, timed and stopped at the budget on Effect's `Clock`
  - `@motionir/effect/schema`: `SceneIRSchema`, `SceneSchema`, `CheckSchema`, `OutcomeSchema`, `TimedSchema`, `EmitReportSchema`, `sceneModule` (the scenes and checks among a module's exports) and `decodeIR`, an Effect that fails with a `SchemaError`; browser-safe, and annotated with the core types
- `@motionir/cli` (`packages/cli`): the `motionir` command line, an Effect program

## Author

```ts
import { keyframes, linear, path, scene, time } from "motionir";
import { apart, gap, onStage } from "motionir/expr";
import { check, prove } from "motionir/prove";

const card = scene({ size: [400, 200], duration: 2 }, (s) => {
  const mode = s.choice("mode", ["compact", "wide"], { transition: 0.3 });
  const panel = s.clip("panel", { size: [200, 100], radius: 12 }, (g) => {
    g.rect("bg", {
      size: [200, 100],
      fill: linear(
        [0, 0],
        [1, 1],
        [
          [0, "#1e1b4b"],
          [1, "#312e81"],
        ],
      ),
    });
    g.text("title", { content: "Hello", fontSize: 24, fill: "#fff" });
  });
  const tag = s.rect("tag", {
    size: mode.match({ compact: [40, 20], wide: [120, 20] }),
    offset: keyframes(time, [0, [60, 160]], [2, [340, 160]]),
  });
  const arc = s.path("arc", {
    segments: path().arc([0, 0], 14, -90, 180),
    stroke: { color: "#fff", width: 2 },
  });
  return { panel, tag, arc, mode };
});

const checks = [
  check("tag stays on stage", onStage(card.refs.tag)),
  check("tag clears the panel", apart(card.refs.tag, card.refs.panel)),
  check(
    "tag keeps 8px from the panel",
    gap(card.refs.tag, card.refs.panel).ge(8),
  ),
];
```

## Query, prove, and emit

```ts
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import { overlaps } from "motionir/expr";
import { prove } from "motionir/prove";
import { at, intervals } from "motionir/query";

const frame = at(card, { time: 1, params: { mode: "wide" } });
frame.bounds("tag");
intervals(card, overlaps("tag", "panel")).during;

const report = prove(card, checks);

const svg = emitSvg(card, { params: { mode: "wide" } });
const lottie = emitLottie(card, { params: { mode: "wide" }, fps: 60 });
```

Each target implements the `motionir/target` contract: every lowered feature is either drawn natively (`native`), baked to samples (`baked`), approximated (`approximated`), or dropped (`dropped`), and reported in `result.report`, whose `ok` is false when any feature was dropped.

Checks are composable expressions over time, not sampled predicates. `prove` lowers each check to obligations and works out which params each one reads. It then proves each obligation over regions of param state rather than enumerated scenarios: a choice starts free (any value, any history), and a region splits it by value, into settled or in-flight, by how long ago it was chosen, and by what it was moving from; a range starts as its whole `[min, max]` span and is bisected. An interval solver bounds the expression over spans of time within each region and splits time only where that helps, so a pass holds at every instant, not just at samples, up to each comparison's tolerance (1e-6 unless given, as in `x.le(y, 0)`).

An outcome is `pass`, `fail` or `unknown`, and carries the `source` of its check. `pass` means proved: the check holds for every settled combination of params, any range values changing at any time, and any number of `choose` events at any times and in any order, including simultaneous and interrupted transitions and one-shot `since` triggers, for t in `[0, duration + longest transition or trigger duration of the params read]`. A transition that keeps going continues from the value in flight, which is always a mix of the param's case values when its ease stays within [0, 1], so a whole history fits in a few regions. `settled(choice)` holds when no transition on `choice` is in flight, letting a check scope itself to rest states (`settled(state).implies(...)`). `fits(layer, box, { padding })` checks a layer's unclipped size plus `2 * padding` against a container's size and reports exact pixel widths or heights when it fails. `speedLimit`'s window assumes no range `set` inside it. There is no bounded or partial pass: one region or span of time left undecided makes the obligation `unknown`. A check passes when all its obligations pass, fails when any fails (even after another stayed unknown), and is otherwise unknown.

`fail` carries a counterexample trace with the fewest events found, replayed through the point evaluator so that `at(scene, trace).holds(check.holds)` is false, plus the intervals where that trace fails and their `precision`. A failing predicate prints itself with the numbers it compared: `width(pill) - 32 >= width(label) is false: 184 < 234.688`. `unknown` is neither. Its `reason` names the `obligation` it could not decide (the lowered rule, printed like `inside(badge, bell)`), the `limit` it reached after exploring `regions`, how many regions stayed `undecided`, how many concrete traces were `replayed` and held, and up to three `causes`, heaviest first: the `layer` and `property` whose bounds stayed too loose and the `param` driving them, as far as the solver can tell (`showCause` prints one). The limits are `"stopped"` when the `stop` option returned true, `"regions"` after 20000 regions, `"cells"` after 200000 solver cells, `"overlap"` when a region stayed undecided past 2 overlapping transitions of a choice, and `"resolution"` when it stayed undecided with its params split as finely as the prover goes (1/1024 of a range, 1/64 of a transition). `message` says it in one line: `onStage(dot): 8 regions undecided past 2 overlapping transitions; 32 concrete traces held; loosest: dot.offset driven by side`.

`proveCheck(scene, check, { stop })` proves one check, polling `stop` as it goes. `prove(scene, checks, { stop })` proves each and adds `summarize(outcomes)`: `ok` is false on an error-severity fail or unknown, `proved` is true when every outcome passed, and `pass`, `fail` and `unknown` count them. The prover never reads the clock and never catches: an exception while proving is a defect and propagates, never an outcome. `speedLimit` bounds how far a layer's centre moves over a window (`over`, default 1/60 s).

## The IR

A scene's `ir` is plain JSON tables: `size`, `duration`, `root`, `layers`, `bindings`, `clocks` and `params`. Layers, clocks and params share one id namespace; `/` separates containers (`panel/bg`) and `time` is the global clock. Clocks are `span`, `loop`, or `since`: `s.since(id, choice, { edge: "enter" | "exit", value, duration })` creates a one-shot trigger clock that starts at `0` whenever `choice` enters or exits that value (re-choosing the current value does not fire it), runs linearly to `duration` and rests there, exposes `clock.active` (`true` on `[0, duration)` and `false` at rest), and sets `capabilities.triggers`. Layer kinds are `group`, `clip` (`rect`, `ellipse`, or `path` aperture), `rect`, `ellipse`, `path` (`move`/`line`/`cubic`/`close` segments), `text`, `image`, and `hole`. A binding gives one property of one layer as `const`, `keyframes` (driven by a clock or range param) or `match` (on a choice param); `fill` carries a `Paint` (`solid`, `linear`, `radial`, or `conic`). A trace is `{ time, params, events }`: `params` are settled values and `events` are timestamped `choose` and `set` changes. `traceIssues(ir, trace)` lists what a trace gets wrong: an unknown param, a `choose` on a range or a `set` on a choice, a value that is not one of a choice's values or a number within a range's `[min, max]`, or a non-finite time. Evaluating a trace with issues throws, so boundaries check first. Choice changes are continuous: an interrupted transition continues from the value in flight, never jumping to the previous target.

## Text

Text is measured at build from font tables, not estimated. `scene({ fonts })` takes a list of `Face`s, by default `inter`; each family is one entry of the stack, in order, and a text layer's `weight` picks a face of each family the way CSS font matching does. A string's width is the sum of its glyphs' advances, each code point taking the first face of the stack that has it, with no kerning, ligatures or contextual alternates: the bundled files carry no layout tables, so no engine can apply any, and every target also turns them off. Content with a code point no face has fails the build with a `SceneError` naming it, so Japanese needs `fonts: [...inter, ...notoSansJP]`. A single line only; scripts that need shaping are not supported.

A text layer records its `font` (the family stack), `fontSize`, `weight`, `anchor` (`"start"`, `"middle"` or `"end"`, set with `text(id, { anchor })`), the `baseline`'s y, and `metrics`: for every content it can show, the box around the layer's origin that contains its advances, the line from the first face's ascent to its descent, and any ink that leaves either. The origin is the anchor horizontally and the middle of the line vertically. Bounds, hit testing and every proof read that box and nothing else, so a text layer has no `size` binding and `validateIR` requires a box for every reachable content. Canvas, SVG and Lottie draw the same string from the same anchor on the same baseline with the same families, so what is proved is what is drawn once the host has the faces: `motionir frame` and the workbench load the bundled files, `motionir emit` embeds the ones a scene uses in its SVG as data URIs (`emit(scene, { fonts })` in `@motionir/svg`), and a Lottie names them in `fonts.list` for its player's page to provide. `test/font.test.ts` and `test/text.test.ts` hold Chrome to this: widths match the tables to 0.01 px and every example string is drawn inside its box. `test/fidelity.test.ts` goes further and pixel-compares SVG and Lottie (`lottie-web`) against Canvas in headless Chrome across every example, time and input state, writing side-by-side diff PNGs on failure.

## Command line

`motionir` closes the loop for an agent: write a scene, prove it, look at the frames that matter, fix, repeat. A scene file exports one scene and arrays of checks.

```sh
bun run motionir prove examples/bug-toast-overlap.ts
bun run motionir frame examples/bug-toast-overlap.ts --check 1
bun run motionir frame examples/lamp.ts --at 1.2 --param brightness=10 --event power=off@1
bun run motionir sheet examples/bug-toast-overlap.ts
bun run motionir emit examples/now-playing.ts --strict
```

- `prove` prints each check as it is decided. A failure gives the check's source location, the reason, the layers involved with theirs, the counterexample as `frame` flags, and the intervals where it fails. An unknown gives its reason and one `cause` line per cause. `--budget` caps the seconds spent per check (10 by default).
- `frame` renders a PNG at `--at` seconds with `--param name=value` settled and `--event name=value@seconds` applied; several `--at` make a strip. `--check n` draws the counterexample of failing check `n` with its layers outlined, and `--mark layer` outlines any layer.
- `sheet` renders one contact sheet: the scene over time, each other value of every param, and every counterexample.
- `emit` writes SVG and Lottie to `out/<file>/` and reports what each target baked, approximated or dropped; `--strict` fails on a dropped feature and `--preview` adds a page that plays both.

Every command takes `--json` and then prints exactly one line of JSON on stdout, errors included (`{"ok":false,"error":{…}}`); the shapes are the schemas in `packages/cli/src/output.ts`. Exit code 0 means success, 1 means a failing or unknown error-severity check (`prove`'s `ok` and exit code come from the same `summarize`), a dropped feature under `--strict`, or bad usage, and 2 means the scene, an input or the renderer could not be used. `--help` works on every command. Frames are drawn by `motionir/canvas` in headless Chrome; set `MOTIONIR_CHROME` if it is not in a standard place. To re-run on every save, use Bun's watcher: `bun --watch packages/cli/src/bin.ts prove scene.ts`.

## Commands

- `bun run check`: typecheck and run all workspace tests
- `bun run motionir`: the command line above
- `bun run workbench`: open any example in the workbench at http://localhost:4321 (`/now-playing`)

See [VISION.md](VISION.md), [OPEN.md](OPEN.md) and [PROVENANCE.md](PROVENANCE.md).
