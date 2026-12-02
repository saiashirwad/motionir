import { curve as evaluateCurve, type Curve } from "./evaluate.ts";
import type { Animatable, Event, Id, Property, Subject, Trace } from "./model.ts";
import { influences, scenarios, type Interval } from "./prove.ts";
import type { Checked } from "./validate.ts";

export type Severity = "error" | "warning";

export type Evidence =
  | { readonly kind: "static" }
  | { readonly kind: "counterexample"; readonly trace: Trace; readonly during: ReadonlyArray<Interval> };

export interface Finding<Data> {
  readonly at: Subject;
  readonly related: ReadonlyArray<Subject>;
  readonly data: Data;
  readonly evidence: Evidence;
}

export interface Context {
  readonly motion: Checked;
  readonly nodes: ReadonlyArray<Id>;
  readonly curve: <P extends Property>(node: Id, property: P) => Curve<Animatable[P]>;
  readonly scenarios: (nodes: ReadonlyArray<Id>) => ReadonlyArray<ReadonlyArray<Event>>;
}

export interface Rule<Options = void, Data = unknown, Defaults extends Partial<Options> = {}> {
  readonly name: string;
  readonly defaults: Defaults;
  readonly check: (context: Context, options: Options) => Iterable<Finding<Data>>;
  readonly describe: (data: Data, options: Options) => string;
}

export interface Settings {
  readonly label?: string;
  readonly severity?: Severity;
  readonly within?: Id | ReadonlyArray<Id>;
}

export interface Diagnostic<Data = unknown> extends Finding<Data> {
  readonly rule: string;
  readonly label: string;
  readonly severity: Severity;
  readonly options: unknown;
  readonly message: string;
}

export interface Outcome {
  readonly rule: string;
  readonly label: string;
  readonly severity: Severity;
  readonly options: unknown;
  readonly diagnostics: ReadonlyArray<Diagnostic>;
}

type AnyRule = Rule<any, any, any>;

type OptionsOf<R> = R extends Rule<infer O, any, infer G> ? (unknown extends O ? never : [O] extends [void] ? void : Omit<O, keyof G> & Partial<Pick<O, Extract<keyof G, keyof O>>>) : never;

export type Use<R extends AnyRule> =
  [OptionsOf<R>] extends [void] ? readonly [rule: R] | readonly [rule: R, options: undefined, settings: Settings]
  : {} extends OptionsOf<R> ? readonly [rule: R] | readonly [rule: R, options: NoInfer<OptionsOf<R>>] | readonly [rule: R, options: NoInfer<OptionsOf<R>>, settings: Settings]
  : readonly [rule: R, options: NoInfer<OptionsOf<R>>] | readonly [rule: R, options: NoInfer<OptionsOf<R>>, settings: Settings];

type Loose = readonly [rule: AnyRule, options: unknown, settings: Settings | undefined];

export function audit<const T extends ReadonlyArray<AnyRule>>(motion: Checked, uses: { readonly [I in keyof T]: Use<T[I]> }): ReadonlyArray<Outcome> {
  return run(motion, uses as ReadonlyArray<Loose>);
}

export function lint<const T extends ReadonlyArray<AnyRule>>(motion: Checked, uses: { readonly [I in keyof T]: Use<T[I]> }): ReadonlyArray<Diagnostic> {
  return run(motion, uses as ReadonlyArray<Loose>).flatMap((outcome) => outcome.diagnostics);
}

export type Registry = Readonly<Record<string, AnyRule>>;

export type Config = ReadonlyArray<readonly [name: string, options?: object, settings?: Settings]>;

export function auditConfig(motion: Checked, registry: Registry, config: Config): ReadonlyArray<Outcome> {
  return run(
    motion,
    config.map(([name, options, settings]): Loose => {
      const rule = registry[name];
      if (rule === undefined) throw new Error(`unknown rule ${name}`);
      return [rule, options, settings];
    }),
  );
}

function run(motion: Checked, uses: ReadonlyArray<Loose>): ReadonlyArray<Outcome> {
  const curves = new Map<string, Curve<unknown>>();
  const curve = <P extends Property>(node: Id, property: P): Curve<Animatable[P]> => {
    const key = JSON.stringify([node, property]);
    const cached = curves.get(key) ?? evaluateCurve(motion, node, property);
    curves.set(key, cached);
    return cached as Curve<Animatable[P]>;
  };
  const scope = (within: Settings["within"]): ReadonlyArray<Id> => {
    const order: Id[] = [];
    const visit = (id: Id) => {
      if (motion.nodes[id] === undefined || order.includes(id)) return;
      order.push(id);
      const node = motion.nodes[id];
      if (node?.kind === "group") node.children.forEach(visit);
    };
    const roots = within === undefined ? [motion.root] : typeof within === "string" ? [within] : within;
    roots.forEach(visit);
    return order;
  };
  const context = (nodes: ReadonlyArray<Id>): Context => ({
    motion,
    nodes,
    curve,
    scenarios: (subjects) => scenarios(motion, influences(motion, subjects)),
  });
  return uses.map(([rule, given, settings = {}]: Loose) => {
    const options = given === undefined && Object.keys(rule.defaults ?? {}).length === 0 ? undefined : { ...rule.defaults, ...(given as object) };
    const severity = settings.severity ?? "error";
    const label = settings.label ?? rule.name;
    const diagnostics = Array.from(rule.check(context(scope(settings.within)), options), (finding): Diagnostic => ({
      ...finding,
      rule: rule.name,
      label,
      severity,
      options,
      message: rule.describe(finding.data, options),
    }));
    return { rule: rule.name, label, severity, options, diagnostics };
  });
}
