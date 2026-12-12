import { at } from "motionir/query";
import { kinetic, penumbra } from "../../examples/kinetic.ts";

const frames = penumbra({
  entry: [868.45, 461],
  totality: [1011.53, 473.78],
  climb: [869.65, 352.02],
});
const intervals = penumbra({
  entry: [868.42055, 461],
  totality: [1011.51036, 473.79855],
  climb: [869.51077, 351.93319],
});

for (const [edit, shot] of Object.entries({
  original: kinetic,
  frames,
  intervals,
})) {
  let violations = 0;
  let clearance = Infinity;
  let worstTime = 0;
  for (let ms = 0; ms <= 12000; ms++) {
    const time = ms / 1000;
    const { min, max } = at(shot, time).bounds("flight")!;
    const margin = Math.min(
      min[0] - 430,
      min[1] - 120,
      1470 - max[0],
      740 - max[1],
    );
    if (margin < 0) violations++;
    if (margin < clearance) {
      clearance = margin;
      worstTime = time;
    }
  }
  const eye = (t: number) => {
    const { min, max } = at(shot, t).bounds("flight/eye")!;
    return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2] as const;
  };
  const [x, y] = eye(6);
  const targets =
    x >= 1110 &&
    x <= 1125 &&
    y >= 410 &&
    y <= 425 &&
    eye(4.2)[0] >= 1320 &&
    eye(7.9)[0] <= 955;
  let displacement = 0;
  for (const t of [0, 2.6, 4.2, 6, 7.9, 10, 12]) {
    const before = at(kinetic, t).value("flight", "offset");
    const after = at(shot, t).value("flight", "offset");
    displacement += (before[0] - after[0]) ** 2 + (before[1] - after[1]) ** 2;
  }
  console.log({
    edit,
    violations,
    clearance,
    worstTime,
    targets,
    displacement,
  });
}
