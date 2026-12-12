# motionir

> 2D motion IR: author scenes in TypeScript, search for counterexamples, query frames/intervals/curves, and emit Canvas, SVG, or Lottie.

Every module section below lists its exact runtime exports.

## `motionir`

- `scene`: `scene({ size: [w, h], duration?, fonts? }, (s) => refs, (refs) => checks?) => Scene<R>`. Default `duration` is `0`; default `fonts` is `inter`. Returned `Scene` exposes `.ir`, `.refs`, `.sources`, `.checks`, and `.layer("a/b/c")` path lookup (throws `SceneError` on unknown id). Scope `s` methods:
  - Layers: `group(id, [props], body)` (with optional `clip: { shape?, size?, radius? }`), `rect(id, props?)`, `ellipse(id, props?)`, `path(id, { segments } | { points, closed? })` (`segments` may be animated across matching path topologies), `text(id, { content, fill?, fontSize?: 16, weight?: 400, anchor?: "middle" | "start" | "end", ...transform })`, `image(id, { src, size?, ...transform })`. All transformable layers accept `pivot` (local transform origin, default `[0, 0]`).
  - Layout (lowered at build time to plain groups/bindings): `box(id, { label, padding?, minSize?, size?, radius?, fill?, stroke?, labelFill?, fontSize?, weight?, ...transform })` & `badge(id, props)` (pill preset, both return `LayerRef<"group"> & { box, label }`), `stack(id, { direction: "row" | "col", gap?, align?, ...groupProps }, body)`, `grid(id, { columns, gap?, align?, ...groupProps }, body)`, `align(targets, { x?, y?, to? })`, `attach(target, anchor, { side, align?, gap? })`, `connect(id, from, to, { fromSide?, toSide?, route?, arrow?, arrowSize?, stroke?, draw?, label?, ...transform })` (returns `LayerRef<"group"> & { line, arrowStart?, arrowEnd?, label? }`), `camera(id, { focus?, zoom?, rotate?, viewport?, opacity?, visible?, clip? }, body)` (lowers pan/zoom/rotate to nested groups).
  - Clocks: `span(id, { start?, after?, gap?, duration, parent? })`, `stagger(id, { count, step, start?, after?, gap?, duration, parent? })`, `loop(id, { period, phase?, parent? })`. Each returns a `ClockRef` with `.started` and `.active` boolean bindings.
  - Params: `choice(id, values, { initial? })` (returns `ChoiceRef` with `.match(cases, { default? })` and `.is(...values)`), `range(id, { min, max, initial? })` (returns `RangeRef`).
- `keyframes`: `keyframes(driver, [at, value, ease?], ...)` — binds a property to a `ClockRef` (including `time`) or `RangeRef`; `ease` applies to the segment leaving that keyframe (default `easing.linear`). `Vec` props (`offset`, `scale`, `size`, `stroke.trim`) also accept per-channel `[xBinding, yBinding]` tuples.
- `add`: `add(a, b, ...)` — combines two or more `number` or `Vec` values/bindings additively (folds constants at build time). Sums of synchronized cubic segments retain their easing. Different easings may require baking on export.
- `match`: `match([a, b, ...], (va, vb, ...) => value)` — multi-param choice matching lowered at build time to nested `match` bindings.
- `format`: `format(driver, fn, { step, from?, to? })` — lowers a formatted counter/metric on a `ClockRef` or `RangeRef` to deduplicated `easing.step` keyframes (`to` is inferred for `span`, `loop`, and `range`).
- `time`: global root `ClockRef` (`id: "time"`).
- `easing`: presets `{ linear, step, in, out, inOut, back }`.
- `cubic`: `cubic(x1, y1, x2, y2) => Ease` — cubic-bezier easing (`y1`/`y2` may overshoot outside `[0, 1]`).
- `hex`: `hex("#rgb" | "#rgba" | "#rrggbb" | "#rrggbbaa") => Color` (`[r, g, b, a]` in `[0, 1]`).
- `solid`: `solid(color) => Paint`.
- `linear`: `linear(from: Vec, to: Vec, stops: [at, color][]) => Paint` (`from`/`to` in `[0, 1]` bounding-box UV).
- `radial`: `radial(center: Vec, radius: number, stops: [at, color][]) => Paint` (`radius` scales by `max(width, height)`).
- `conic`: `conic(center: Vec, angleDeg: number, stops: [at, color][]) => Paint`.
- `path`: `path()` — immutable `PathBuilder` with `.move(to)`, `.line(to)`, `.quad(cp, to)`, `.cubic(c1, c2, to)`, `.arc(center, radius, startDeg, endDeg)`, `.close()`, `.segments`.
- `measureText`: `measureText(content, { fontSize?: 16, weight?: 400, anchor?: "middle", fonts?: inter }?) => { box, width, height, baseline }` — synchronous build-time text measurement from bundled font tables (throws `SceneError` on empty fonts, invalid style, or missing glyphs).
- `capabilities`: `capabilities(sceneOrIR) => { animated, interactive, loops, images }`.
- `SceneError`: thrown by `scene()` on duplicate IDs, missing glyphs, invalid group returns, or IR validation errors; exposes `.issues: ReadonlyArray<{ path, message }>`.

