<h1 align="center">motionir</h1>

<p align="center">An IR for 2D motion — author scenes in TypeScript, prove invariants over all time, and emit to Canvas, SVG, or Lottie</p>

<div align="center">
  <a href="VISION.md">Read the vision →</a> · <a href="examples/">Browse examples →</a> · <a href="docs/llms.md">Agent docs →</a>
</div>

<br/>

<p align="center">
  <img src="docs/hero.jpg" width="760" alt="motionir: geometric layers gliding along bezier motion trails with bounding boxes, keyframe timeline, and a verification checkmark" />
</p>

<br/>

If you describe a scene like this:

```ts
// card.ts
import { keyframes, linear, path, scene, time } from "motionir";
import { apart, gap, onStage } from "motionir/expr";
import { check } from "motionir/prove";

export const card = scene({ size: [400, 200], duration: 2 }, (s) => {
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

export const checks = [
  check("tag stays on stage", onStage(card.refs.tag)),
  check("tag clears the panel", apart(card.refs.tag, card.refs.panel)),
  check(
    "tag keeps 8px from the panel",
    gap(card.refs.tag, card.refs.panel).ge(8),
  ),
];
```

You can prove it over every instant and state, query it, and compile it to any target:

```ts
import { emit as emitLottie } from "@motionir/lottie";
import { emit as emitSvg } from "@motionir/svg";
import { overlaps } from "motionir/expr";
import { prove } from "motionir/prove";
import { at, intervals } from "motionir/query";
import { card, checks } from "./card.ts";

const report = prove(card, checks);
// { ok: true, proved: true, pass: 3, fail: 0, unknown: 0, outcomes: [...] }

const frame = at(card, { time: 1, params: { mode: "wide" } });
frame.bounds("tag");
intervals(card, overlaps("tag", "panel")).during;

const svg = emitSvg(card, { params: { mode: "wide" } });
const lottie = emitLottie(card, { params: { mode: "wide" }, fps: 60 });
```

