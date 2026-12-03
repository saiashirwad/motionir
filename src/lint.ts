import { Result, Schema, SchemaAST, SchemaGetter } from "effect";
import { curve as evaluateCurve, type Curve } from "./evaluate.ts";
import { NodeId, Subject, Trace, type Animatable, type Event, type Id, type Motion, type Property } from "./model.ts";
import { influences, scenarios } from "./scenarios.ts";
import type { Checked } from "./validate.ts";

export const Severity = Schema.Literals(["error", "warning"]);
export type Severity = typeof Severity.Type;

export const Interval = Schema.Struct({ from: Schema.Finite, to: Schema.Finite });
export type Interval = typeof Interval.Type;

export const Evidence = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("static") }),
  Schema.Struct({ kind: Schema.Literal("counterexample"), trace: Trace, during: Schema.Array(Interval) }),
]);
export type Evidence = typeof Evidence.Type;

export const Finding = Schema.Struct({ at: Subject, related: Schema.Array(Subject), data: Schema.Unknown, evidence: Evidence });
export type Finding<Data = unknown> = Omit<typeof Finding.Type, "data"> & { readonly data: Data };

export const Settings = Schema.Struct({
  label: Schema.optionalKey(Schema.String),
  severity: Schema.optionalKey(Severity),
  within: Schema.optionalKey(Schema.Array(NodeId)),
});
export type Settings = typeof Settings.Type;

export const Diagnostic = Schema.Struct({
  ...Finding.fields,
  rule: Schema.String,
  label: Schema.String,
  severity: Severity,
  options: Schema.Unknown,
  message: Schema.String,
});
export type Diagnostic = typeof Diagnostic.Type;

export const Outcome = Schema.Struct({
  rule: Schema.String,
  label: Schema.String,
  severity: Severity,
  options: Schema.Unknown,
  diagnostics: Schema.Array(Diagnostic),
});
export type Outcome = typeof Outcome.Type;

export const Report = Schema.Array(Outcome);
export type Report = typeof Report.Type;

export interface Structure {
  readonly motion: Motion;
  readonly nodes: ReadonlyArray<Id>;
}

export interface Context extends Structure {
  readonly motion: Checked;
  readonly curve: <P extends Property>(node: Id, property: P) => Curve<Animatable[P]>;
  readonly scenarios: (nodes: ReadonlyArray<Id>) => ReadonlyArray<ReadonlyArray<Event>>;
}

interface Definition<Options extends Schema.Top, Data extends Schema.Top, C extends Structure> {
  readonly options: Options;
  readonly data?: Data;
  readonly check: (context: C, options: NoInfer<Options["Type"]>) => Iterable<Finding<NoInfer<Data["Type"]>>>;
  readonly describe: (data: NoInfer<Data["Type"]>, options: NoInfer<Options["Type"]>) => string;
}

export interface Rule<Name extends string = string, Options extends Schema.Top = Schema.Top, Data extends Schema.Top = Options, C extends Structure = Context> {
  readonly name: Name;
  readonly options: Options;
  readonly data: Data;
  readonly check: (context: C, options: Options["Type"]) => Iterable<Finding<Data["Type"]>>;
  readonly describe: (data: Data["Type"], options: Options["Type"]) => string;
  (...given: {} extends Options["Encoded"] ? [options?: Options["Encoded"]] : [options: Options["Encoded"]]): Use<C>;
}

export type AnyRule<C extends Structure = Context> = Rule<any, any, any, C>;

export interface Use<C extends Structure = Context> {
  readonly rule: AnyRule<C>;
  readonly options: unknown;
  readonly settings: Settings;
  readonly as: (label: string) => Use<C>;
  readonly in: (...nodes: ReadonlyArray<Id>) => Use<C>;
  readonly warn: () => Use<C>;
}

function use<C extends Structure>(rule: AnyRule<C>, options: unknown, settings: Settings): Use<C> {
  return {
    rule,
    options,
    settings,
    as: (label) => use(rule, options, { ...settings, label }),
    in: (...nodes) => use(rule, options, { ...settings, within: nodes }),
    warn: () => use(rule, options, { ...settings, severity: "warning" }),
  };
}

export function rule<const Name extends string, Options extends Schema.Top, const Data extends Schema.Top = Options, C extends Structure = Context>(
  name: Name,
  definition: Definition<Options, Data, C>,
): Rule<Name, Options, Data, C> {
  const call = (options?: unknown) => use(call as unknown as AnyRule<C>, options ?? {}, {});
  return Object.defineProperties(call, {
    name: { value: name },
    options: { value: definition.options },
    data: { value: definition.data ?? definition.options },
    check: { value: definition.check },
    describe: { value: definition.describe },
  }) as unknown as Rule<Name, Options, Data, C>;
}

