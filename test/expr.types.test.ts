import { expect, test } from "bun:test";
import type { ChoiceRef, NodeRef } from "motionir";
import { expr as E } from "./support/internal.ts";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
type Fits<A, B> = [A] extends [B] ? true : false;

type Screen = ChoiceRef<"bag" | "paying">;

export type Checks = [
  Expect<Equal<Fits<E.Bool, E.NumLike>, false>>,
  Expect<Equal<Fits<E.Num, E.Bool>, false>>,
  Expect<Equal<Fits<number, E.NumLike>, true>>,
  Expect<Equal<Fits<E.Bool, Parameters<typeof E.add>[0]>, false>>,
  Expect<Equal<Fits<E.Bool, Parameters<typeof E.ge>[1]>, false>>,
  Expect<Equal<Fits<E.Bool, Parameters<typeof E.delay>[1]>, false>>,
  Expect<Equal<Fits<E.Num, Parameters<typeof E.and>[0]>, false>>,
  Expect<Equal<Fits<E.Num, Parameters<typeof E.implies>[0]>, false>>,
  Expect<Equal<Fits<NodeRef<"rect">, Parameters<typeof E.chars>[0]>, false>>,
  Expect<Equal<Fits<NodeRef<"text">, Parameters<typeof E.chars>[0]>, true>>,
  Expect<Equal<Fits<"offset.z", Parameters<typeof E.prop>[1]>, false>>,
  Expect<Equal<Fits<"fill.a", Parameters<typeof E.prop>[1]>, true>>,
  Expect<Equal<Fits<"done", Parameters<typeof E.is<"bag" | "paying">>[1]>, false>>,
  Expect<Equal<Fits<"paying", Parameters<typeof E.is<"bag" | "paying">>[1]>, true>>,
  Expect<Equal<Fits<Screen, Parameters<typeof E.is<"bag" | "paying">>[0]>, true>>,
];

test("builders produce the documented shapes", () => {
  const box = { ref: "node", id: "card", kind: "rect" } as const;
  expect(E.ge(E.left(box), 4)).toEqual({ kind: "ge", a: { kind: "edge", node: "card", side: "left" }, b: { kind: "lit", value: 4 }, slack: 1e-6 });
  expect(E.width("card")).toEqual({ kind: "sub", a: E.right("card"), b: E.left("card") });
  expect(E.iff(E.shown("a"), E.is("screen", "paying"))).toEqual(E.and(E.or(E.not(E.shown("a")), E.is("screen", "paying")), E.or(E.not(E.is("screen", "paying")), E.shown("a"))));
  expect(E.delay(0.5, 3)).toEqual({ kind: "delay", by: 0.5, of: { kind: "lit", value: 3 } });
});