## `motionir/expr`

Rules (return `Rule`, composable with `.and(...)`, `.or(...)`, `.not()`, `.implies(...)`, `.iff(...)`):

- `onStage`: `onStage(layer)` — visible layer stays within `[0, width] × [0, height]`.
- `inside`: `inside(layer, container)` — visible layer's bounds stay inside `container`'s bounds.
- `fits`: `fits(layer, box, { padding?: number | [px, py] })` — visible layer's unclipped size + `2 * padding` fits inside `box`'s size; reports exact pixel numbers on failure.
- `apart`: `apart(...layers)` — no two visible layers in the list overlap (needs >= 2 layers).
- `within`: `within(layer, property, [min, max])` — continuous property (except `fill`) stays within bounds (`[[minX, minY], [maxX, maxY]]` for `Vec`).
- `legible`: `legible({ minContrast?: 4.5, layers?, background? })` — WCAG contrast of text layer(s) over `background` (or backdrop beneath).
- `readableSize`: `readableSize({ min?: 12, layers? })` — every visible text layer's (or `layers`'s) scaled font size is at least `min` px.
- `speedLimit`: `speedLimit(layer, { max, over?: 1/60 })` — layer center speed in px/s over window `over` stays `<= max`.

Boolean expressions (return `Bool`, same `.and`/`.or`/`.not`/`.implies`/`.iff` methods):

- `overlaps`: `overlaps(a, b)` — both layers are shown, have bounds, and intersect with positive area.
- `shown`: `shown(layer)` — layer and ancestors are visible with `opacity > 0`.
- `is`: `is(choice, ...values)` — choice param's current value is one of `values`.
- `says`: `says(textLayer, ...values)` — text layer's `content` is one of `values`.
- `contrast`: `contrast(textLayer, { background?, min, slack? })` — contrast ratio `>= min`.
- `and`: `and(...predicates)` — logical conjunction.
- `or`: `or(...predicates)` — logical disjunction.
- `not`: `not(predicate)` — logical negation.

Numeric expressions (return `Num`, with fluent `.add(b)`, `.sub(b)`, `.mul(b)`, `.min(b)`, `.max(b)`, `.neg()`, `.abs()`, `.sq()`, `.delay(by)`, `.ge(b, tol?)`, `.le(b, tol?)`, `.gt(b, tol?)`, `.lt(b, tol?)`, `.between(lo, hi, tol?)`):

