import type { Subject } from "./model.ts";
import type { Checked } from "./validate.ts";

export interface Finding {
  readonly at: Subject;
  readonly related: ReadonlyArray<Subject>;
  readonly message: string;
}

export interface Diagnostic extends Finding {
  readonly rule: string;
}

export interface Rule {
  readonly name: string;
  check(motion: Checked): Iterable<Finding>;
}

export function lint(motion: Checked, rules: ReadonlyArray<Rule>): ReadonlyArray<Diagnostic> {
  return rules.flatMap((rule) => Array.from(rule.check(motion), (finding) => ({ rule: rule.name, ...finding })));
}
