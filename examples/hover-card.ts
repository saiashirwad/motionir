import { choice, group, keys, loop, motion, range, shape, span, text, when } from "../src/build.ts";
import { curve, valueAt } from "../src/evaluate.ts";
import { lint, type Rule } from "../src/lint.ts";
import type { Event, Trace } from "../src/model.ts";
import { validate } from "../src/validate.ts";

const built = motion("stage", { duration: 4 }, function* () {
  const intro = yield* span("intro", 0.5, 1);
  const breathe = yield* loop("breathe", 2);
  const hover = yield* choice("hover", ["idle", "hovered", "pressed"], 0.25);
  const volume = yield* range("volume", 0, 1);

  yield* group(
    "card",
    function* () {
      yield* shape("background");
      yield* text("title", { offset: when(hover, { hovered: [4, 0] }) });
      yield* shape("badge", { scale: keys(breathe, [0, [1, 1]], [1, [1.15, 1.15]], [2, [1, 1]]) });
    },
    {
      opacity: keys(intro, [0, 0], [1, 1]),
      offset: when(hover, { hovered: [0, -8], pressed: [0, 2] }),
    },
  );
  yield* shape("knob", { rotate: keys(volume, [0, -135], [1, 135]) });
});

const result = validate(built.motion);
if (result.kind === "invalid") throw new Error(JSON.stringify(result.diagnostics, null, 2));
const scene = result.motion;
const { card, badge, knob, hover, volume } = built.refs;

const badgeStaysSmall: Rule = {
  name: "badge-stays-small",
  *check(motion) {
    const found = curve(motion, badge, "scale");
    if (found.kind !== "track") return;
    for (const piece of found.pieces) {
      const largest = Math.max(piece.start[0], piece.end[0]);
      if (largest > 1.1) {
        yield {
          at: { kind: "property", node: badge, property: "scale" },
          related: [],
          message: `reaches ${largest} between ${piece.from}s and ${piece.to}s`,
        };
      }
    }
  },
};

const at = (time: number, ...events: Event[]): Trace => ({ time, events });
const press: Event[] = [
  { kind: "choose", at: 0.5, input: hover, value: "hovered" },
  { kind: "choose", at: 1, input: hover, value: "pressed" },
];

console.log("kind:", scene.kind);
console.log("card opacity at 0s, 1s, 2s:", [0, 1, 2].map((t) => valueAt(scene, card, "opacity", at(t))));
console.log("card offset while pressing:", [1, 1.125, 1.25].map((t) => valueAt(scene, card, "offset", at(t, ...press))));
console.log("knob rotation at volume 0.5:", valueAt(scene, knob, "rotate", at(0, { kind: "set", at: 0, input: volume, value: 0.5 })));
console.log("card opacity curve:", curve(scene, card, "opacity"));
console.log("lint:", lint(scene, [badgeStaysSmall]));
console.log("ir:", JSON.stringify(scene, null, 2));