- `now`: global scene time in seconds.
- `clock`: `clock(clockOrRange)` — current value of a clock or range param.
- `prop`: `prop(layer, channel)` — local property channel (`rotate`, `opacity`, `radius`, `strokeWidth`, `offset.x|y`, `pivot.x|y`, `scale.x|y`, `size.w|h`, `fill.r|g|b|a`, `strokeColor.r|g|b|a`, `strokeTrim.start|end`).
- `left`: `left(layer)` — world bounding-box min X.
- `right`: `right(layer)` — world bounding-box max X.
- `top`: `top(layer)` — world bounding-box min Y.
- `bottom`: `bottom(layer)` — world bounding-box max Y.
- `width`: `width(layer)` — `right(layer) - left(layer)`.
- `height`: `height(layer)` — `bottom(layer) - top(layer)`.
- `centerX`: `centerX(layer)` — horizontal center of world bounds.
- `centerY`: `centerY(layer)` — vertical center of world bounds.
- `gap`: `gap(a, b)` — signed separating gap between two layers' world bounds (`> 0` when apart).
- `opacity`: `opacity(layer)` — effective world opacity.
- `scaleX`: `scaleX(layer)` — effective world X scale.
- `scaleY`: `scaleY(layer)` — effective world Y scale.
- `chars`: `chars(textLayer)` — character count of current `content`.
- `pick`: `pick(condition, thenNum, elseNum)` — conditional numeric expression.
- `delay`: `delay(seconds, num)` — `num` evaluated at `t - seconds`.

## `motionir/query`

- `at`: `at(scene, time | { time?, params? }) => Frame` — evaluates one instant; `frame` exposes `.layer(id)`, `.bounds(id)`, `.opacity(id)`, `.visible(id)`, `.value(id, prop)`, `.clock(id)`, `.param(id)`, `.overlaps(a, b)`, `.hit([x, y])`, `.holds(predicate)`.
- `intervals`: `intervals(scene, predicate, { params?, until? }?) => { during, precision }` — estimated time intervals where `predicate` holds for a concrete trace.
- `track`: `track(scene, layer, property, options?) => Curve<T>` or `track(scene, clock, options?) => Curve<number>` — piecewise segments and `.at(t)`.

## `motionir/check`

- `check`: `check(label, predicate, { severity?: "error" | "warning" }?) => Check` — captures source location.
- `defaultChecks`: `defaultChecks(scene) => Check[]` — built-in spatial rule pack (text non-overlap, legibility, readableSize warning, container fit, stage bounds) honoring layer `{ allowOverlap, decorative, bleed }` opt-outs; applied automatically when `scene()` omits `checks` (pass `[]` to opt out, or compose `[...defaultChecks(s), ...]`).
- `runChecks`: `runChecks(scene, checks?) => Report` — searches for violations across sampled times and parameter states (defaults to `scene.checks` for `Scene`, or `defaultChecks(scene)` for raw `SceneIR`); returns `{ ok, pass, fail, coverage: "sampled", outcomes }`.
- `runCheck`: `runCheck(scene, check) => Outcome` — runs a single check (`status: "pass" | "fail"`).
- `summarize`: `summarize(outcomes) => Summary` (`{ ok, pass, fail }`).

## `motionir/ir`

- `validateIR`: `validateIR(ir) => Issue[]` — semantic validation of a `SceneIR`.
- `traceIssues`: `traceIssues(ir, trace) => Issue[]` — validates trace param names, value domains, and finite time.
- `freeze`: `freeze(value)` — recursively freezes plain data.
- `properties`: array of all 14 property names (`offset`, `pivot`, `rotate`, `scale`, `opacity`, `size`, `fill`, `radius`, `strokeWidth`, `strokeColor`, `strokeTrim`, `visible`, `content`, `segments`).
- `channels`: map from `Channel` name to `[property, index]`.
- `mkNum`: `mkNum(data) => Num` — attaches fluent `NumOps` prototype.
- `mkBool`: `mkBool(data) => Bool` — attaches fluent `BoolOps` prototype.
- `mkRule`: `mkRule(data) => Rule` — attaches fluent `RuleOps` prototype.
- `mkScene`: `mkScene(data) => Scene` — attaches `.layer(id)` lookup prototype.
- `isScene`: type guard for `Scene`.
- `isNum`: type guard for `Num`.
- `isBool`: type guard distinguishing `Bool` from `Rule`.
- `isPredicate`: type guard for `Bool | Rule`.

