`motion-thesis-chat.txt` is an export of the Svjeez chat session where this project's idea originated (abstracting Svjeez); only read it through Haiku or Sonnet subagents, never in the main agent's context.
svjeez source is at `~/code/svjeez` on this machine.
Don't write comments in code unless I explicitly permit it.

## Code standard

Every line is reviewed; reread each diff line by line before committing.
No hand-written structural type guards on unknown input (`isRecord`, `"x" in value`, `typeof value === "object"`); in tooling code use Effect Schema and Effect primitives inline, without tiny helpers.
Commits are atomic: one logical change, `bun run check` and `bun run fmt:check` passing, a short imperative message, no attribution lines.

## Boundary

The core (`packages/motionir`, `packages/svg`, `packages/lottie`) is synchronous functions over typed values with zero dependencies. It never imports `effect` and never reads the clock, files, the environment or the process; only `caller.ts` captures stack locations, used only by `build.ts` and `check()`.
The core reports problems as data (`Issue[]`, `Outcome`, `EmitReport`). It throws only `SceneError` from the builder and `Error` for broken invariants, and never catches.
Unknown input, the clock, files, processes, budgets, progress, typed errors and presentation live in `@motionir/effect` (`/schema`: codecs and `decodeIR`, browser-safe; main entry: the `SceneLoader` and `Checker` services) or in `@motionir/cli`.
The types in `ir.ts` and `types.ts` are the source of truth; schemas are annotated with them so drift is a type error.
Semantic rules live in `validateIR` and `traceIssues`, not in schema filter bodies or CLI commands.
Effect tooling and scripts do IO through Effect `FileSystem`, `Path` and `ChildProcess`, not `node:*` modules.

## Enforcement

semguard checks the code rules above as part of `bun run check`. Each rule is one file in `.semguard/rules`, and `bunx semguard rules` lists them. Fix a new violation instead of adding it to `.semguard/baseline.json`.
These rules are enforced elsewhere:

| Rule                                                                                                                          | Enforced by                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Core and player bundles stay free of `effect`                                                                                 | `test/bundle.test.ts`                                                                          |
| Every package export target exists                                                                                            | `test/graph.test.ts`                                                                           |
| Schemas match `ir.ts` and `types.ts`                                                                                          | TypeScript (`tsc` via `Schema.Codec<CoreType>` annotations in `packages/effect/src/schema.ts`) |
| `docs/llms.md` matches package runtime exports                                                                                | `test/llms.test.ts`                                                                            |
| `bun run check` and `bun run fmt:check` pass                                                                                  | `.github/workflows/ci.yml`                                                                     |
| Atomic commits, no attribution, semantic rules in `validateIR`/`traceIssues`, read `motion-thesis-chat.txt` only via subagent | Judgment call (review)                                                                         |
