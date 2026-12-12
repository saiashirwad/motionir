import { describe, expect, test } from "bun:test";
import {
  conic,
  easing,
  keyframes,
  linear,
  path,
  radial,
  scene,
  time,
} from "motionir";
import { at } from "motionir/query";
import { emit, supports, target } from "@motionir/svg";
import { architecture } from "../../../test/fixtures/architecture.ts";
import { protocol } from "../../../test/fixtures/protocol.ts";
import { telemetry } from "../../../test/fixtures/telemetry.ts";

interface XmlNode {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: ReadonlyArray<XmlNode>;
  readonly text: string;
}

function unescapeXml(s: string): string {
  return s
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function parseXml(xml: string): XmlNode {
  const stack: Array<{
    tag: string;
    attrs: Record<string, string>;
    children: XmlNode[];
    text: string;
  }> = [];
  let root: XmlNode | undefined;
  const token = /<(\/?)([A-Za-z0-9:_-]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (const match of xml.matchAll(token)) {
    const [, closing, tag, rawAttrs, selfClose, text] = match;
    if (text !== undefined) {
      const top = stack[stack.length - 1];
      if (top !== undefined) top.text += unescapeXml(text);
      continue;
    }
    if (closing === "/") {
      const finished = stack.pop()!;
      expect(finished.tag).toBe(tag!);
      const node: XmlNode = {
        tag: finished.tag,
        attrs: finished.attrs,
        children: finished.children,
        text: finished.text.trim(),
      };
      const parent = stack[stack.length - 1];
      if (parent !== undefined) parent.children.push(node);
      else root = node;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (rawAttrs ?? "").matchAll(/([A-Za-z0-9:_-]+)="([^"]*)"/g)) {
      attrs[a[1]!] = unescapeXml(a[2]!);
    }
    if (selfClose === "/") {
      const node: XmlNode = { tag: tag!, attrs, children: [], text: "" };
      const parent = stack[stack.length - 1];
      if (parent !== undefined) parent.children.push(node);
      else root = node;
    } else {
      stack.push({ tag: tag!, attrs, children: [], text: "" });
    }
  }
  expect(stack.length).toBe(0);
  expect(root).toBeDefined();
  return root!;
}

function findAll(node: XmlNode, predicate: (n: XmlNode) => boolean): XmlNode[] {
  const out: XmlNode[] = [];
  const visit = (n: XmlNode) => {
    if (predicate(n)) out.push(n);
    for (const c of n.children) visit(c);
  };
  visit(node);
  return out;
}

function cubicEase(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  p: number,
): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const bez = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (bez(x1, x2, mid) < p) lo = mid;
    else hi = mid;
  }
  return bez(y1, y2, (lo + hi) / 2);
}

function evalSmilNumber(anim: XmlNode, t: number): number {
  const dur = parseFloat(anim.attrs.dur ?? "0");
  const p = dur <= 0 ? 0 : Math.min(1, Math.max(0, t / dur));
  const times = (anim.attrs.keyTimes ?? "").split(";").map(Number);
  const values = (anim.attrs.values ?? "").split(";").map(Number);
  if (anim.attrs.calcMode === "discrete") {
    let idx = 0;
    for (let i = 0; i < times.length; i++) if (times[i]! <= p + 1e-9) idx = i;
    return values[idx]!;
  }
  const splines = (anim.attrs.keySplines ?? "")
    .split(";")
    .map((s) => s.trim().split(/\s+/).map(Number));
  expect(splines.length).toBe(values.length - 1);
  for (const sp of splines) {
    for (const c of sp) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
    }
  }
  for (let i = 0; i < times.length - 1; i++) {
    const t0 = times[i]!;
    const t1 = times[i + 1]!;
    if (t1 === t0) continue;
    const isLast =
      i === times.length - 2 || times.slice(i + 1).every((v) => v === t1);
    if (p >= t0 - 1e-12 && (p < t1 || (isLast && p <= t1 + 1e-12))) {
      const local = Math.min(1, Math.max(0, (p - t0) / (t1 - t0)));
      const [x1, y1, x2, y2] = splines[i]!;
      const u = cubicEase(x1!, y1!, x2!, y2!, local);
      return values[i]! + (values[i + 1]! - values[i]!) * u;
    }
  }
  return values[values.length - 1]!;
}

