# motionir

An IR for 2D motion, derived from [svjeez](https://github.com/saiashirwad/svjeez). An early prototype. Agents write a scene, programs query and prove things about it, and renderers draw it. The scene is plain JSON: every value at every moment is described, not sampled, so facts are lookups over intervals of time and properties can be proven over all time and inputs, with a counterexample when they fail.

## Subpaths

- `motionir`: author scenes (`scene`, `keys`, `after`, `easing`, `cubic`, `hex`) and the IR types
- `motionir/query`: `at`, `intervals`, `curve`, `clockPieces`
- `motionir/prove`: `prove`, `check` and the built-in checks (`apart`, `inside`, `onStage`, `within`, `legible`, `readableSize`, `speedLimit`, `always`)
- `motionir/schema`: `decodeScene`, `encodeScene`, `capabilities`; the only module that uses `effect`
- `motionir/canvas`: `draw` to a Canvas 2D context

## Author

```ts
import { hex, keys, scene, time } from "motionir";
import { apart, onStage } from "motionir/prove";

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
  return { panel, tag, mode };
});
```

## Query and prove

```ts
import { at, intervals } from "motionir/query";
import { prove } from "motionir/prove";

const frame = at(card, { time: 1, inputs: { mode: "wide" } });
frame.bounds("tag");
intervals(card, (f) => f.overlaps("tag", "panel"));

const report = prove(card);
```

`prove` explores every settled input combination and every choice transition, including interrupted ones. A failing outcome carries a counterexample trace and the time intervals where it fails.

## The IR

A scene's `ir` is plain JSON tables: `size`, `duration`, `root`, `nodes`, `bindings`, `clocks` and `inputs`. Nodes, clocks and inputs share one id namespace; `/` separates groups (`panel/bg`) and `time` is the global clock. A binding gives one property of one node as `const`, `keys` (driven by a clock or range input) or `match` (on a choice input). A trace is `{ time, inputs, events }`: `inputs` are settled values and `events` are timestamped `choose` and `set` changes. Choice changes are continuous: an interrupted transition continues from the value in flight, never jumping to the previous target.

## Commands

- `bun run check`: typecheck and run the tests
- `bun run tour [launch|checkout|deploy]`: print facts and proofs for an example
- `bun run playground`: serve the playground at http://localhost:4321
- `bun run sources`: regenerate the playground's source map

See [VISION.md](VISION.md), [OPEN.md](OPEN.md) and [PROVENANCE.md](PROVENANCE.md).