## `motionir/fonts`

- `inter`: bundled Inter `Face[]` (weights 400, 500, 600, 700); default font stack in `scene()`.
- `notoSansJP`: bundled Noto Sans JP `Face[]` (weights 400, 700); pass `fonts: [...inter, ...notoSansJP]` for Japanese text.
- `bundledFaces`: metadata list (`{ family, weight }[]`) of every bundled font face.
- `parseFace`: `parseFace(bytes: Uint8Array) => Face` — parses a TrueType `.ttf` font.
- `facesOf`: `facesOf(ir, faces) => Face[]` — faces actually used by text layers in `ir`.
- `stackOf`: `stackOf(faces, weight) => F[]` — picks the CSS-matched face per family for `weight`.

## `motionir/canvas`

- `draw`: `draw(ctx: CanvasRenderingContext2D, scene, frameInput, images?)` — renders one frame to Canvas 2D.

## `motionir/target`

Shared compiler contract and lowering helpers for target backends:

- `createTarget`: `createTarget(name, supports, render) => Target`.
- `createReport`: `createReport(target, ir, duration, notes) => EmitReport`.
- `initTargetContext`: `initTargetContext(ir, duration, options?) => TargetContext`.
- `resolveDuration`: `resolveDuration(ir, options?) => number`.
- `atomizeCurve`: `atomizeCurve(curve, opts) => AtomizedCurve<B>`.
- `mapCurve`: `mapCurve(curve, map) => Curve<B>`.
- `segmentCovering`: `segmentCovering(curve, t) => Segment<T> | undefined`.
- `combineCurves`: `combineCurves(a, b, duration, sameA, sameB, combine, exactWith) => Curve<C>`. Use `"affine"` only when `combine` preserves linear combinations with weights summing to one, such as adding two offsets. Products of two moving values need the callback form.
- `isStaticCurve`: `isStaticCurve(curve, same) => boolean`.
- `formatNumber`: `formatNumber(value, precision?) => string`.
- `layerBoundsAt`: `layerBoundsAt(layer, sizeCurve, t) => [x, y, w, h]`.
- `paintKindsOf`: `paintKindsOf(curve, duration) => ReadonlySet<Paint["kind"]>`.
- `paintIsTransparent`: `paintIsTransparent(curve, duration) => boolean`.
- `unifiedOffsets`: `unifiedOffsets(curve, duration) => ReadonlyArray<number>`.
- `firstPaintOf`: `firstPaintOf(curve, kind?) => Paint | undefined`.
- `clamp`: `clamp(value, min, max) => number`.
- `clipsOf`: `clipsOf(ir, id) => ReadonlyArray<string>`.
- `defaults`: default `PropertyMap` values (`offset: [0, 0]`, `scale: [1, 1]`, `opacity: 1`, `size: [0, 0]`, `visible: true`, etc.).
- `irOf`: `irOf(sceneOrIR) => SceneIR`.
- `isContainer`: `isContainer(layer) => boolean`.
- `isOvershoot`: `isOvershoot(ease) => boolean`.
- `mixPaint`: `mixPaint(a, b, u) => Paint`.
- `own`: `own(record, id) => V | undefined` — own-property lookup for id-keyed records such as `ir.layers`.
- `paintMaxAlpha`: `paintMaxAlpha(paint) => number`.
- `parentsOf`: `parentsOf(ir) => ReadonlyMap<string, string>`.
- `pathBounds`: `pathBounds(segments) => Box | undefined`.
- `rectSegments`: `rectSegments(w, h, radius) => PathSeg[]` — canonical clockwise rounded-rect path segments.
- `ellipseSegments`: `ellipseSegments(w, h) => PathSeg[]` — canonical clockwise ellipse path segments starting at 3 o'clock.
- `trimSegments`: `trimSegments(segments, start, end) => PathSeg[]` — arc-length sub-path slicing in `[0, 1]`.
- `samplePaintColor`: `samplePaintColor(paint, at) => Color`.

