import { expect, test } from "bun:test";
import { cubic, easing, keyframes, scene, time } from "motionir";
import { fits, onStage } from "motionir/expr";
import { check } from "motionir/prove";
import { at } from "motionir/query";
import { bugDiagramOverlap } from "../../examples/bug-diagram-overlap.ts";
import { requestFlow } from "../../examples/request-flow.ts";
import { oracleCheck, oracleChecks } from "./oracle.ts";

test("oracle passes every check in examples/request-flow.ts", () => {
  const results = oracleChecks(requestFlow, requestFlow.checks);
  expect(results.length).toBe(requestFlow.checks.length);
  for (const res of results) {
    expect(res.status).toBe("pass");
    expect(res.violation).toBeUndefined();
  }
});

test("oracle catches every bug in examples/bug-diagram-overlap.ts and passes clean checks", () => {
  const results = oracleChecks(bugDiagramOverlap, bugDiagramOverlap.checks);
  expect(results.length).toBe(bugDiagramOverlap.checks.length);
  const expectedFails = new Set([
    "Text layers do not overlap",
    "Text fits inside its container",
  ]);
  for (let i = 0; i < bugDiagramOverlap.checks.length; i++) {
    const chk = bugDiagramOverlap.checks[i]!;
    const res = results[i]!;
    if (expectedFails.has(chk.label)) {
      expect(res.status).toBe("fail");
      expect(res.violation).toBeDefined();
      expect(at(bugDiagramOverlap, res.violation!).holds(chk.holds)).toBe(
        false,
      );
    } else {
      expect(res.status).toBe("pass");
      expect(res.violation).toBeUndefined();
    }
  }
});

test("oracle catches C1 endpoint and knot soundness reproductions from review", () => {
  const stepEnd = scene({ size: [400, 200], duration: 2 }, (s) => ({
    box: s.rect("box", {
      size: [40, 40],
      offset: keyframes(time, [0, [100, 100], easing.step], [2, [500, 100]]),
      fill: "#ff0000",
    }),
  }));
  const c1a = check("on stage", onStage(stepEnd.refs.box));
  const r1a = oracleCheck(stepEnd, c1a);
  expect(r1a.status).toBe("fail");
  expect(at(stepEnd, r1a.violation!).holds(c1a.holds)).toBe(false);

  const discreteStart = scene({ size: [400, 200], duration: 2 }, (s) => ({
    box: s.rect("box", { size: [60, 40], offset: [200, 100], fill: "#111" }),
    label: s.text("label", {
      content: keyframes(time, [0, "THIS IS WAY TOO LONG FOR 60PX"], [2, "OK"]),
      offset: [200, 100],
      fontSize: 16,
      fill: "#fff",
    }),
  }));
  const c1b = check(
    "fits",
    fits(discreteStart.refs.label, discreteStart.refs.box),
  );
  const r1b = oracleCheck(discreteStart, c1b);
  expect(r1b.status).toBe("fail");
  expect(at(discreteStart, r1b.violation!).holds(c1b.holds)).toBe(false);

  const visibleStart = scene({ size: [400, 200], duration: 2 }, (s) => ({
    box: s.rect("box", {
      size: [40, 40],
      offset: [500, 100],
      visible: keyframes(time, [0, true], [2, false]),
      fill: "#f00",
    }),
  }));
  const c1v = check("visible at t=0", onStage(visibleStart.refs.box));
  const r1v = oracleCheck(visibleStart, c1v);
  expect(r1v.status).toBe("fail");
  expect(at(visibleStart, r1v.violation!).holds(c1v.holds)).toBe(false);

  const briefJump = scene({ size: [400, 200], duration: 4 }, (s) => ({
    box: s.rect("box", {
      size: [40, 40],
      offset: keyframes(
        time,
        [0, [100, 100], easing.step],
        [2, [500, 100], easing.step],
        [2.0001, [100, 100]],
      ),
      fill: "#f00",
    }),
  }));
  const c1c = check("brief step jump", onStage(briefJump.refs.box));
  const r1c = oracleCheck(briefJump, c1c);
  expect(r1c.status).toBe("fail");
  expect(at(briefJump, r1c.violation!).holds(c1c.holds)).toBe(false);

  const spanEnd = scene({ size: [400, 200], duration: 2 }, (s) => {
    const sp = s.span("sp", { start: 0.5, duration: 1.5 });
    const box = s.rect("box", {
      size: [40, 40],
      offset: keyframes(sp, [0, [100, 100], easing.step], [1.5, [500, 100]]),
      fill: "#f00",
    });
    return { sp, box };
  });
  const c1d = check("span step end", onStage(spanEnd.refs.box));
  const r1d = oracleCheck(spanEnd, c1d);
  expect(r1d.status).toBe("fail");
  expect(at(spanEnd, r1d.violation!).holds(c1d.holds)).toBe(false);
});