function evalSmilVec(anim: XmlNode, t: number): readonly [number, number] {
  const dur = parseFloat(anim.attrs.dur ?? "0");
  const p = dur <= 0 ? 0 : Math.min(1, Math.max(0, t / dur));
  const times = (anim.attrs.keyTimes ?? "").split(";").map(Number);
  const values = (anim.attrs.values ?? "")
    .split(";")
    .map((pair) => pair.trim().split(/\s+/).map(Number) as [number, number]);
  const splines = (anim.attrs.keySplines ?? "")
    .split(";")
    .map((s) => s.trim().split(/\s+/).map(Number));
  for (let i = 0; i < times.length - 1; i++) {
    const t0 = times[i]!;
    const t1 = times[i + 1]!;
    if (t1 === t0) continue;
    const isLast =
      i === times.length - 2 || times.slice(i + 1).every((v) => v === t1);
    if (p >= t0 - 1e-12 && (p < t1 || (isLast && p <= t1 + 1e-12))) {
      const local = Math.min(1, Math.max(0, (p - t0) / (t1 - t0)));
      const [x1, y1, x2, y2] = splines[i]!;
      const u = cubicEase(x1!, y1!, x2!, y2!, local);
      return [
        values[i]![0] + (values[i + 1]![0] - values[i]![0]) * u,
        values[i]![1] + (values[i + 1]![1] - values[i]![1]) * u,
      ];
    }
  }
  const last = values[values.length - 1]!;
  return [last[0], last[1]];
}

function evalSmilDiscrete(anim: XmlNode, t: number): string {
  const dur = parseFloat(anim.attrs.dur ?? "0");
  const p = dur <= 0 ? 0 : Math.min(1, Math.max(0, t / dur));
  const times = (anim.attrs.keyTimes ?? "").split(";").map(Number);
  const values = (anim.attrs.values ?? "").split(";");
  let idx = 0;
  for (let i = 0; i < times.length; i++) if (times[i]! <= p + 1e-9) idx = i;
  return values[idx]!;
}