## `@motionir/svg`

- `emit`: `emit(scene, options?) => EmitResult<string>` — compiles to declarative SVG + SMIL (`options` adds `fonts`, `title`, `idPrefix`, `repeatCount`).
- `target`: `Target<string, SvgOptions>`.
- `supports`: handling map (`"native" | "baked" | "approximated" | "dropped"`).

## `@motionir/lottie`

- `emit`: `emit(scene, options?) => EmitResult<LottieAnimation>` — compiles to Bodymovin v5 JSON (`options` adds `name`).
- `target`: `Target<LottieAnimation, LottieOptions>`.
- `supports`: handling map.

## `@motionir/effect`

- `SceneLoader`: Effect `Context.Service` (`SceneLoader.layer`) with `load(file, sceneNameOption) => Effect<LoadedScene, SceneLoadError>`.
- `SceneLoadError`: `Schema.TaggedError` (exit code 2) with `file`, `message`, optional `location`.
- `Checker`: Effect `Context.Service` (`Checker.layer`) with `outcomes(scene, checks) => Stream<Timed>`.

## `@motionir/effect/schema`

- `SceneIRSchema`: Effect `Schema.Codec<SceneIR>` with `validateIR` check.
- `SceneSchema`: codec for `Scene` (`{ ir, refs, sources }`).
- `CheckSchema`: codec for `Check`.
- `OutcomeSchema`: codec for `Outcome`.
- `TimedSchema`: codec for `{ outcome, ms }`.
- `EmitReportSchema`: codec for `EmitReport`.
- `TraceSchema`: codec for `Trace`.
- `ParamsSchema`: codec for `Trace["params"]`.
- `IntervalSchema`: codec for `{ from, to }`.
- `CounterexampleSchema`: codec for `{ trace, during, precision }`.
- `LocationSchema`: codec for `{ file, line, column }`.
- `IssueSchema`: codec for `{ path, message }`.
- `ColorSchema`: codec for RGBA `Color` tuple.
- `PaintSchema`: codec for `Paint`.
- `NumSchema`: codec for `Num` (restores fluent methods on decode).
- `PredicateSchema`: codec for `Predicate` (`Bool | Rule`, restores fluent methods on decode).
- `decodeIR`: `decodeIR(unknown) => Effect<SceneIR, SchemaError>` (validates and freezes).
- `FontAssetSchema`: codec for `{ family, weight, src }` font asset entries.
- `SerializedSceneSchema`: codec for `{ ir, fonts? }` JSON payloads consumed by `@motionir/player`.
- `decodeSerializedScene`: `decodeSerializedScene(unknown) => Effect<SerializedScene, SchemaError>` (validates and freezes).
- `sceneModule`: `sceneModule(exported) => Record<string, Scene>` — extracts scenes from module exports.

## `@motionir/player`

Dependency-free browser canvas player (zero `effect`, uses `motionir/canvas` and shared transport):

- `createPlayer`: `createPlayer(canvas, sceneOrSerialized, { autoplay?, loop?, fit?, params?, fonts?, fontUrl?, now? }?) => Player` (`set`, `play`, `pause`, `seek`, `restart`, `trace`, `playing`, `ready`, `destroy`).
- `loadFonts`: `loadFonts(fonts) => Promise<void>` — loads and caches `FontFace` entries in `document.fonts`.
- `fontFileName`: `fontFileName(family, weight) => string` — bundled TTF filename (e.g. `Inter-600.ttf`).
- `fontSpecsOf`: `fontSpecsOf(ir) => ReadonlyArray<FontSpec>` — bundled `(family, weight)` pairs used by text layers.
- `createTransport`, `step`, `timeOf`, `traceOf`, `wrapLoop`: shared pure transport state machine (also exported at `@motionir/player/transport`).