test("oracle catches M2 opacity slack, endpoint step, loop, range cut, and overshoot reproductions", () => {
  const sM2 = scene({ size: [400, 200], duration: 1 }, (s) => ({
    box: s.rect("box", {
      size: [40, 40],
      offset: [500, 100],
      opacity: 5e-7,
      fill: "#f00",
    }),
  }));
  const cM2 = check("on stage", onStage(sM2.refs.box));
  const rM2 = oracleCheck(sM2, cM2);
  expect(rM2.status).toBe("fail");
  expect(at(sM2, rM2.violation!).holds(cM2.holds)).toBe(false);

  const sF = scene({ size: [400, 200], duration: 2 }, (s) => {
    const mode = s.choice("mode", ["a", "b"]);
    const box = s.rect("box", {
      size: [40, 40],
      offset: mode.match({
        a: keyframes(time, [0, [100, 100], easing.step], [2, [500, 100]]),
        b: [100, 100],
      }),
      fill: "#f00",
    });
    return { mode, box };
  });
  const cF = check("on stage", onStage(sF.refs.box));
  const rF = oracleCheck(sF, cF);
  expect(rF.status).toBe("fail");
  expect(at(sF, rF.violation!).holds(cF.holds)).toBe(false);

  const sRange = scene({ size: [400, 200], duration: 1 }, (s) => {
    const level = s.range("level", { min: 0, max: 1, initial: 0 });
    const box = s.rect("box", {
      size: [40, 40],
      offset: keyframes(
        level,
        [0, [100, 100], easing.step],
        [0.37, [500, 100], easing.step],
        [0.38, [100, 100]],
        [1, [100, 100]],
      ),
      fill: "#f00",
    });
    return { level, box };
  });
  const cRange = check("range cut on stage", onStage(sRange.refs.box));
  const rRange = oracleCheck(sRange, cRange);
  expect(rRange.status).toBe("fail");
  expect(at(sRange, rRange.violation!).holds(cRange.holds)).toBe(false);

  const sLoop = scene({ size: [400, 200], duration: 2 }, (s) => {
    const lp = s.loop("lp", { period: 1 });
    const box = s.rect("box", {
      size: [40, 40],
      offset: keyframes(
        lp,
        [0, [100, 100]],
        [0.5, [200, 100]],
        [1, [500, 100]],
      ),
      fill: "#f00",
    });
    return { lp, box };
  });
  const cLoop = check("loop on stage", onStage(sLoop.refs.box));
  const rLoop = oracleCheck(sLoop, cLoop);
  expect(rLoop.status).toBe("fail");
  expect(at(sLoop, rLoop.violation!).holds(cLoop.holds)).toBe(false);

  const sOver = scene({ size: [400, 200], duration: 1 }, (s) => ({
    box: s.rect("box", {
      size: [40, 40],
      offset: keyframes(
        time,
        [0, [50, 100], cubic(0.5, -2, 0.5, 3)],
        [1, [350, 100]],
      ),
      fill: "#f00",
    }),
  }));
  const cOver = check("overshoot on stage", onStage(sOver.refs.box));
  const rOver = oracleCheck(sOver, cOver);
  expect(rOver.status).toBe("fail");
  expect(at(sOver, rOver.violation!).holds(cOver.holds)).toBe(false);
});

test("oracle passes valid overshoot scenes deterministically even when prover returns unknown", () => {
  const safeSpring = scene({ size: [400, 200], duration: 2 }, (s) => {
    const side = s.choice("side", ["left", "right"]);
    const pill = s.rect("pill", {
      size: [60, 40],
      offset: side.match({
        left: keyframes(time, [0, [170, 100], easing.back], [0.4, [190, 100]]),
        right: keyframes(time, [0, [230, 100], easing.back], [0.4, [210, 100]]),
      }),
      fill: "#4338ca",
    });
    return { side, pill };
  });
  const chk = check("pill stays on stage", onStage(safeSpring.refs.pill));
  const first = oracleCheck(safeSpring, chk);
  const second = oracleCheck(safeSpring, chk);
  expect(first.status).toBe("pass");
  expect(first.checkedTraces).toBeGreaterThan(50);
  expect(first).toEqual(second);
});
