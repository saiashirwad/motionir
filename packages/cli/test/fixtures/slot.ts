import { conic, scene } from "motionir";

export const slot = scene({ size: [100, 100] }, (s) => {
  s.rect("wheel", {
    size: [40, 40],
    fill: conic([0.5, 0.5], 45, [
      [0, "#ef4444"],
      [1, "#3b82f6"],
    ]),
  });
});
