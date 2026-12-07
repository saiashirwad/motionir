# motionir

An IR for 2D motion, derived from [svjeez](https://github.com/saiashirwad/svjeez). An early prototype. Agents write a scene, programs query and prove things about it, and renderers draw it. The scene is plain JSON: every value at every moment is described, not sampled, so facts are lookups over intervals of time and properties can be proven over all time and inputs, with a counterexample when they fail.

## Subpaths

- `motionir`: author scenes (`scene`, `keys`, `time`, `easing`, `cubic`, `hex`), `capabilities`, `SceneError`, and the IR types
- `motionir/expr`: composable predicates and rules (`onStage`, `inside`, `apart`, `within`, `legible`, `readableSize`, `speedLimit`, `overlaps`, `gap`, `shown`, `has`, `is`, `says`, `contrast`, `and`, `or`, `not`, `now`, `clock`, `prop`, `left`, `right`, `top`, `bottom`, `width`, `height`, `centerX`, `centerY`, `opacity`, `scaleX`, `scaleY`, `chars`, `pick`, `delay`, plus fluent arithmetic, comparison and logic methods)
- `motionir/query`: `at`, `intervals`, `track` (all accept `Scene` or `SceneIR`)
- `motionir/prove`: `prove`, `check`
- `motionir/schema`: `SceneIRSchema`, `decodeIR`; the only module that uses `effect`
- `motionir/canvas`: `draw` to a Canvas 2D context

## Author

```ts
import { keys, scene, time } from "motionir";
import { apart, gap, onStage } from "motionir/expr";
import { check, prove } from "motionir/prove";

const card = scene({ size: [400, 200], duration: 2 }, (s) => {
  const mode = s.choice("mode", ["compact", "wide"], { transition: 0.3 });
  const panel = s.group("panel", (g) => {
    g.rect("bg", { size: [200, 100], fill: "#223" });
    g.text("title", { content: "Hello", fontSize: 24, fill: "#fff" });
  });
  const tag = s.rect("tag", {
    size: mode.match({ compact: [40, 20], wide: [120, 20] }),
    offset: keys(time, [0, [60, 160]], [2, [340, 160]]),
  });
  return { panel, tag, mode };
});

const checks = [
  check("tag stays on stage", onStage(card.refs.tag)),
  check("tag clears the panel", apart(card.refs.tag, card.refs.panel)),
  check("tag keeps 8px from the panel", gap(card.refs.tag, card.refs.panel).ge(8)),
];
```

## Query and prove

```ts
import { overlaps } from "motionir/expr";
import { at, intervals } from "motionir/query";
import { prove } from "motionir/prove";

const frame = at(card, { time: 1, inputs: { mode: "wide" } });
frame.bounds("tag");
intervals(card, overlaps("tag", "panel")).during;

const report = prove(card, checks);
```

Checks are composable expressions over time, not sampled predicates. `prove` lowers each check to obligations and works out which inputs each one reads. It then proves each obligation over regions of input state rather than enumerated scenarios: a choice starts free (any value, any history), and a region splits it by value, into settled or in-flight, by how long ago it was chosen, and by what it was moving from; a range starts as its whole `[min, max]` span and is bisected. An interval solver bounds the expression over spans of time within each region and splits time only where that helps, so a pass holds at every instant (to within 1e-6), not just at samples.

A pass has a `scope`. `"all"` means it holds for every settled combination of inputs, any range values changing at any time, and any number of `choose` events at any times and in any order, including simultaneous and interrupted transitions, for t in `[0, duration + longest transition of the inputs read]`. A transition that keeps going continues from the value in flight, which is always a mix of the input's case values when its ease stays within [0, 1], so a whole history fits in a few regions. `"bounded"` means some region stayed undecided after modelling `overlap` (2) nested transitions of one input; those regions were replayed on a few concrete traces, which all passed. `speedLimit`'s window assumes no range `set` inside it.

A failing outcome carries a counterexample trace with the fewest events found, replayed through the point evaluator, plus the intervals where that trace fails and their `precision`. Outcomes are `pass`, `fail` or `unknown` (undecided after 20000 regions). `report.ok` is false on an error-severity fail or unknown, and `report.proved` is true when nothing was unknown or bounded. `speedLimit` bounds how far a node's centre moves over a window (`over`, default 1/60 s).

## The IR

A scene's `ir` is plain JSON tables: `size`, `duration`, `root`, `nodes`, `bindings`, `clocks` and `inputs`. Nodes, clocks and inputs share one id namespace; `/` separates groups (`panel/bg`) and `time` is the global clock. A binding gives one property of one node as `const`, `keys` (driven by a clock or range input) or `match` (on a choice input). A trace is `{ time, inputs, events }`: `inputs` are settled values and `events` are timestamped `choose` and `set` changes. Choice changes are continuous: an interrupted transition continues from the value in flight, never jumping to the previous target.

## Commands

- `bun run check`: typecheck and run the tests
- `bun run tour [launch|checkout|deploy]`: print facts and proofs for an example
- `bun run playground`: serve the playground at http://localhost:4321
- `bun run sources`: regenerate the playground's source map

See [VISION.md](VISION.md), [OPEN.md](OPEN.md) and [PROVENANCE.md](PROVENANCE.md).
