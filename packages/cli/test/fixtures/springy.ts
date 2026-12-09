import { cubic, scene } from "motionir";
import { onStage } from "motionir/expr";
import { check } from "motionir/prove";

export const springy = scene({ size: [400, 200], duration: 1 }, (s) => {
  const side = s.choice("side", ["left", "right"], {
    transition: 0.5,
    ease: cubic(0.3, -0.5, 0.6, 1),
  });
  s.rect("dot", {
    size: [10, 10],
    offset: side.match({ left: [100, 100], right: [300, 100] }),
  });
});

export const checks = [check("dot stays on stage", onStage("dot"))];
