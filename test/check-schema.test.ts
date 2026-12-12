import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import type { Scene, Trace } from "motionir";
import { runChecks, type Check, type Outcome } from "motionir/check";
import { at } from "motionir/query";
import {
  CheckSchema,
  OutcomeSchema,
  sceneModule,
} from "@motionir/effect/schema";

const showcase = join(import.meta.dir, "..", "examples");
const dirs = [showcase, join(import.meta.dir, "fixtures")];

const examples = await Promise.all(
  dirs
    .flatMap((dir) =>
      readdirSync(dir)
        .filter((file) => file.endsWith(".ts"))
        .map((file) => [dir, file] as const),
    )
    .map(async ([dir, file]) => {
      const scenes = sceneModule(await import(join(dir, file)));
      const [scene] = Object.values(scenes);
      if (scene === undefined) throw new Error(`${file} exports no scene`);
      return { name: file.slice(0, -3), dir, scene, checks: scene.checks };
    }),
);

const trip = <T, E>(schema: Schema.Codec<T, E>, value: T): T =>
  Schema.decodeUnknownSync(schema)(
    JSON.parse(JSON.stringify(Schema.encodeSync(schema)(value))),
  );

const verdict = (scene: Scene, check: Check, trace: Trace) =>
  at(scene, trace).holds(check.holds);

const tracesOf = (scene: Scene): ReadonlyArray<Trace> => {
  const duration = scene.ir.duration;
  const params = Object.fromEntries(
    Object.entries(scene.ir.params).map(([id, param]) => [
      id,
      param.kind === "choice" ? param.values.at(-1)! : param.max,
    ]),
  );
  return [0, duration / 3, duration / 2, duration].flatMap((time) => [
    { time, params: {} },
    { time, params },
  ]);
};

const statuses = (outcomes: ReadonlyArray<Outcome>) =>
  outcomes.map((outcome) => [outcome.label, outcome.status]);

describe("every example check survives JSON and still evaluates", () => {
  for (const { name, scene, checks } of examples)
    test(name, () => {
      for (const check of checks) {
        const decoded = trip(CheckSchema, check);
        expect(decoded).toEqual(check);
        for (const trace of tracesOf(scene))
          expect(verdict(scene, decoded, trace)).toBe(
            verdict(scene, check, trace),
          );
      }
    });
});

describe("decoded predicates keep their operators", () => {
  test("combinators on a decoded predicate build the same predicate", () => {
    const { checks } = examples.find((each) => each.name === "telemetry")!;
    for (const check of checks) {
      const decoded = trip(CheckSchema, check).holds;
      expect(decoded.not()).toEqual(check.holds.not());
      expect(decoded.and(decoded)).toEqual(check.holds.and(check.holds));
    }
  });

  test("encoding yields plain data", () => {
    const { checks } = examples.find((each) => each.name === "telemetry")!;
    const plain = Schema.encodeSync(CheckSchema)(checks[0]!);
    expect(JSON.parse(JSON.stringify(plain))).toStrictEqual(plain);
  });

  test("malformed predicates are rejected", () => {
    const decode = Schema.decodeUnknownSync(CheckSchema);
    const base = { label: "x", severity: "error" };
    expect(() => decode({ ...base, holds: { kind: "nope" } })).toThrow();
    expect(() =>
      decode({
        ...base,
        holds: { kind: "ge", a: { kind: "lit", value: 1 }, slack: 0 },
      }),
    ).toThrow();
    expect(() =>
      decode({ ...base, holds: { kind: "and", of: [{ kind: "apart" }] } }),
    ).toThrow();
  });
});

describe("examples pass their checks and bug-* examples surface failing checks", () => {
  for (const { name, scene, checks } of examples.filter(
    ({ dir }) => dir === showcase,
  ))
    test(name, () => {
      const report = runChecks(scene, checks);
      expect(report.coverage).toBe("sampled");
      if (name.startsWith("bug-")) {
        expect(report.ok).toBe(false);
        expect(report.fail).toBeGreaterThan(0);
      } else {
        expect(report.ok).toBe(true);
        expect(report.fail).toBe(0);
      }
      for (const outcome of report.outcomes) {
        if (outcome.status === "fail")
          expect(
            verdict(scene, outcome.check, outcome.counterexample.trace),
          ).toBe(false);
      }
    });
});

describe("outcomes survive JSON and give the same results", () => {
  for (const name of ["architecture", "protocol", "telemetry"])
    test(name, () => {
      const { scene, checks } = examples.find((each) => each.name === name)!;
      const outcomes = runChecks(scene, checks).outcomes;
      const decoded = outcomes.map((outcome) => trip(OutcomeSchema, outcome));
      expect(decoded).toEqual([...outcomes]);
      expect(
        statuses(
          runChecks(
            scene,
            decoded.map((each) => each.check),
          ).outcomes,
        ),
      ).toEqual(statuses(outcomes));
      for (const [index, outcome] of decoded.entries()) {
        const traces =
          outcome.status === "fail"
            ? [outcome.counterexample.trace, ...tracesOf(scene)]
            : tracesOf(scene);
        for (const trace of traces)
          expect(verdict(scene, outcome.check, trace)).toBe(
            verdict(scene, outcomes[index]!.check, trace),
          );
      }
    });
});
