import { choice, group, keys, loop, motion, range, shape, span, text, when } from "../src/build.ts";
import { valueAt, type Moment } from "../src/evaluate.ts";
import { lint, type Rule } from "../src/lint.ts";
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
    for (const t of [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]) {
      const [x] = valueAt(motion, badge, "scale", { time: t, inputs: {} });
      if (x > 1.1) yield { at: { kind: "node", id: badge }, message: `scale ${x} at ${t}s is above 1.1` };
    }
  },
};

const at = (time: number, inputs: Moment["inputs"] = {}): Moment => ({ time, inputs });
const pressedAt = (since: number) => ({ [hover]: { kind: "choice", value: "pressed", from: "hovered", since } }) as const;

console.log("kind:", scene.kind);
console.log("card opacity at 0s, 1s, 2s:", [0, 1, 2].map((t) => valueAt(scene, card, "opacity", at(t))));
console.log("card offset while pressing:", [1, 1.125, 1.25].map((t) => valueAt(scene, card, "offset", at(t, pressedAt(1)))));
console.log("knob rotation at volume 0.5:", valueAt(scene, knob, "rotate", at(0, { [volume]: { kind: "range", value: 0.5 } })));
console.log("lint:", lint(scene, [badgeStaysSmall]));
console.log("ir:", JSON.stringify(scene, null, 2));
