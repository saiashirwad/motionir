import { expect, test } from "bun:test";
import { cubic, easing, keyframes, scene, time } from "motionir";
import { apart, clock, fits, is, onStage, says, shown } from "motionir/expr";
import { check } from "motionir/prove";
import { at } from "motionir/query";
import {
  bugLocaleOverflow,
  bugLocaleOverflowChecks,
} from "../../examples/bug-locale-overflow.ts";
import {
  bugThemeFade,
  bugThemeFadeChecks,
} from "../../examples/bug-theme-fade.ts";
import {
  bugToastOverlap,
  bugToastOverlapChecks,
} from "../../examples/bug-toast-overlap.ts";
import { oracleCheck, oracleChecks } from "./oracle.ts";

test("oracle catches every bug in examples/bug-locale-overflow.ts and passes clean checks", () => {
  const results = oracleChecks(bugLocaleOverflow, bugLocaleOverflowChecks);
  expect(results.length).toBe(bugLocaleOverflowChecks.length);
  for (let i = 0; i < bugLocaleOverflowChecks.length; i++) {
    const chk = bugLocaleOverflowChecks[i]!;
    const res = results[i]!;
    const isBug = chk.label.startsWith("BUG:");
    if (isBug) {
      expect(res.status).toBe("fail");
      expect(res.violation).toBeDefined();
      expect(at(bugLocaleOverflow, res.violation!).holds(chk.holds)).toBe(
        false,
      );
    } else {
      expect(res.status).toBe("pass");
      expect(res.violation).toBeUndefined();
    }
  }
});

test("oracle catches every bug in examples/bug-theme-fade.ts and passes clean checks", () => {
  const results = oracleChecks(bugThemeFade, bugThemeFadeChecks);
  expect(results.length).toBe(bugThemeFadeChecks.length);
  for (let i = 0; i < bugThemeFadeChecks.length; i++) {
    const chk = bugThemeFadeChecks[i]!;
    const res = results[i]!;
    const isBug = chk.label.startsWith("BUG:");
    if (isBug) {
      expect(res.status).toBe("fail");
      expect(res.violation).toBeDefined();
      expect(at(bugThemeFade, res.violation!).holds(chk.holds)).toBe(false);
    } else {
      expect(res.status).toBe("pass");
      expect(res.violation).toBeUndefined();
    }
  }
});