type Entry<R> = R extends AnyRule
  ? {} extends R["options"]["Encoded"]
    ? readonly [name: R["name"], options?: R["options"]["Encoded"], settings?: Settings]
    : readonly [name: R["name"], options: R["options"]["Encoded"], settings?: Settings]
  : never;

export function config<const R extends ReadonlyArray<AnyRule>>(rules: R): Schema.Codec<ReadonlyArray<Use>, ReadonlyArray<Entry<R[number]>>> {
  const entry = Schema.Union(
    rules.map((found) => Schema.Tuple([Schema.Literal(found.name), Schema.optionalKey(Schema.toEncoded(found.options)), Schema.optionalKey(Settings)])),
  ).pipe(
    Schema.decodeTo(
      Schema.declare((value: unknown): value is Use => typeof value === "object" && value !== null && "rule" in value && "settings" in value),
      {
        decode: SchemaGetter.transform(([name, options = {}, settings = {}]: readonly [string, unknown?, Settings?]) => use(rules.find((found) => found.name === name)!, options, settings)),
        encode: SchemaGetter.transform((found: Use): readonly [string, unknown, Settings] => [found.rule.name, found.options, found.settings]),
      },
    ),
  );
  return Schema.Array(entry) as unknown as Schema.Codec<ReadonlyArray<Use>, ReadonlyArray<Entry<R[number]>>>;
}

export function audit(motion: Checked, uses: ReadonlyArray<Use>): ReadonlyArray<Outcome>;
export function audit(motion: Motion, uses: ReadonlyArray<Use<Structure>>): ReadonlyArray<Outcome>;
export function audit(motion: Motion, uses: ReadonlyArray<Use>): ReadonlyArray<Outcome> {
  return run(motion, uses);
}

export function lint(motion: Checked, uses: ReadonlyArray<Use>): ReadonlyArray<Diagnostic>;
export function lint(motion: Motion, uses: ReadonlyArray<Use<Structure>>): ReadonlyArray<Diagnostic>;
export function lint(motion: Motion, uses: ReadonlyArray<Use>): ReadonlyArray<Diagnostic> {
  return run(motion, uses).flatMap((outcome) => outcome.diagnostics);
}

function references(ast: SchemaAST.AST, value: unknown): ReadonlyArray<string> {
  if (SchemaAST.resolve(ast)?.reference === "node") return typeof value === "string" ? [value] : [];
  if (SchemaAST.isObjects(ast) && typeof value === "object" && value !== null) {
    const fields = value as Readonly<Record<PropertyKey, unknown>>;
    return [
      ...ast.propertySignatures.flatMap((property) => references(property.type, fields[property.name])),
      ...ast.indexSignatures.flatMap((index) => Object.values(fields).flatMap((item) => references(index.type, item))),
    ];
  }
  if (SchemaAST.isArrays(ast) && Array.isArray(value)) {
    return value.flatMap((item, i) => {
      const type = ast.elements[i] ?? ast.rest[0];
      return type === undefined ? [] : references(type, item);
    });
  }
  if (SchemaAST.isUnion(ast)) {
    return ast.types.filter((member) => Schema.is(Schema.make(member))(value)).flatMap((member) => references(member, value));
  }
  return [];
}

function run(motion: Motion, uses: ReadonlyArray<Use>): ReadonlyArray<Outcome> {
  const checked = motion as Checked;
  const curves = new Map<string, Curve<unknown>>();
  const curve = <P extends Property>(node: Id, property: P): Curve<Animatable[P]> => {
    const key = JSON.stringify([node, property]);
    const cached = curves.get(key) ?? evaluateCurve(checked, node, property);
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
    (within ?? [motion.root]).forEach(visit);
    return order;
  };
  const context = (nodes: ReadonlyArray<Id>): Context => ({
    motion: checked,
    nodes,
    curve,
    scenarios: (subjects) => scenarios(checked, influences(checked, subjects)),
  });
  return uses.map(({ rule, options: given, settings }) => {
    const severity = settings.severity ?? "error";
    const label = settings.label ?? rule.name;
    const refuse = (options: unknown, problems: ReadonlyArray<Pick<Diagnostic, "at" | "message">>): Outcome => ({
      rule: rule.name,
      label,
      severity,
      options,
      diagnostics: problems.map(({ at, message }) => ({ at, related: [], data: undefined, evidence: { kind: "static" }, rule: rule.name, label, severity: "error", options, message })),
    });
    const decoded = Schema.decodeUnknownResult(rule.options)(given);
    if (Result.isFailure(decoded)) return refuse(given, [{ at: { kind: "motion" }, message: `invalid options for ${rule.name}: ${decoded.failure.message}` }]);
    const options = decoded.success;
    const missing = references(rule.options.ast, options).filter((id) => motion.nodes[id] === undefined);
    if (missing.length > 0) return refuse(options, missing.map((id) => ({ at: { kind: "node", node: id }, message: `unknown node ${id}` })));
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