`motionir` is an early prototype derived from [svjeez](https://github.com/saiashirwad/svjeez). Every scene compiles to plain JSON tables where every value at every moment is described rather than sampled — so facts are lookups over intervals of time, and properties can be proven over all time, inputs, and transitions.

`motionir` is built for the agent era:

- 🧮 **Proved, not sampled** — interval arithmetic checks every instant, param state, and interrupted transition
- 🎯 **Exact counterexamples** — failures report the numbers compared, the source line, and the exact trace to render
- 🔤 **Real font metrics** — measured from TrueType tables at build time so text bounds match across Canvas, SVG, and Lottie
- 🤖 **Agent-friendly** — tight write → `prove --json` → `frame` → fix loop, with a dedicated skill and `llms.md`
- 🧩 **One IR, many targets** — Canvas 2D, declarative SVG + SMIL, Lottie (Bodymovin v5), and an interactive browser player
- 🔍 **Honest lowering** — every target reports what it drew natively, baked, approximated, or dropped
- ⚡ **Zero-dependency core** — plain JSON tables and synchronous functions, with no runtime layout or codegen

## Setup

To work with `motionir`, you'll need:

- **[Bun](https://bun.sh)** — runs the workspace, tests, CLI, and workbench.
- **Headless Chrome** _(optional)_ — only needed to render PNG frames and contact sheets (`frame` / `sheet`). Set `MOTIONIR_CHROME` if Chrome is not in a standard location.

Clone the repo and install dependencies:

```sh
git clone https://github.com/saiashirwad/motionir.git
cd motionir
bun install
```

Verify the workspace typecheck and test suite:

```sh
bun run check
```

Open the interactive workbench at `http://localhost:4321` (for example `/now-playing`):

```sh
bun run workbench
```

To give your coding agent `motionir`'s rules for authoring, proving, and inspecting scenes, use the bundled skill in [`skills/motionir/SKILL.md`](skills/motionir/SKILL.md) or point it at [`docs/llms.md`](docs/llms.md).

## Usage

Write a scene module that exports one `scene(...)` and arrays of `check(...)`, then run the CLI loop: prove it, render the frames that matter, fix, and repeat.

```sh
bun run motionir prove examples/bug-toast-overlap.ts
bun run motionir frame examples/bug-toast-overlap.ts --check 1
bun run motionir frame examples/lamp.ts --at 1.2 --param brightness=10 --event power=off@1
bun run motionir sheet examples/bug-toast-overlap.ts
bun run motionir emit examples/now-playing.ts --strict
bun run motionir diff origin/main HEAD --markdown
```

- **`prove`** prints each check as it is decided. Failures include source locations, the numbers compared, `frame` flags for the minimal counterexample, and failing time intervals. Use `--budget` to cap seconds per check (default `10`).
- **`frame`** renders a PNG at `--at` seconds with `--param name=value` settled and `--event name=value@seconds` applied (multiple `--at` flags render a strip). `--check n` renders failing check `n`'s counterexample with its layers outlined.
- **`sheet`** renders one contact sheet across timestamps, every alternate param value, and every counterexample.
- **`emit`** writes SVG and Lottie to `out/<file>/` and reports what each target baked, approximated, or dropped (`--strict` fails on dropped features; `--preview` writes a playback page).
- **`diff`** compares scene proofs between two git refs and formats a PR summary (used in [`.github/workflows/motionir-diff.yml`](.github/workflows/motionir-diff.yml)).

Every command accepts `--json` to emit a single line of structured JSON on stdout, errors included (`{"ok":false,"error":{...}}`). Exit code `0` means success, `1` means a failing/unknown error check or `--strict` drop, and `2` means the scene, input, or renderer could not be used.

Each check resolves to one of three outcomes:

| Outcome   | Meaning                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pass`    | Proved for every settled param combination, any range changes, and any sequence of `choose` events (including simultaneous and interrupted transitions and one-shot `since` triggers) |
| `fail`    | Disproved with a minimal counterexample trace replayed through the point evaluator, plus the failing time intervals and exact compared values                                         |
| `unknown` | Undecided within the solver's limits (`stopped`, `regions`, `cells`, `overlap`, or `resolution`), naming the obligation, limit, replayed traces, and loosest layer/property causes    |

## What motionir proves

Checks are composable expressions over time, not sampled assertions. `prove` lowers each check into obligations, tracks which params each reads, and uses an interval solver over param regions and time spans — never settling for a partial or sampled pass.

- **Geometry & layout** — `onStage`, `inside`, `fits` (exact unclipped size + padding), `apart`, `gap`, `overlaps`, and `within`.
- **Typography & contrast** — `legible` (WCAG contrast, even mid-crossfade), `readableSize`, `chars`, and `says`, backed by real TrueType glyph metrics (`inter` and `notoSansJP` bundled, or any face via `parseFace`).
- **Motion & state** — `speedLimit` over a sliding window, `settled(choice)` to scope checks to rest states, `shown`, `has`, `is`, and fluent arithmetic, comparisons, and logic (`.and`, `.or`, `.not`, `.implies`).
- **Continuous histories** — choice transitions never jump when interrupted; `since` one-shot trigger clocks and continuous `range` params are reasoned over symbolically.

## Targets & packages

Every compiler implements the `motionir/target` contract and returns an `EmitReport` tagging each feature as `native`, `baked`, `approximated`, or `dropped` (`report.ok` is `false` when anything is dropped):

- **`motionir`** (`packages/motionir`) — zero-dependency core IR, authoring DSL, `motionir/expr`, `motionir/query`, `motionir/prove`, `motionir/ir`, `motionir/fonts`, `motionir/canvas` (Canvas 2D renderer), and `motionir/target`
- **`@motionir/svg`** (`packages/svg`) — declarative SVG + SMIL compiler with embedded font data URIs
- **`@motionir/lottie`** (`packages/lottie`) — Lottie / Bodymovin v5 JSON compiler
- **`@motionir/player`** (`packages/player`) — browser canvas player, transport state machine, and scene serializer (`bun run player:demo`)
- **`@motionir/effect`** (`packages/effect`) — Effect boundary with `SceneLoader`, `Prover`, and browser-safe `@motionir/effect/schema` codecs
- **`@motionir/cli`** (`packages/cli`) — the `motionir` Effect CLI (`prove`, `frame`, `sheet`, `emit`, `diff`)

## Documentation

- [VISION.md](VISION.md) — design insight, principles, and non-goals
- [OPEN.md](OPEN.md) — open questions and active exploration
- [PROVENANCE.md](PROVENANCE.md) — history and derivation from `svjeez`
- [docs/llms.md](docs/llms.md) — complete single-file reference for coding agents
- [skills/motionir/SKILL.md](skills/motionir/SKILL.md) — agent skill for the write → prove → inspect → fix loop
- [examples/](examples/) — interactive scenes and intentional bug scenes (`bug-toast-overlap`, `bug-locale-overflow`, `bug-theme-fade`, `now-playing`, `thermostat`, `lamp`, and more)
