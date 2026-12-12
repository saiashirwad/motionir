# What makes a shot editable?

MotionIR grew out of a property of Svjeez. The entire motion exists as data before anything plays. A renderer can draw the scene at six seconds. An agent can ask where the bird's eye is at that instant, how it got there, and which other poses would change if it moved.

The question we're exploring is how much creative direction can survive an edit. Can you change a shot's aspect ratio, duration or choreography while keeping the gestures that make it work?

## Principles

- Author in TypeScript. Resolve layout, geometry and procedural construction into data that can be queried without running the authoring program again.
- Give layers stable identities. Let unrelated tools inspect the same poses, clocks and inputs.
- Express specific intentions when they are measurable. Keep the failing state so someone can inspect it. Be explicit about the limits of the search.
- Preserve curves when a target can express them. Report baking, approximations and omissions when it cannot.
- Judge a film in motion. Bounds can tell us when a wing leaves the frame. Deciding whether that exit adds energy belongs to the director.

[Penumbra](examples/kinetic.ts) is our first test of this idea. [Open questions](OPEN.md) describe where the experiment goes next.
