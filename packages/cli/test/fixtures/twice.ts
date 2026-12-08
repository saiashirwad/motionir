import { scene } from "motionir";

export const twice = scene({ size: [100, 100] }, (s) => {
  s.rect("dot");
  s.rect("dot");
});
