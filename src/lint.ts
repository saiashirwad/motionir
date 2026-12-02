import type { ClockId, Id, InputId, Motion } from "./model.ts";
import type { Checked } from "./validate.ts";

export type Subject =
  | { readonly kind: "motion" }
  | { readonly kind: "node"; readonly id: Id }
  | { readonly kind: "clock"; readonly id: ClockId }
  | { readonly kind: "input"; readonly id: InputId }
  | { readonly kind: "lane"; readonly index: number }
  | { readonly kind: "variant"; readonly index: number };

export interface Finding {
  readonly at: Subject;
  readonly message: string;
}

export interface Diagnostic extends Finding {
  readonly rule: string;
}

export interface Rule<M extends Motion = Checked> {
  readonly name: string;
  check(motion: M): Iterable<Finding>;
}

export function lint<M extends Motion>(motion: M, rules: ReadonlyArray<Rule<M>>): ReadonlyArray<Diagnostic> {
  return rules.flatMap((rule) => Array.from(rule.check(motion), (finding) => ({ rule: rule.name, ...finding })));
}