describe("@motionir/svg", () => {
  test("target metadata exposes contract", () => {
    expect(target.name).toBe("svg");
    expect(supports["layer.rect"]).toBe("native");
    expect(supports["paint.conic"]).toBe("dropped");
    expect(supports["easing.overshoot"]).toBe("baked");
  });

  test("emits valid static SVG with rect, ellipse, curved path, clip, gradients, and text", () => {
    const s = scene({ size: [320, 200] }, (b) => {
      b.group(
        "window",
        { offset: [160, 100], clip: { size: [200, 120], radius: 12 } },
        (g) => {
          g.rect("bg", {
            size: [200, 120],
            radius: 12,
            fill: linear(
              [0, 0],
              [1, 1],
              [
                [0, "#1e1b4b"],
                [1, "#312e81"],
              ],
            ),
          });
          g.ellipse("orb", {
            size: [40, 40],
            offset: [-50, 0],
            fill: radial([0.5, 0.5], 0.5, [
              [0, "#ffffff"],
              [1, "#38bdf8"],
            ]),
            stroke: { color: "#0ea5e9", width: 2 },
          });
          g.path("arc", {
            segments: path().arc([0, 0], 18, -90, 90),
            offset: [50, 0],
            stroke: { color: "#f8fafc", width: 2 },
          });
          g.text("label", {
            content: "A & B < C",
            fontSize: 16,
            weight: 600,
            fill: "#ffffff",
          });
        },
      );
    });

    const { output, report } = emit(s, { title: "Demo Card" });
    expect(report.ok).toBe(true);
    expect(report.counts.dropped).toBe(0);
    expect(report.counts.approximated).toBe(0);

    const xml = parseXml(output);
    expect(xml.tag).toBe("svg");
    expect(xml.attrs.viewBox).toBe("0 0 320 200");
    expect(findAll(xml, (n) => n.tag === "title")[0]?.text).toBe("Demo Card");
    expect(findAll(xml, (n) => n.tag === "clipPath").length).toBe(1);
    expect(findAll(xml, (n) => n.tag === "linearGradient").length).toBe(1);
    expect(findAll(xml, (n) => n.tag === "radialGradient").length).toBe(1);
    const arcNode = findAll(
      xml,
      (n) => n.attrs["data-layer"] === "window/arc",
    )[0]!;
    expect(arcNode.attrs.d).toContain("C");
    expect(arcNode.attrs.fill).toBe("none");
    const textNode = findAll(
      xml,
      (n) => n.attrs["data-layer"] === "window/label",
    )[0]!;
    expect(textNode.text).toBe("A & B < C");
  });

  test("keeps matching position splines and splits linear motion at pivot keys", () => {
    const s = scene({ size: [280, 140], duration: 2 }, (b) => {
      b.rect("box", {
        size: [56, 30],
        rotate: 30,
        offset: keyframes(
          time,
          [0, [36, 50], easing.inOut],
          [1, [216, 85]],
          [2, [80, 50]],
        ),
        pivot: keyframes(
          time,
          [0, [-10, 6], easing.inOut],
          [1, [40, -12]],
          [1.5, [0, 20]],
          [2, [0, 0]],
        ),
      });
    });

    const { output, report } = emit(s, { fps: 4 });
    expect(report.counts.baked).toBe(0);
    const outer = findAll(
      parseXml(output),
      (n) => n.tag === "animateTransform" && n.attrs.type === "translate",
    )[0]!;
    expect(outer.attrs.keyTimes).toBe("0;0.5;0.75;1");
    for (const t of [0.125, 0.625, 1.125, 1.625]) {
      const [x, y] = evalSmilVec(outer, t);
      const frame = at(s, t);
      const [ox, oy] = frame.value("box", "offset");
      const [px, py] = frame.value("box", "pivot");
      expect(x).toBeCloseTo(ox + px, 3);
      expect(y).toBeCloseTo(oy + py, 3);
    }
  });

  test("bakes the position when pivot and offset easing differ", () => {
    const s = scene({ size: [280, 140], duration: 1 }, (b) => {
      b.rect("box", {
        size: [56, 30],
        offset: keyframes(time, [0, [36, 50], easing.in], [1, [216, 85]]),
        pivot: keyframes(time, [0, [-10, 6], easing.out], [1, [40, -12]]),
      });
    });
    const { report } = emit(s);
    expect(report.notes).toContainEqual(
      expect.objectContaining({
        feature: "blend",
        handling: "baked",
        property: "offset",
      }),
    );
  });

  test("bakes overshoot easing and matches at() across timestamps", () => {
    const s = scene({ size: [200, 200], duration: 1 }, (b) => {
      b.rect("box", {
        size: [40, 40],
        offset: [100, 100],
        scale: keyframes(time, [0, [0.5, 0.5], easing.back], [1, [1, 1]]),
      });
    });

    const { output, report } = emit(s, { fps: 60 });
    expect(report.ok).toBe(true);
    expect(
      report.notes.some(
        (n) => n.feature === "easing.overshoot" && n.handling === "baked",
      ),
    ).toBe(true);

    const xml = parseXml(output);
    const anim = findAll(
      xml,
      (n) => n.tag === "animateTransform" && n.attrs.type === "scale",
    )[0]!;
    for (const t of [0, 0.1, 0.25, 0.4, 0.6, 0.85, 1]) {
      const [sx, sy] = evalSmilVec(anim, t);
      const expected = at(s, t).value("box", "scale");
      expect(sx).toBeCloseTo(expected[0], 2);
      expect(sy).toBeCloseTo(expected[1], 2);
    }
  });

  test("reports dropped conic gradient", () => {
    const s = scene({ size: [200, 200] }, (b) => {
      b.rect("wheel", {
        size: [80, 80],
        offset: [60, 100],
        fill: conic([0.5, 0.5], 45, [
          [0, "#ef4444"],
          [1, "#3b82f6"],
        ]),
      });
    });

    const { report } = emit(s);
    expect(report.ok).toBe(false);
    expect(report.counts.approximated).toBe(0);
    expect(report.counts.dropped).toBe(1);
    expect(
      report.notes.some(
        (n) => n.feature === "paint.conic" && n.handling === "dropped",
      ),
    ).toBe(true);
  });

  test("lowers animated text content to discrete visibility-switched elements", () => {
    const s = scene({ size: [300, 80], duration: 3 }, (b) => {
      b.text("caption", {
        offset: [150, 40],
        fontSize: 16,
        fill: "#ffffff",
        content: keyframes(
          time,
          [0, "One", easing.step],
          [1, "Two", easing.step],
          [2, "Three"],
        ),
      });
    });

    const { output, report } = emit(s);
    expect(report.ok).toBe(true);
    expect(
      report.notes.some(
        (n) => n.feature === "text.animated" && n.handling === "baked",
      ),
    ).toBe(true);

    const xml = parseXml(output);
    const texts = findAll(xml, (n) => n.tag === "text");
    expect(texts.length).toBe(3);

    const activeAt = (t: number) =>
      texts
        .filter((node) => {
          const anim = node.children.find(
            (c) => c.tag === "animate" && c.attrs.attributeName === "display",
          );
          const display =
            anim === undefined ? node.attrs.display : evalSmilDiscrete(anim, t);
          return display !== "none";
        })
        .map((n) => n.text);

    expect(activeAt(0.2)).toEqual(["One"]);
    expect(activeAt(1.5)).toEqual(["Two"]);
    expect(activeAt(2.8)).toEqual(["Three"]);
  });

  test("compiles all three real demos and agrees with at() on animated properties", () => {
    const architectureRes = emit(architecture, {
      params: { locale: "ja", theme: "dark" },
    });
    expect(architectureRes.report.ok).toBe(true);
    const architectureXml = parseXml(architectureRes.output);
    const ingressNode = findAll(
      architectureXml,
      (n) => n.attrs["data-layer"] === "ingress",
    )[0]!;
    const ingressOffsetAnim = findAll(
      ingressNode,
      (n) => n.tag === "animateTransform" && n.attrs.type === "translate",
    )[0]!;
    const ingressOpacityAnim = ingressNode.children.find(
      (n) => n.tag === "animate" && n.attrs.attributeName === "opacity",
    )!;
    for (const t of [0, 0.1, 0.25, 0.5, 2.5, 5]) {
      const [ix, iy] = evalSmilVec(ingressOffsetAnim, t);
      const io = evalSmilNumber(ingressOpacityAnim, t);
      const frame = at(architecture, {
        time: t,
        params: { locale: "ja", theme: "dark" },
      });
      expect(ix).toBeCloseTo(frame.value("ingress", "offset")[0], 2);
      expect(iy).toBeCloseTo(frame.value("ingress", "offset")[1], 2);
      expect(io).toBeCloseTo(frame.value("ingress", "opacity"), 2);
    }

    const telemetryRes = emit(telemetry, {
      params: { view: "overview", theme: "light", threshold: 50 },
    });
    expect(telemetryRes.report.ok).toBe(true);
    const telemetryXml = parseXml(telemetryRes.output);
    const spinnerNode = findAll(
      telemetryXml,
      (n) => n.attrs["data-layer"] === "cluster/spinner",
    )[0]!;
    const spinAnim = findAll(
      spinnerNode,
      (n) => n.tag === "animateTransform" && n.attrs.type === "rotate",
    )[0]!;
    for (const t of [0, 0.25, 0.5, 0.9, 2.5, 5.5]) {
      const deg = evalSmilNumber(spinAnim, t);
      const expected = at(telemetry, {
        time: t,
        params: { view: "overview", theme: "light", threshold: 50 },
      }).value("cluster/spinner", "rotate");
      expect(deg).toBeCloseTo(expected, 1);
    }

    const protocolRes = emit(protocol, {
      params: { mode: "async", theme: "dark", zoom: 1.1 },
    });
    expect(protocolRes.report.ok).toBe(true);
    expect(protocolRes.report.counts.dropped).toBe(0);
    expect(
      protocolRes.report.notes.some(
        (n) => n.feature === "easing.overshoot" && n.layer === "badge",
      ),
    ).toBe(true);
    const protocolXml = parseXml(protocolRes.output);
    const barNode = findAll(
      protocolXml,
      (n) => n.attrs["data-layer"] === "lanes/bar",
    )[0]!;
    const barWAnim = barNode.children.find(
      (n) => n.tag === "animate" && n.attrs.attributeName === "width",
    )!;
    for (const t of [0, 0.5, 0.75, 1.0, 3.0, 6]) {
      const w = evalSmilNumber(barWAnim, t);
      const expected = at(protocol, {
        time: t,
        params: { mode: "async", theme: "dark", zoom: 1.1 },
      }).value("lanes/bar", "size")[0];
      expect(w).toBeCloseTo(expected, 1);
    }
  });

  test("handles multi-channel animated transforms, animated clip aperture, solid-to-linear fill, and compact mode", () => {
    const s = scene({ size: [240, 160], duration: 2 }, (b) => {
      b.group(
        "mask",
        {
          offset: [120, 80],
          clip: {
            size: keyframes(time, [0, [40, 40]], [2, [180, 120]]),
            radius: 8,
          },
        },
        (g) => {
          g.rect("card", {
            size: [160, 100],
            offset: keyframes(time, [0, [-30, 0]], [2, [30, 0]]),
            rotate: keyframes(time, [0, 0], [2, 90]),
            scale: keyframes(time, [0, [0.8, 0.8]], [2, [1.2, 1.2]]),
            fill: keyframes(
              time,
              [0, "#1d4ed8"],
              [
                2,
                linear(
                  [0, 0],
                  [1, 0],
                  [
                    [0, "#1d4ed8"],
                    [1, "#7c3aed"],
                  ],
                ),
              ],
            ),
          });
        },
      );
    });

    const { output, report } = emit(s, {
      pretty: false,
      repeatCount: "indefinite",
      idPrefix: "x",
    });
    expect(report.ok).toBe(true);
    expect(output.includes("\n")).toBe(false);
    expect(output).toContain('repeatCount="indefinite"');
    expect(output).toContain('id="x-clip-0"');
    expect(output).toContain('id="x-grad-1"');

    const xml = parseXml(output);
    const cardRoot = findAll(
      xml,
      (n) => n.attrs["data-layer"] === "mask/card",
    )[0]!;
    const transforms = findAll(cardRoot, (n) => n.tag === "animateTransform");
    expect(transforms.map((n) => n.attrs.type)).toEqual([
      "translate",
      "rotate",
      "scale",
    ]);

    const [tAnim, rAnim, sAnim] = transforms;
    for (const t of [0, 0.5, 1, 1.5, 2]) {
      const f = at(s, t);
      const [tx, ty] = evalSmilVec(tAnim!, t);
      const rot = evalSmilNumber(rAnim!, t);
      const [sx, sy] = evalSmilVec(sAnim!, t);
      expect(tx).toBeCloseTo(f.value("mask/card", "offset")[0], 2);
      expect(ty).toBeCloseTo(f.value("mask/card", "offset")[1], 2);
      expect(rot).toBeCloseTo(f.value("mask/card", "rotate"), 2);
      expect(sx).toBeCloseTo(f.value("mask/card", "scale")[0], 2);
      expect(sy).toBeCloseTo(f.value("mask/card", "scale")[1], 2);
    }

    const clipPath = findAll(xml, (n) => n.tag === "clipPath")[0]!;
    const clipRect = clipPath.children[0]!;
    const clipW = clipRect.children.find(
      (c) => c.attrs.attributeName === "width",
    )!;
    expect(evalSmilNumber(clipW, 1)).toBeCloseTo(110, 2);
  });
});