test("oracle catches every bug in examples/bug-toast-overlap.ts and passes clean checks", () => {
  const results = oracleChecks(bugToastOverlap, bugToastOverlapChecks);
  expect(results.length).toBe(bugToastOverlapChecks.length);
  for (let i = 0; i < bugToastOverlapChecks.length; i++) {
    const chk = bugToastOverlapChecks[i]!;
    const res = results[i]!;
    const isBug = chk.label.startsWith("BUG:");
    if (isBug) {
      expect(res.status).toBe("fail");
      expect(res.violation).toBeDefined();
      expect(at(bugToastOverlap, res.violation!).holds(chk.holds)).toBe(false);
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

test("oracle catches C2 discrete origin-at-event-instant reproductions from review", () => {
  const s1 = scene({ size: [400, 200], duration: 2 }, (s) => {
    const mode = s.choice("mode", ["a", "b"], { transition: 0.5 });
    const box = s.rect("box", {
      size: [60, 40],
      offset: [200, 100],
      fill: "#111",
    });
    const label = s.text("label", {
      content: mode.match({ a: "A-very-long-label-overflow", b: "B" }),
      offset: [200, 100],
      fontSize: 16,
      fill: "#fff",
    });
    return { mode, box, label };
  });
  const c2a = check(
    "fits when b",
    is(s1.refs.mode, "b").implies(fits(s1.refs.label, s1.refs.box)),
  );
  const c2b = check(
    "says B when b",
    is(s1.refs.mode, "b").implies(says(s1.refs.label, "B")),
  );
  const [r2a, r2b] = oracleChecks(s1, [c2a, c2b]);
  expect(r2a!.status).toBe("fail");
  expect(at(s1, r2a!.violation!).holds(c2a.holds)).toBe(false);
  expect(r2b!.status).toBe("fail");
  expect(at(s1, r2b!.violation!).holds(c2b.holds)).toBe(false);

  const s2 = scene({ size: [400, 200], duration: 2 }, (s) => {
    const mode = s.choice("mode", ["a", "b"], {
      transition: 0.5,
      ease: cubic(0.2, 0.8, 0.2, 1),
    });
    const boxA = s.rect("boxA", {
      size: [40, 40],
      offset: [500, 100],
      visible: mode.is("a"),
      fill: "#f00",
    });
    return { mode, boxA };
  });
  const c2c = check(
    "hidden when b",
    is(s2.refs.mode, "b").implies(shown(s2.refs.boxA).not()),
  );
  const r2c = oracleCheck(s2, c2c);
  expect(r2c.status).toBe("fail");
  expect(at(s2, r2c.violation!).holds(c2c.holds)).toBe(false);

  const s3 = scene({ size: [400, 200], duration: 2 }, (s) => {
    const mode = s.choice("mode", ["a", "b"], { transition: 0.3 });
    const panelA = s.rect("panelA", {
      size: [100, 50],
      offset: [200, 100],
      visible: mode.is("a"),
      fill: "#333",
    });
    const trig = s.since("trig", mode, {
      edge: "enter",
      value: "b",
      duration: 0.5,
    });
    const badge = s.rect("badge", {
      size: [40, 40],
      offset: [200, 100],
      visible: trig.active,
      fill: "#f00",
    });
    return { mode, trig, panelA, badge };
  });
  const c2d = check(
    "panelA and badge apart",
    apart(s3.refs.panelA, s3.refs.badge),
  );
  const r2d = oracleCheck(s3, c2d);
  expect(r2d.status).toBe("fail");
  expect(at(s3, r2d.violation!).holds(c2d.holds)).toBe(false);
});

test("oracle catches C3 step-choice + since, M2 opacity slack, endpoint transition, loop, and overshoot reproductions", () => {
  const sC3 = scene({ size: [400, 200], duration: 2 }, (s) => {
    const mode = s.choice("mode", ["a", "b"], {
      initial: "a",
      transition: 0.5,
      ease: easing.step,
    });
    const trig = s.since("trig", mode, {
      edge: "enter",
      value: "b",
      duration: 2.0,
    });
    const box1 = s.rect("box1", {
      size: [40, 40],
      offset: mode.match({ a: [100, 100], b: [200, 100] }),
      fill: "#f00",
    });
    const box2 = s.rect("box2", {
      size: [40, 40],
      offset: keyframes(
        trig,
        [0, [300, 100], easing.step],
        [1, [200, 100], easing.step],
        [2, [300, 100]],
      ),
      fill: "#0f0",
    });
    return { mode, trig, box1, box2 };
  });
  const c3a = check("apart", apart(sC3.refs.box1, sC3.refs.box2));
  const r3a = oracleCheck(sC3, c3a);
  expect(r3a.status).toBe("fail");
  expect(at(sC3, r3a.violation!).holds(c3a.holds)).toBe(false);

  const sC3b = scene({ size: [400, 200], duration: 2 }, (s) => {
    const mode = s.choice("mode", ["a", "b"], {
      initial: "a",
      transition: 0.5,
      ease: easing.step,
    });
    const trig = s.since("trig", mode, {
      edge: "enter",
      value: "b",
      duration: 2.0,
    });
    const box = s.rect("box", {
      size: [40, 40],
      offset: mode.match({ a: [100, 100], b: [500, 100] }),
      fill: "#f00",
    });
    return { mode, trig, box };
  });
  const c3b = check(
    "while trig < 1.5, box on stage",
    is(sC3b.refs.mode, "b")
      .and(clock(sC3b.refs.trig).lt(1.5))
      .implies(onStage(sC3b.refs.box)),
  );
  const r3b = oracleCheck(sC3b, c3b);
  expect(r3b.status).toBe("fail");
  expect(at(sC3b, r3b.violation!).holds(c3b.holds)).toBe(false);

  const sC3c = scene({ size: [400, 200], duration: 2 }, (s) => {
    const mode = s.choice("mode", ["a", "b"], {
      transition: 0.5,
      ease: easing.step,
    });
    const trig = s.since("trig", mode, {
      edge: "enter",
      value: "b",
      duration: 2.0,
    });
    const label = s.text("label", {
      content: mode.match({ a: "OK", b: "THIS TEXT IS WAY TOO LONG" }),
      offset: [200, 100],
      fontSize: 16,
      fill: "#fff",
    });
    const box = s.rect("box", {
      size: [60, 40],
      offset: [200, 100],
      fill: "#111",
    });
    return { mode, trig, label, box };
  });
  const c3c = check(
    "fits while trig <= 0.5",
    clock(sC3c.refs.trig).le(0.5).implies(fits(sC3c.refs.label, sC3c.refs.box)),
  );
  const r3c = oracleCheck(sC3c, c3c);
  expect(r3c.status).toBe("fail");
  expect(at(sC3c, r3c.violation!).holds(c3c.holds)).toBe(false);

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
    const mode = s.choice("mode", ["a", "b"], { transition: 0.5 });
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
    const side = s.choice("side", ["left", "right"], {
      transition: 0.4,
      ease: easing.back,
    });
    const pill = s.rect("pill", {
      size: [60, 40],
      offset: side.match({ left: [170, 100], right: [230, 100] }),
      fill: "#4338ca",
    });
    return { side, pill };
  });
  const chk = check("pill stays on stage", onStage(safeSpring.refs.pill));
  const first = oracleCheck(safeSpring, chk);
  const second = oracleCheck(safeSpring, chk);
  expect(first.status).toBe("pass");
  expect(first.checkedTraces).toBeGreaterThan(500);
  expect(first).toEqual(second);
});
