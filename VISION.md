# motionir

An IR for 2D motion. Agents write it, programs check and prove things about it, and compilers turn it into SVG, Lottie, video, canvas or GPU textures.

## The insight

svjeez builds an animation's full description before it plays: every value at every moment, with layout and text already resolved. Everything useful built on svjeez (checks, hit-testing, the draw list, 3D textures) read that description, not the SVG. The description is the product.

## Principles

- The IR is plain data. No code inside it; layout, text shaping and simulation happen at build.
- The IR states meaning, not what one target can do. Each target draws, bakes, approximates or drops a feature, and says which.
- Facts are lookups over intervals of time, not sampled frames: where a node is, when it is visible, what overlaps.
- Properties can be proven over all time, states and input ranges, with a counterexample when they fail.
- Separate tables (nodes, bindings, clocks, inputs) that refer to each other by id, not one nested tree.
- Tagged unions, not types with many optional fields.
- Time is a graph of named clocks. A live input value is a clock too.
- State is finite choices. Transitions are derived by diffing states by node id.
- One stable id per node. Source locations are kept apart, as debug info.

## Scenes

Every motion is one **Scene**: a drawing over time that may respond to input. Stills, animations and interactives are not separate kinds; a scene reports its **capabilities** (animated, interactive, loops, holes, images) and a target says which it supports. A **Hole** is a node whose box is known and whose contents come from the host.

## Non-goals

A visual editor, a UI framework, a game engine, layout or code at play time.