test("text sits on its baseline at its anchor, in the faces it was measured with", () => {
  const s = scene({ size: [200, 100] }, (g) => {
    g.text("total", { content: "12 €", weight: 600, anchor: "end" });
  });
  const src = "data:font/ttf;base64,AAEAAAA=";
  const xml = parseXml(
    emit(s, { fonts: [{ family: "Inter", weight: 600, src }] }).output,
  );
  const [text] = findAll(xml, (n) => n.attrs["data-layer"] === "total");
  expect(text!.attrs).toMatchObject({
    x: "0",
    y: "5.8203",
    "text-anchor": "end",
    "font-family": "Inter",
    "font-weight": "600",
    style:
      'font-kerning:none;font-variant-ligatures:none;font-feature-settings:"kern" 0,"liga" 0,"calt" 0;text-rendering:optimizeSpeed;white-space:pre',
  });
  expect(findAll(xml, (n) => n.tag === "style")[0]!.text).toBe(
    `@font-face{font-family:"Inter";font-weight:600;src:url("${src}")}`,
  );
});

test("pretty SVG never leaks whitespace inside animated text elements", () => {
  const s = scene({ size: [240, 100], duration: 1 }, (b) => {
    b.text("t", {
      content: keyframes(time, [0, "FIRST", easing.step], [0.5, "SECOND"]),
      offset: [120, 50],
      fontSize: 24,
      fill: "#ffffff",
    });
    b.text("fade", {
      content: "HELLO",
      offset: [120, 80],
      fontSize: 16,
      fill: "#ffffff",
      opacity: keyframes(time, [0, 0], [1, 1]),
    });
  });
  const { output } = emit(s, { pretty: true });
  const textMatches = [...output.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)];
  expect(textMatches.length).toBe(3);
  for (const match of textMatches) {
    const raw = match[1]!;
    expect(raw.includes("\n")).toBe(false);
    expect(raw.replace(/<animate\b[^>]*\/>/g, "")).toMatch(
      /^(FIRST|SECOND|HELLO)$/,
    );
  }
});

