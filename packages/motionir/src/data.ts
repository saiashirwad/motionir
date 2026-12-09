export {
  channels,
  isBool,
  isNum,
  isPredicate,
  mkBool,
  mkNum,
  mkRule,
  type Bool,
  type BoolData,
  type Channel,
  type Num,
  type NumData,
  type Predicate,
  type Rule,
  type RuleData,
} from "./ast.ts";
export { freeze, properties } from "./ir.ts";
export { isScene, mkScene, type SceneData } from "./types.ts";
export { traceIssues, validateIR } from "./validate.ts";
