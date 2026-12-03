import { reads } from "../../src/expr.ts";
import { scenarios } from "../../src/explore.ts";
import type { SceneIR, Trace } from "../../src/ir.ts";
import { motionOf } from "../../src/motion.ts";
import { lower, type CheckSpec } from "../../src/rules.ts";
import { holdsAt, solve } from "../../src/solve.ts";
import { traceView } from "../../src/view.ts";

export type Enumerated = { readonly status: "pass" } | { readonly status: "fail"; readonly trace: Trace } | { readonly status: "unknown" };

export function enumerate(ir: SceneIR, spec: Exclude<CheckSpec, { readonly kind: "sampled" }>): Enumerated {
  let unknown = false;
  for (const obligation of lower(ir, spec)) {
    const { holds } = obligation;
    for (const scenario of scenarios(ir, new Set(reads(ir, holds).inputs))) {
      const timeline = motionOf(ir).timeline(scenario);
      const solved = solve(traceView(timeline), holds, 0, timeline.until);
      for (const span of solved.fails) {
        const time = (span.from + span.to) / 2;
        if (!holdsAt(timeline.frame(time), holds)) return { status: "fail", trace: { time, inputs: scenario.inputs, events: scenario.events } };
      }
      if (!solved.complete) unknown = true;
    }
  }
  return unknown ? { status: "unknown" } : { status: "pass" };
}
