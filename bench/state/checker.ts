import { keyframes, scene, time } from "motionir";
import { apart } from "motionir/expr";
import { check, runChecks } from "motionir/check";
import { at } from "motionir/query";

const predicate = apart("fixed", "moving");
const spec = check("Squares stay apart", predicate);

function probe(
  driver: "time" | "range" | "mixed" | "crossing",
  x: number,
  side = 10,
  y = 10,
  initial = 0,
) {
  const target = scene({ size: [420, 40], duration: 1 }, (s) => {
    const clock =
      driver === "time" ? time : s.range("p", { min: 0, max: 1, initial });
    s.rect("fixed", {
      size: [side, side],
      offset:
        driver === "mixed"
          ? keyframes(time, [0, [x, 30]], [0.5, [x, y]], [1, [x, 30]])
          : driver === "crossing"
            ? keyframes(time, [0, [x, 0]], [1, [x, 20]])
            : [x, y],
    });
    s.rect("moving", {
      size: [side, side],
      offset: keyframes(clock, [0, [10, 10]], [1, [410, 10]]),
    });
  });
  const center = (x - 10) / 400;
  const witness =
    driver === "time"
      ? { time: center }
      : { time: driver === "range" ? 0 : 0.5, params: { p: center } };
  const expected = Math.abs(y - 10) < side ? "fail" : "pass";
  const replay = at(target, witness).holds(predicate) ? "pass" : "fail";
  if (replay !== expected) throw new Error("Replay disagrees with geometry");
  const [outcome] = runChecks(target, [spec]).outcomes;
  if (!outcome) throw new Error("Missing outcome");
  if (
    outcome.status === "fail" &&
    at(target, outcome.counterexample.trace).holds(predicate)
  )
    throw new Error("Invalid counterexample");
  return {
    driver,
    x,
    side,
    y,
    initial,
    center,
    expected,
    actual: outcome.status,
  };
}

for (const driver of ["time", "range"] as const) {
  for (const [start, side] of [
    [30, 10],
    [37, 1],
  ] as const) {
    const sweep = Array.from({ length: 19 }, (_, i) =>
      probe(driver, start + i * 20, side),
    );
    const misses = sweep.filter((row) => row.actual !== row.expected);
    console.log(
      driver,
      "side",
      side,
      "misses",
      misses.length,
      "/",
      sweep.length,
      "at x",
      misses.map((row) => row.x).join(", "),
    );
    console.table([sweep[0]!, sweep[9]!, sweep[18]!]);
  }
  console.table([probe(driver, 210, 10, 30), probe(driver, 123, 1)]);
}
console.table([
  probe("range", 110),
  probe("range", 110, 10, 10, 0.25),
  probe("mixed", 110),
  probe("mixed", 110, 10, 10, 0.25),
  probe("crossing", 110, 1),
  probe("crossing", 110, 1, 10, 0.25),
]);
