import {
  easing,
  keyframes,
  linear,
  path,
  scene,
  type Binding,
  type ColorInput,
  type Scope,
} from "motionir";
import {
  apart,
  fits,
  inside,
  legible,
  onStage,
  readableSize,
  speedLimit,
  within,
} from "motionir/expr";
import { inter, notoSansJP } from "motionir/fonts";
import { check } from "motionir/check";

type Locale = "en" | "ja";

const ink = { dark: "#f8fafc", light: "#0f172a" } as const;
const cardFill = { dark: "#1e293b", light: "#ffffff" } as const;
const border = { dark: "#334155", light: "#cbd5e1" } as const;
const accent = { dark: "#38bdf8", light: "#0284c7" } as const;

export const architecture = scene(
  { size: [720, 400], duration: 5, fonts: [...inter, ...notoSansJP] },
  (s) => {
    const theme = s.choice("theme", ["dark", "light"]);
    const locale = s.choice("locale", ["en", "ja"]);
    const scale = s.range("scale", { min: 0.9, max: 1.1, initial: 1 });

    const intro = s.span("intro", { start: 0, duration: 0.6 });
    const reveal = s.stagger("reveal", {
      count: 3,
      after: intro,
      duration: 0.5,
      step: 0.25,
    });
    const pulse = s.loop("pulse", { period: 2 });

    const themed = (colors: {
      readonly dark: ColorInput;
      readonly light: ColorInput;
    }): Binding<ColorInput> => theme.match(colors);

    const backdrop = s.rect("backdrop", {
      size: [720, 400],
      offset: [360, 200],
      fill: theme.match({
        dark: linear(
          [0, 0],
          [1, 1],
          [
            [0, "#0f172a"],
            [1, "#1e293b"],
          ],
        ),
        light: linear(
          [0, 0],
          [1, 1],
          [
            [0, "#f1f5f9"],
            [1, "#e2e8f0"],
          ],
        ),
      }),
    });

    const title = s.text("title", {
      content: locale.match({ en: "Architecture Flow", ja: "システム構成図" }),
      offset: [360, 54],
      fontSize: 22,
      weight: 700,
      fill: themed({ dark: "#7dd3fc", light: "#075985" }),
      visible: intro.started,
    });

    const makeService = (
      id: string,
      x: number,
      strings: Readonly<Record<Locale, string>>,
      opacity?: Binding<number>,
    ) =>
      s.group(
        id,
        {
          offset: keyframes(intro, [0, [x, 196], easing.out], [0.6, [x, 180]]),
          scale: keyframes(scale, [0.9, [0.9, 0.9]], [1.1, [1.1, 1.1]]),
          ...(opacity === undefined ? {} : { opacity }),
        },
        (g: Scope) => {
          const box = g.rect("box", {
            size: [144, 68],
            radius: 14,
            fill: themed(cardFill),
            stroke: { width: 1.5, color: themed(border) },
          });
          const label = g.text("label", {
            content: locale.match(strings),
            fontSize: 15,
            weight: 600,
            fill: themed(ink),
          });
          return { box, label };
        },
      );

    const ingress = makeService(
      "ingress",
      140,
      { en: "Ingress", ja: "入力" },
      keyframes(intro, [0, 0.2], [0.6, 1]),
    );
    const compute = makeService("compute", 360, { en: "Compute", ja: "演算" });
    const store = makeService("store", 580, { en: "Store", ja: "保存" });

    s.path("linkIngress", {
      segments: path()
        .move([212, 180])
        .cubic([240, 146], [260, 146], [288, 180]),
      stroke: { width: 2, color: themed(border) },
      visible: reveal[1]!.started,
    });

    s.path("linkCompute", {
      segments: path()
        .move([432, 180])
        .cubic([460, 214], [480, 214], [508, 180]),
      stroke: { width: 2, color: themed(border) },
      visible: reveal[2]!.started,
    });

    const stream = s.group(
      "stream",
      { offset: [360, 304], clip: { size: [480, 44], radius: 22 } },
      (g) => {
        const track = g.rect("track", {
          size: [480, 44],
          radius: 22,
          fill: themed(cardFill),
          stroke: { width: 1.5, color: themed(border) },
        });
        const packet = g.ellipse("packet", {
          size: [20, 20],
          offset: keyframes(
            pulse,
            [0, [-200, 0]],
            [1, [200, 0]],
            [2, [-200, 0]],
          ),
          fill: themed(accent),
        });
        return { track, packet };
      },
    );

    return {
      theme,
      locale,
      scale,
      backdrop,
      title,
      ingress,
      compute,
      store,
      stream,
    };
  },
  (refs) => [
    check(
      "Diagram title is legible",
      legible({ layers: [refs.title], background: refs.backdrop }),
    ),
    check(
      "Service labels fit inside their boxes",
      fits(refs.ingress.label, refs.ingress.box)
        .and(fits(refs.compute.label, refs.compute.box))
        .and(fits(refs.store.label, refs.store.box)),
    ),
    check(
      "Packet stays inside the stream track",
      inside(refs.stream.packet, refs.stream.track),
    ),
    check(
      "Title, nodes, and stream never collide",
      apart(refs.title, refs.ingress, refs.compute, refs.store, refs.stream),
    ),
    check(
      "All diagram groups stay on stage",
      onStage(refs.title)
        .and(onStage(refs.ingress))
        .and(onStage(refs.compute))
        .and(onStage(refs.store))
        .and(onStage(refs.stream)),
    ),
    check("All text is at least 12px", readableSize()),
    check(
      "Packet motion stays calm and bounded",
      speedLimit(refs.stream.packet, { max: 2000 }).and(
        within(refs.stream.packet, "offset", [
          [-210, -12],
          [210, 12],
        ]),
      ),
    ),
  ],
);