## `@motionir/player/serialize`

- `serializeScene`: `serializeScene(scene, { fontUrl? }?) => SerializedScene` — pairs `ir` with exact bundled `fonts` resolved via `facesOf` from `motionir/fonts`.

## `@motionir/cli`

Programmatic exports:

- `cli`: root `effect/cli` `Command` (`motionir` with subcommands `check`, `frame`, `sheet`, `emit`, `diff`).
- `layer`: default Effect `Layer` merging `SceneLoader.layer`, `Checker.layer`, `Renderer.layerChrome`, `Git.layer`.
- `Renderer`: `Context.Service` (`Renderer.layerChrome`) rendering a `Sheet` to PNG bytes.
- `Git`: `Context.Service` (`Git.layer`, `Git.layerAt`) reading git revisions via `git diff` / `git show`.
- `Cell`, `Sheet`, `CheckResult`, `CheckOutput`, `FrameOutput`, `EmitOutput`, `DiffChange`, `CheckDiff`, `FileDiff`, `DiffSummary`, `DiffOutput`: Effect Schemas for CLI payloads.
- `ChecksFailed`, `InputError`, `RenderError`, `FileError`, `EmitError`, `GitError`, `Failure`: typed CLI errors.
- `describe`, `flagsOf`, `print`, `reporting`, `save`: formatting and output helpers.
- `diffOutcomes`, `describeFailure`, `isNewErrorFailure`, `summarizeDiff`, `formatDiffHuman`, `formatDiffMarkdown`: behaviour diff comparison and report formatting helpers.

CLI commands (every command supports `--json`, `--scene <name>`, `--help`; exit codes: `0` ok, `1` check/strict failure or bad usage, `2` load/input/render/git error):

- `motionir check <file> [--json]`
- `motionir frame <file> [--at <sec>...] [--param k=v...] [--check <n>] [--mark <layer>...] [-o <path>] [--scale <n>] [--json]`
- `motionir sheet <file> [--moments <n>] [-o <path>] [--scale <n>] [--columns <n>] [--json]`
- `motionir emit <file> [-t svg|lottie...] [--param k=v...] [--fps <n>] [--strict] [--preview] [-o <dir>] [--json]`
- `motionir diff <base-ref> [head-ref] [files...] [--markdown] [--json]`

## Semantics & Gotchas

- **Origin**: Stage coordinates start at `[0, 0]` top-left; every layer's `offset` places its center (except `text` horizontally uses `anchor`: `"start"` = left edge, `"middle"` = center, `"end"` = right edge; vertically centered on the line).
- **Group returns**: `group` bodies must return either `void` or a plain object whose keys are not `ref`, `id`, or `kind` (never return a `LayerRef` directly).
- **Hierarchy IDs**: Child IDs join with `/` (e.g. `button/label`). Layers, clocks, and params share one ID namespace.
- **Text opacity & legibility**: Fading text `opacity` alone over an opaque background reduces its blended contrast mid-fade; fade text together with its own surface inside a shared group, or toggle with `visible`.
- **Text fonts**: Measured at build from bundled font tables (no kerning/ligatures, single line). Missing glyphs throw `SceneError`; include `fonts: [...inter, ...notoSansJP]` for Japanese text.
- **Radial gradients**: Radius scales by `max(width, height)` — use a square ellipse + `scale` for an elliptical glow.
- **Evaluation domain**: The checker probes timeline knots, refines candidate violations and samples parameter combinations. A failure gives a replayable trace. A pass means the search found no violation. Brief events and interactions between time and inputs can be missed. The CLI reports `coverage: "sampled"`.
