# motionir

An IR for 2D motion, derived from [svjeez](https://github.com/saiashirwad/svjeez). An early prototype. Agents write a scene, programs query and prove things about it, and renderers draw it. The scene is plain JSON: every value at every moment is described, not sampled, so facts are lookups over intervals of time and properties can be proven over all time and inputs, with a counterexample when they fail.

## Subpaths

- `motionir`: author scenes (`scene`, `keys`, `after`, `easing`, `cubic`, `hex`) and the IR types
- `motionir/query`: `at`, `intervals`, `curve`, `clockPieces`
- `motionir/prove`: `prove`, `check`, `violationAt`, the built-in checks (`apart`, `inside`, `onStage`, `within`, `legible`, `readableSize`, `speedLimit`, `always`, `sampled`) and the expression builders (`ge`, `le`, `gt`, `lt`, `between`, `and`, `or`, `not`, `implies`, `iff`, `left`, `right`, `top`, `bottom`, `width`, `height`, `centerX`, `centerY`, `gap`, `prop`, `opacity`, `shown`, `has`, `is`, `says`, `chars`, `delay`, `overlaps` and arithmetic)
- `motionir/schema`: `decodeScene`, `encodeScene`, `capabilities`; the only module that uses `effect`
- `motionir/canvas`: `draw` to a Canvas 2D context

## Author

```ts
import { hex, keys, scene, time } from "motionir";
import { always, apart, ge, gap, onStage } from "motionir/prove";

const card = scene({ size: [400, 200], duration: 2 }, (s) => {
  const mode = s.choice("mode", ["compact", "wide"], { transition: 0.3 });
  const panel = s.group("panel", (g) => {
    g.rect("bg", { size: [200, 100], fill: hex("#223") });
    g.text("title", { content: "Hello", fontSize: 24, fill: hex("#fff") });
  });
  const tag = s.rect("tag", {
    size: mode.match({ compact: [40, 20], wide: [120, 20] }),
    offset: keys(time, [0, [60, 160]], [2, [340, 160]]),
  });
  s.check("tag stays on stage", onStage(tag));
  s.check("tag clears the panel", apart(tag, panel));
  s.check("tag keeps 8px from the panel", always(ge(gap(tag, panel), 8)));
  return { panel, tag, mode };
});
```

## Query and prove

```ts
import { at, intervals } from "motionir/query";
import { overlaps, prove } from "motionir/prove";

const frame = at(card, { time: 1, inputs: { mode: "wide" } });
frame.bounds("tag");
intervals(card, overlaps("tag", "panel")).during;

const report = prove(card);
```

Checks are expressions over time, not sampled predicates. `prove` lowers each check to obligations and works out which inputs each one reads. It then proves each obligation over regions of input state rather than enumerated scenarios: a choice starts free (any value, any history), and a region splits it by value, into settled or in-flight, by how long ago it was chosen, and by what it was moving from; a range starts as its whole `[min, max]` span and is bisected. An interval solver bounds the expression over spans of time within each region and splits time only where that helps, so a pass holds at every instant (to within 1e-6), not just at samples.

A pass has a `scope`. `"all"` means it holds for every settled combination of inputs, any range values changing at any time, and any number of `choose` events at any times and in any order, including simultaneous and interrupted transitions, for t in `[0, duration + longest transition of the inputs read]`. A transition that keeps going continues from the value in flight, which is always a mix of the input's case values when its ease stays within [0, 1], so a whole history fits in a few regions. `"bounded"` means some region stayed undecided after modelling `overlap` (2) nested transitions of one input; those regions were replayed on a few concrete traces, which all passed. `speedLimit`'s window assumes no range `set` inside it.

A failing outcome carries a counterexample trace with the fewest events found, replayed through the point evaluator, plus the intervals where that trace fails and their `precision`. Outcomes are `pass`, `fail` or `unknown` (undecided after 20000 regions), each with a `guarantee` of `proved` or `sampled`; `sampled((frame) => ...)` keeps the old frame predicate, checked at every knot plus 8 subdivisions over enumerated scenarios. `report.ok` is false on an error-severity fail or unknown, and `report.proved` is true when nothing was sampled, unknown or bounded. `speedLimit` bounds how far a node's centre moves over a window (`over`, default 1/60 s).

## The IR

A scene's `ir` is plain JSON tables: `size`, `duration`, `root`, `nodes`, `bindings`, `clocks` and `inputs`. Nodes, clocks and inputs share one id namespace; `/` separates groups (`panel/bg`) and `time` is the global clock. A binding gives one property of one node as `const`, `keys` (driven by a clock or range input) or `match` (on a choice input). A trace is `{ time, inputs, events }`: `inputs` are settled values and `events` are timestamped `choose` and `set` changes. Choice changes are continuous: an interrupted transition continues from the value in flight, never jumping to the previous target.

## Commands

- `bun run check`: typecheck and run the tests
- `bun run tour [launch|checkout|deploy]`: print facts and proofs for an example
- `bun run playground`: serve the playground at http://localhost:4321
- `bun run sources`: regenerate the playground's source map

See [VISION.md](VISION.md), [OPEN.md](OPEN.md) and [PROVENANCE.md](PROVENANCE.md).
