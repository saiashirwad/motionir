import { expect, test } from "bun:test";
import { scene } from "motionir";
import { validateIR } from "motionir/ir";
import { at } from "motionir/query";
import { replaceLabel, cut, inspect } from "./edit.ts";

const original = scene({ size: [320, 180], duration: 1 }, (s) => {
  s.text("prefix", { content: "git revert", fontSize: 24, offset: [80, 90] });
  s.text("value", { content: "abc1234", fontSize: 24, offset: [220, 90] });
});
test("a longer label fits the previous footprint without moving its neighbors", () => {
  const { ir, changed } = replaceLabel(original.ir, "abc1234", "f09de41b72ca");
  expect(changed).toEqual(["value"]);
  expect(validateIR(ir)).toEqual([]);
  expect(ir.bindings.prefix).toBe(original.ir.bindings.prefix);
  const a = at(original, 0),
    b = at(ir, 0);
  expect(a.value("value", "content")).toBe("abc1234");
  expect(b.value("value", "content")).toBe("f09de41b72ca");
  expect(a.bounds("value")!.max[0]).toBeCloseTo(b.bounds("value")!.max[0], 6);
  expect(inspect(ir, "f09de41b72ca", 30, [["value"]])[0]!.command).toBe(false);
  expect(inspect(ir, "f09de41b72ca", 30)[0]!.command).toBe(true);
});

test("the edit reserves contiguous holds, preserves order and rejects an impossible budget", () => {
  const minimum = { failure: 3, commit: 3, command: 5, passed: 4, brand: 3 };
  const samples = Array.from({ length: 50 }, (_, i) => ({
    visible: [],
    failure: i < 5,
    commit: i >= 20 && i < 24,
    command: i >= 25 && i < 31,
    passed: i >= 31 && i < 40,
    brand: i >= 44,
  }));
  const { source, report } = cut(samples, 24, minimum);
  expect(source).toHaveLength(24);
  expect(source.every((index, i) => i === 0 || source[i - 1]! < index)).toBe(
    true,
  );
  expect(report.every((row) => row.edited >= row.floor)).toBe(true);
  expect(report.some((row) => row.uniform < row.floor)).toBe(true);
  expect(() => cut(samples, 16, minimum)).toThrow("budget");
  expect(() => cut(samples, 24, { ...minimum, command: 7 })).toThrow("command");
});
