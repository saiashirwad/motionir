import { scene } from "motionir";

export const slot = scene({ size: [100, 100] }, (s) => {
  s.hole("avatar", { size: [40, 40] });
});