test("clamps pill rect radius to half the shorter side for static and animated sizes", () => {
  const s = scene({ size: [200, 120], duration: 1 }, (b) => {
    b.rect("staticPill", {
      size: [120, 40],
      radius: 100,
      offset: [100, 30],
      fill: "#22c55e",
    });
    b.rect("growingPill", {
      size: keyframes(time, [0, [120, 40]], [1, [120, 80]]),
      radius: 100,
      offset: [100, 80],
      fill: "#3b82f6",
    });
  });
  const { output } = emit(s);
  const xml = parseXml(output);
  const staticPill = findAll(
    xml,
    (n) => n.attrs["data-layer"] === "staticPill",
  )[0]!;
  expect(staticPill.attrs.rx).toBe("20");
  expect(staticPill.attrs.ry).toBe("20");

  const growingPill = findAll(
    xml,
    (n) => n.attrs["data-layer"] === "growingPill",
  )[0]!;
  expect(growingPill.attrs.rx).toBe("20");
  expect(growingPill.attrs.ry).toBe("20");
  const rxAnim = growingPill.children.find(
    (c) => c.tag === "animate" && c.attrs.attributeName === "rx",
  )!;
  expect(evalSmilNumber(rxAnim, 0)).toBeCloseTo(20, 2);
  expect(evalSmilNumber(rxAnim, 0.5)).toBeCloseTo(30, 2);
  expect(evalSmilNumber(rxAnim, 1)).toBeCloseTo(40, 2);
});

test("animates userSpaceOnUse radial gradient radius with animated rect size", () => {
  const s = scene({ size: [300, 120], duration: 1 }, (b) => {
    b.rect("r", {
      size: keyframes(time, [0, [100, 80]], [1, [280, 80]]),
      offset: [150, 60],
      fill: radial([0.5, 0.5], 0.5, [
        [0, "#ffffff"],
        [1, "#0000ff"],
      ]),
    });
  });
  const { output, report } = emit(s);
  expect(report.ok).toBe(true);
  expect(report.counts.approximated).toBe(0);
  const xml = parseXml(output);
  const grad = findAll(xml, (n) => n.tag === "radialGradient")[0]!;
  expect(grad.attrs.gradientUnits).toBe("userSpaceOnUse");
  const rAnim = grad.children.find(
    (c) => c.tag === "animate" && c.attrs.attributeName === "r",
  )!;
  expect(evalSmilNumber(rAnim, 0)).toBeCloseTo(50, 2);
  expect(evalSmilNumber(rAnim, 0.8)).toBeCloseTo(122, 1);
  expect(evalSmilNumber(rAnim, 1)).toBeCloseTo(140, 2);
});
