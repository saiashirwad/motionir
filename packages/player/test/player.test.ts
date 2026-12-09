import { describe, expect, test } from "bun:test";
import { decodeSerializedScene, TraceSchema } from "@motionir/effect/schema";
import {
  createTransport,
  fontFileName,
  fontSpecsOf,
  settleEnd,
  step,
  timeOf,
  traceOf,
  wrapLoop,
  type SerializedScene,
} from "@motionir/player";
import { serializeScene } from "@motionir/player/serialize";
import { Effect, Schema } from "effect";
import { keyframes, scene } from "motionir";
import { inter, notoSansJP } from "motionir/fonts";
import { bugLocaleOverflow } from "../../../examples/bug-locale-overflow.ts";
import { lamp } from "../../../examples/lamp.ts";
import { submitButton } from "../../../examples/submit-button.ts";
import {
  chrome,
  comparePlayer,
  evalPlayer,
} from "../../../test/support/chrome.ts";

const fontFileUrl = (_family: string, _weight: number, file: string) =>
  import.meta.resolve(`motionir/fonts/${file}`);

const sampleScene = scene(
  { size: [240, 120], duration: 2, fonts: [...inter, ...notoSansJP] },
  (s) => {
    const mode = s.choice("mode", ["idle", "active"], { transition: 0.4 });
    const level = s.range("level", { min: 0, max: 100, initial: 20 });
    const pop = s.since("pop", mode, {
      edge: "enter",
      value: "active",
      duration: 0.6,
    });
    s.rect("pulse", {
      size: [20, 20],
      offset: [20, 20],
      opacity: keyframes(pop, [0, 0.2], [0.4, 0.4], [0.6, 1]),
      fill: "#22c55e",
    });
    s.rect("box", {
      size: [80, 40],
      offset: mode.match({ idle: [80, 60], active: [160, 60] }),
      fill: "#2563eb",
    });
    s.text("label", {
      content: mode.match({ idle: "Hello", active: "設定" }),
      offset: [120, 60],
      fontSize: 16,
      weight: 600,
      fill: "#ffffff",
    });
    return { mode, level, pop };
  },
);

describe("shared transport semantics", () => {
  test("stamps choices and ranges identically while playing vs paused", () => {
    let state = createTransport(10, {
      playing: true,
      params: { mode: "idle" },
    });
    expect(traceOf(state, 10.5)).toEqual({
      time: 0.5,
      params: { mode: "idle" },
      events: [],
    });

    state = step(
      state,
      { kind: "choose", param: "mode", value: "active", transition: 0.4 },
      10.5,
    );
    expect(state.events).toEqual([
      { kind: "choose", at: 0.5, param: "mode", value: "active" },
    ]);

    state = step(state, { kind: "set", param: "level", value: 75 }, 11.0);
    expect(state.events).toEqual([
      { kind: "choose", at: 0.5, param: "mode", value: "active" },
      { kind: "set", at: 1.0, param: "level", value: 75 },
    ]);

    state = step(state, { kind: "scrub", time: 0.75 }, 12.0);
    expect(state.playing).toBe(false);
    expect(timeOf(state, 99)).toBe(0.75);

    state = step(
      state,
      { kind: "choose", param: "mode", value: "idle", transition: 0.5 },
      13.0,
    );
    expect(state.params).toEqual({ mode: "idle" });
    expect(state.events).toEqual([]);

    state = step(state, { kind: "restart", params: { mode: "idle" } }, 15.0);
    expect(state).toEqual({
      playing: true,
      at: 0,
      since: 15,
      params: { mode: "idle" },
      events: [],
    });
  });

  test("settleEnd and wrapLoop wait for in-flight transitions and fold settled params", () => {
    const ir = sampleScene.ir;
    const base = createTransport(0, { playing: true });
    const chosen = step(
      base,
      { kind: "choose", param: "mode", value: "active", transition: 0.4 },
      1.8,
    );
    expect(settleEnd(ir, chosen.events)).toBeCloseTo(2.4, 6);

    const midTrigger = wrapLoop(chosen, ir, 2.1);
    expect(midTrigger).toBe(chosen);

    const wrapped = wrapLoop(chosen, ir, 2.5);
    expect(wrapped.playing).toBe(true);
    expect(wrapped.at).toBeCloseTo(0.5, 6);
    expect(wrapped.since).toBe(2.5);
    expect(wrapped.params).toEqual({ mode: "active" });
    expect(wrapped.events).toEqual([]);
  });
});

