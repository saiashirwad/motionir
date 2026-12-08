import { demo as checkout } from "./checkout.ts";
import type { Demo } from "./demo.ts";
import { demo as deploy } from "./deploy.ts";
import { demo as launch } from "./launch.ts";

export const demos: Readonly<Record<string, Demo>> = {
  launch,
  checkout,
  deploy,
};
