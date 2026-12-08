import { expect, test } from "bun:test";
import type { ChoiceRef, LayerRef } from "motionir";
import * as P from "motionir/expr";
import { expr as E } from "./support/internal.ts";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
type Fits<A, B> = [A] extends [B] ? true : false;

type Screen = ChoiceRef<"bag" | "paying">;

export type Checks = [
  Expect<Equal<Fits<P.Bool, P.NumLike>, false>>,
  Expect<Equal<Fits<P.Num, P.Bool>, false>>,
  Expect<Equal<Fits<P.Num, P.Predicate>, false>>,
  Expect<Equal<Fits<P.Rule, P.Predicate>, true>>,
  Expect<Equal<Fits<P.Bool, P.Predicate>, true>>,
  Expect<Equal<Fits<number, P.NumLike>, true>>,
  Expect<Equal<Fits<P.Bool, Parameters<P.Num["add"]>[0]>, false>>,
  Expect<Equal<Fits<P.Bool, Parameters<P.Num["ge"]>[0]>, false>>,
  Expect<Equal<Fits<P.Bool, Parameters<typeof P.delay>[1]>, false>>,
  Expect<Equal<Fits<P.Num, Parameters<typeof P.and>[0]>, false>>,
  Expect<Equal<Fits<P.Num, Parameters<P.Bool["implies"]>[0]>, false>>,
  Expect<Equal<Fits<LayerRef<"rect">, Parameters<typeof P.chars>[0]>, false>>,
  Expect<Equal<Fits<LayerRef<"text">, Parameters<typeof P.chars>[0]>, true>>,
  Expect<Equal<Fits<"offset.z", Parameters<typeof P.prop>[1]>, false>>,
  Expect<Equal<Fits<"fill.a", Parameters<typeof P.prop>[1]>, true>>,
  Expect<
    Equal<Fits<"done", Parameters<typeof P.is<"bag" | "paying">>[1]>, false>
  >,
  Expect<
    Equal<Fits<"paying", Parameters<typeof P.is<"bag" | "paying">>[1]>, true>
  >,
  Expect<
    Equal<Fits<Screen, Parameters<typeof P.is<"bag" | "paying">>[0]>, true>
  >,
];

test("builders produce the documented shapes", () => {
  const box = { ref: "layer", id: "card", kind: "rect" } as const;
  expect(P.left(box).ge(4)).toMatchObject({
    kind: "ge",
    a: { kind: "edge", layer: "card", side: "left" },
    b: { kind: "lit", value: 4 },
    slack: 1e-6,
  });
  expect(P.width("card")).toMatchObject({
    kind: "sub",
    a: { kind: "edge", layer: "card", side: "right" },
    b: { kind: "edge", layer: "card", side: "left" },
  });
  expect(P.shown("a").iff(P.is("screen", "paying"))).toEqual(
    E.and(
      E.or(E.not(E.shown("a")), E.is("screen", "paying")),
      E.or(E.not(E.is("screen", "paying")), E.shown("a")),
    ),
  );
  expect(P.delay(0.5, 3)).toMatchObject({
    kind: "delay",
    by: 0.5,
    of: { kind: "lit", value: 3 },
  });
  expect(P.is("screen", "bag").implies(P.inside("a", "b"))).toMatchObject({
    kind: "ruleImplies",
    when: { kind: "is", param: "screen", values: ["bag"] },
    then: { kind: "inside", layer: "a", container: "b" },
  });
});