describe("serialization, font catalog, and Effect schema decoding", () => {
  test("serializeScene extracts the exact bundled faces via facesOf and round-trips through JSON + decodeSerializedScene", async () => {
    const serialized = serializeScene(sampleScene, { fontUrl: fontFileUrl });
    expect(serialized.fonts?.map((f) => [f.family, f.weight])).toEqual([
      ["Inter", 600],
      ["Noto Sans JP", 700],
    ]);
    expect(fontFileName("Noto Sans JP", 700)).toBe("NotoSansJP-700.ttf");
    expect(fontSpecsOf(sampleScene.ir)).toEqual([
      { family: "Inter", weight: 600 },
      { family: "Noto Sans JP", weight: 700 },
    ]);

    const json = JSON.parse(JSON.stringify(serialized)) as unknown;
    const decoded: SerializedScene = await Effect.runPromise(
      decodeSerializedScene(json),
    );
    expect(decoded.ir.size).toEqual([240, 120]);
    expect(decoded.fonts?.length).toBe(2);

    const invalid = await Effect.runPromiseExit(
      decodeSerializedScene({ ir: { bad: true } }),
    );
    expect(invalid._tag).toBe("Failure");
  });
});

describe("Chrome-backed player pixel fidelity", () => {
  test.skipIf(chrome === undefined)(
    "createPlayer validates initial params, set() inputs, and seek() in the browser",
    async () => {
      const serialized = serializeScene(sampleScene, { fontUrl: fontFileUrl });
      const Result = Schema.Struct({
        errors: Schema.Array(Schema.String),
        trace: TraceSchema,
      });
      const result = await evalPlayer(
        Result,
        `
        const canvas = document.getElementById("player");
        const scene = ${JSON.stringify(serialized)};
        const errors = [];
        const capture = (fn) => {
          try {
            fn();
            errors.push("no-error");
          } catch (error) {
            errors.push(error instanceof Error ? error.message : String(error));
          }
        };
        capture(() =>
          window.__createPlayer(canvas, scene, {
            autoplay: false,
            params: { mode: "bogus" },
          }),
        );
        let clock = 0;
        const player = window.__createPlayer(canvas, scene, {
          autoplay: false,
          now: () => clock,
        });
        await player.ready;
        capture(() => player.set("nope", "x"));
        capture(() => player.set("toString", 1));
        capture(() => player.set("mode", "bogus"));
        capture(() => player.set("level", 150));
        capture(() => player.seek(-1));
        player.play();
        clock = 0.5;
        player.set("mode", "active");
        clock = 0.7;
        player.set("level", 80);
        const trace = player.trace;
        player.destroy();
        return { errors, trace };
        `,
      );
      expect(result.errors[0]).toContain("mode");
      expect(result.errors[1]).toContain('unknown param "nope"');
      expect(result.errors[2]).toContain('unknown param "toString"');
      expect(result.errors[3]).toContain('param "mode"');
      expect(result.errors[4]).toContain('param "level"');
      expect(result.errors[5]).toContain("seek");
      expect(result.trace).toEqual({
        time: 0.7,
        params: {},
        events: [
          { kind: "choose", at: 0.5, param: "mode", value: "active" },
          { kind: "set", at: 0.7, param: "level", value: 80 },
        ],
      });
    },
  );
  test.skipIf(chrome === undefined)(
    "submitButton matches core canvas render pixel-for-pixel after interactive set() and since trigger",
    async () => {
      const serialized = serializeScene(submitButton, { fontUrl: fontFileUrl });
      const result = await comparePlayer({
        scene: serialized,
        autoplay: true,
        steps: [
          { op: "advance", seconds: 0.8 },
          { op: "set", param: "action", value: "send" },
          { op: "advance", seconds: 0.12 },
          { op: "set", param: "state", value: "error" },
          { op: "set", param: "roundness", value: 10 },
          { op: "advance", seconds: 0.16 },
          { op: "pause" },
        ],
      });
      expect(result.mae).toBe(0);
      expect(result.max).toBe(0);
      expect(result.diffFraction).toBe(0);
      expect(result.trace.events.length).toBe(3);
    },
  );

  test.skipIf(chrome === undefined)(
    "lamp matches core canvas render after interrupted choice toggle and range updates",
    async () => {
      const serialized = serializeScene(lamp, { fontUrl: fontFileUrl });
      const result = await comparePlayer({
        scene: serialized,
        autoplay: true,
        steps: [
          { op: "advance", seconds: 0.5 },
          { op: "set", param: "brightness", value: 25 },
          { op: "set", param: "power", value: "off" },
          { op: "advance", seconds: 0.15 },
          { op: "set", param: "power", value: "on" },
          { op: "advance", seconds: 0.1 },
          { op: "pause" },
        ],
      });
      expect(result.mae).toBe(0);
      expect(result.max).toBe(0);
      expect(result.diffFraction).toBe(0);
    },
  );

  test.skipIf(chrome === undefined)(
    "Japanese scene loads bundled Noto Sans JP before first draw and matches at devicePixelRatio=2",
    async () => {
      const serialized = serializeScene(bugLocaleOverflow, {
        fontUrl: fontFileUrl,
      });
      const result = await comparePlayer({
        scene: serialized,
        autoplay: false,
        params: { locale: "ja", billing: "yearly", discount: 100 },
        dpr: 2,
        steps: [
          { op: "seek", time: 1.0 },
          { op: "set", param: "layout", value: "compact" },
        ],
      });
      expect(result.canvasWidth).toBe(bugLocaleOverflow.ir.size[0] * 2);
      expect(result.canvasHeight).toBe(bugLocaleOverflow.ir.size[1] * 2);
      expect(result.mae).toBe(0);
      expect(result.max).toBe(0);
      expect(result.diffFraction).toBe(0);
    },
  );

  test.skipIf(chrome === undefined)(
    "loop: true wraps past duration preserving settled params and matches core canvas render",
    async () => {
      const serialized = serializeScene(submitButton, { fontUrl: fontFileUrl });
      const result = await comparePlayer({
        scene: serialized,
        autoplay: true,
        loop: true,
        steps: [
          { op: "advance", seconds: 0.5 },
          { op: "set", param: "state", value: "success" },
          { op: "advance", seconds: 4.1 },
          { op: "pause" },
        ],
      });
      expect(result.trace.time).toBeCloseTo(0.6, 5);
      expect(result.trace.params).toEqual({ state: "success" });
      expect(result.trace.events).toEqual([]);
      expect(result.mae).toBe(0);
      expect(result.max).toBe(0);
    },
  );

  test.skipIf(chrome === undefined)(
    "set() while paused at t=0 and mid-transition immediately renders the chosen state",
    async () => {
      const serialized = serializeScene(sampleScene, { fontUrl: fontFileUrl });
      const atZero = await comparePlayer({
        scene: serialized,
        autoplay: false,
        steps: [{ op: "set", param: "mode", value: "active" }],
      });
      expect(atZero.mae).toBe(0);
      expect(atZero.max).toBe(0);
      expect(atZero.trace.params).toEqual({ mode: "active" });

      const atEarly = await comparePlayer({
        scene: serialized,
        autoplay: false,
        steps: [
          { op: "seek", time: 0.15 },
          { op: "set", param: "mode", value: "active" },
        ],
      });
      expect(atEarly.mae).toBe(0);
      expect(atEarly.max).toBe(0);
      expect(atEarly.trace.params).toEqual({ mode: "active" });

      const atLate = await comparePlayer({
        scene: serialized,
        autoplay: false,
        steps: [
          { op: "seek", time: 1.0 },
          { op: "set", param: "mode", value: "active" },
        ],
      });
      expect(atLate.mae).toBe(0);
      expect(atLate.max).toBe(0);
      expect(atLate.trace.params).toEqual({ mode: "active" });
      expect(atLate.trace.events).toEqual([]);

      const PixelCheck = Schema.Struct({
        leftAlpha: Schema.Int,
        rightBlue: Schema.Int,
        pulseAlphaAtZero: Schema.Int,
        lateLeftAlpha: Schema.Int,
        lateRightBlue: Schema.Int,
        pulseAlphaAtLate: Schema.Int,
      });
      const pixels = await evalPlayer(
        PixelCheck,
        `
        const canvas = document.getElementById("player");
        const player = window.__createPlayer(canvas, ${JSON.stringify(serialized)}, {
          autoplay: false,
          now: () => 0,
        });
        await player.ready;
        player.set("mode", "active");
        const ctx = canvas.getContext("2d");
        const left = ctx.getImageData(80, 60, 1, 1).data;
        const right = ctx.getImageData(160, 60, 1, 1).data;
        const pulseZero = ctx.getImageData(20, 20, 1, 1).data;
        player.seek(1.0);
        player.set("mode", "idle");
        player.set("mode", "active");
        const lateLeft = ctx.getImageData(80, 60, 1, 1).data;
        const lateRight = ctx.getImageData(160, 60, 1, 1).data;
        const pulseLate = ctx.getImageData(20, 20, 1, 1).data;
        player.destroy();
        return {
          leftAlpha: left[3],
          rightBlue: right[2],
          pulseAlphaAtZero: pulseZero[3],
          lateLeftAlpha: lateLeft[3],
          lateRightBlue: lateRight[2],
          pulseAlphaAtLate: pulseLate[3],
        };
        `,
      );
      expect(pixels.leftAlpha).toBe(0);
      expect(pixels.rightBlue).toBeGreaterThan(200);
      expect(pixels.pulseAlphaAtZero).toBe(255);
      expect(pixels.lateLeftAlpha).toBe(0);
      expect(pixels.lateRightBlue).toBeGreaterThan(200);
      expect(pixels.pulseAlphaAtLate).toBe(255);
    },
  );

  test.skipIf(chrome === undefined)(
    "stops rAF when a non-looping animation ends, restarts on set/play, bounds event growth, and does not cache failed font loads",
    async () => {
      const serialized = serializeScene(sampleScene, { fontUrl: fontFileUrl });
      const Result = Schema.Struct({
        rafAfterEnd: Schema.Int,
        rafAfterSet: Schema.Int,
        rafAfterSetSettled: Schema.Int,
        rafAfterSeekPlay: Schema.Int,
        eventCount: Schema.Int,
        finalLevel: Schema.Number,
        firstFontFailed: Schema.Boolean,
        secondFontSucceeded: Schema.Boolean,
      });
      const result = await evalPlayer(
        Result,
        `
        const canvas = document.getElementById("player");
        const scene = ${JSON.stringify(serialized)};
        const origRaf = window.requestAnimationFrame;
        const origCaf = window.cancelAnimationFrame;
        let nextRafId = 1;
        let queued = new Map();
        window.requestAnimationFrame = (cb) => {
          const id = nextRafId++;
          queued.set(id, cb);
          return id;
        };
        window.cancelAnimationFrame = (id) => {
          queued.delete(id);
        };
        const flushFrame = () => {
          const entries = [...queued.entries()];
          queued.clear();
          for (const [, cb] of entries) cb(0);
        };
        try {
          let clock = 0;
          const player = window.__createPlayer(canvas, scene, {
            autoplay: true,
            loop: false,
            now: () => clock,
          });
          await player.ready;
          clock = 2.5;
          flushFrame();
          const rafAfterEnd = queued.size;

          clock = 3.0;
          player.set("mode", "active");
          const rafAfterSet = queued.size;

          clock = 4.0;
          flushFrame();
          const rafAfterSetSettled = queued.size;

          player.seek(0.5);
          player.play();
          const rafAfterSeekPlay = queued.size;

          for (let i = 0; i < 120; i++) {
            clock += 0.01;
            player.set("level", i % 101);
          }
          const trace = player.trace;
          const eventCount = trace.events.length;
          const finalLevel = Number(trace.events.at(-1)?.value ?? trace.params.level);
          player.destroy();

          const origLoad = FontFace.prototype.load;
          let attempts = 0;
          FontFace.prototype.load = function () {
            attempts++;
            if (attempts === 1) return Promise.reject(new Error("transient font error"));
            return origLoad.call(this);
          };
          let firstFontFailed = false;
          let secondFontSucceeded = false;
          const testFont = [{ family: "Inter", weight: 400, src: ${JSON.stringify(fontFileUrl("Inter", 400, "Inter-400.ttf"))} + "?retry-test=1" }];
          try {
            const p1 = window.__createPlayer(canvas, scene, { autoplay: false, fonts: testFont });
            try {
              await p1.ready;
            } catch {
              firstFontFailed = true;
            }
            p1.destroy();

            const p2 = window.__createPlayer(canvas, scene, { autoplay: false, fonts: testFont });
            await p2.ready;
            secondFontSucceeded = true;
            p2.destroy();
          } finally {
            FontFace.prototype.load = origLoad;
          }

          return {
            rafAfterEnd,
            rafAfterSet,
            rafAfterSetSettled,
            rafAfterSeekPlay,
            eventCount,
            finalLevel,
            firstFontFailed,
            secondFontSucceeded,
          };
        } finally {
          window.requestAnimationFrame = origRaf;
          window.cancelAnimationFrame = origCaf;
        }
        `,
      );
      expect(result.rafAfterEnd).toBe(0);
      expect(result.rafAfterSet).toBe(1);
      expect(result.rafAfterSetSettled).toBe(0);
      expect(result.rafAfterSeekPlay).toBe(1);
      expect(result.eventCount).toBeLessThanOrEqual(64);
      expect(result.finalLevel).toBe(18);
      expect(result.firstFontFailed).toBe(true);
      expect(result.secondFontSucceeded).toBe(true);
    },
  );
});
