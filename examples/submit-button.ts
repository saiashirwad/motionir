import {
  cubic,
  easing,
  keyframes,
  linear,
  path,
  radial,
  scene,
  time,
} from "motionir";
import {
  apart,
  fits,
  height,
  inside,
  legible,
  onStage,
  readableSize,
  settled,
  width,
} from "motionir/expr";
import { check } from "motionir/prove";

const HEIGHT = 56;
const PILL = HEIGHT / 2;
const PADDING = 20;
const widths = {
  idle: 224,
  loading: HEIGHT,
  success: 148,
  error: 184,
} as const;
const accents = {
  pay: "#4338ca",
  subscribe: "#7e22ce",
  send: "#075985",
} as const;
const SUCCESS = "#15803d";
const ERROR = "#b91c1c";
const INK = "#ffffff";
const STROKE = 3.5;
const labelStyle = { fontSize: 17, weight: 600, fill: INK } as const;

const halo = (color: `#${string}`) =>
  radial([0.5, 0.5], 0.5, [
    [0, `${color}b3`],
    [1, `${color}00`],
  ]);

export const submitButton = scene({ size: [360, 220], duration: 4 }, (s) => {
  const state = s.choice("state", ["idle", "loading", "success", "error"], {
    transition: 0.45,
    ease: cubic(0.3, 0, 0.15, 1),
  });
  const action = s.choice("action", ["pay", "subscribe", "send"], {
    transition: 0.25,
  });
  const theme = s.choice("theme", ["dark", "light"]);
  const roundness = s.range("roundness", { min: 8, max: PILL, initial: 18 });
  const spin = s.loop("spin", { period: 0.9 });
  const sweep = s.loop("sweep", { period: 3 });
  const shake = s.since("shake", state, {
    edge: "enter",
    value: "error",
    duration: 0.4,
  });

  const corner = keyframes(roundness, [8, 8], [PILL, PILL]);
  const shape = {
    size: state.match({
      idle: [widths.idle, HEIGHT],
      loading: [widths.loading, HEIGHT],
      success: [widths.success, HEIGHT],
      error: [widths.error, HEIGHT],
    }),
    radius: state.match({
      idle: corner,
      loading: PILL,
      success: PILL,
      error: corner,
    }),
  };
  const accent = action.match(accents);

  const backdrop = s.rect("backdrop", {
    size: [360, 220],
    offset: [180, 110],
    fill: theme.match({ dark: "#0a0a0c", light: "#f4f5f7" }),
  });

  s.ellipse("glow", {
    offset: [180, 122],
    size: state.match({
      idle: [widths.idle + 40, widths.idle + 40],
      loading: [widths.loading + 40, widths.loading + 40],
      success: [widths.success + 40, widths.success + 40],
      error: [widths.error + 40, widths.error + 40],
    }),
    scale: state.match({ loading: [1, 0.8] }, { default: [1, 0.3] }),
    opacity: theme.match({ dark: 0.45, light: 0.3 }),
    fill: state.match({
      idle: action.match({
        pay: halo(accents.pay),
        subscribe: halo(accents.subscribe),
        send: halo(accents.send),
      }),
      loading: halo("#52525b"),
      success: halo(SUCCESS),
      error: halo(ERROR),
    }),
  });

  const shaker = s.group(
    "shaker",
    {
      offset: keyframes(
        shake,
        [0, [0, 0]],
        [0.08, [-8, 0]],
        [0.16, [7, 0]],
        [0.24, [-5, 0]],
        [0.32, [3, 0]],
        [0.4, [0, 0]],
      ),
    },
    (sh) => {
      const button = sh.clip(
        "button",
        {
          ...shape,
          offset: keyframes(
            time,
            [0, [180, 112], easing.back],
            [0.55, [180, 96]],
          ),
          opacity: keyframes(time, [0, 0], [0.25, 1]),
        },
        (g) => {
          const surface = g.rect("surface", { ...shape, fill: accent });

          const spinner = g.group(
            "spinner",
            {
              rotate: keyframes(spin, [0, 0], [0.9, 360]),
              opacity: state.match({ loading: 1 }, { default: 0 }),
            },
            (r) => {
              r.ellipse("rail", {
                size: [24, 24],
                stroke: { width: STROKE, color: "#ffffff40" },
              });
              r.path("arc", {
                segments: path().arc([0, 0], 12, -90, 20),
                stroke: { width: STROKE, color: INK },
              });
              r.ellipse("tail", {
                size: [STROKE, STROKE],
                offset: [0, -12],
                fill: INK,
              });
              r.ellipse("head", {
                size: [STROKE, STROKE],
                offset: [
                  12 * Math.cos(Math.PI / 9),
                  12 * Math.sin(Math.PI / 9),
                ],
                fill: INK,
              });
            },
          );

          const ready = g.group(
            "ready",
            { opacity: state.match({ idle: 1 }, { default: 0 }) },
            (f) => {
              const face = f.rect("face", { ...shape, fill: accent });
              f.rect("sheen", {
                size: [70, 120],
                rotate: 18,
                fill: linear(
                  [0, 0],
                  [1, 0],
                  [
                    [0, "#ffffff00"],
                    [0.5, "#ffffff33"],
                    [1, "#ffffff00"],
                  ],
                ),
                offset: keyframes(
                  sweep,
                  [0.6, [-160, 0], easing.inOut],
                  [1.5, [160, 0]],
                ),
              });
              const label = f.text("label", {
                ...labelStyle,
                content: action.match({
                  pay: "Pay $48.00",
                  subscribe: "Subscribe to annual team plan",
                  send: "Send invite",
                }),
              });
              return { face, label };
            },
          );

          const passed = g.group(
            "passed",
            { opacity: state.match({ success: 1 }, { default: 0 }) },
            (f) => {
              const face = f.rect("face", { ...shape, fill: SUCCESS });
              const tick = f.group("tick", { offset: [-30, 2] }, (t) => {
                t.group("short", { offset: [-7, 0], rotate: 45 }, (leg) => {
                  leg.rect("stroke", {
                    size: [9, STROKE],
                    radius: STROKE / 2,
                    offset: [4.5 - STROKE / 2, 0],
                    fill: INK,
                  });
                });
                t.group("long", { offset: [-2.3, 4.7], rotate: -50 }, (leg) => {
                  leg.rect("stroke", {
                    size: [16, STROKE],
                    radius: STROKE / 2,
                    offset: [8 - STROKE / 2, 0],
                    fill: INK,
                  });
                });
              });
              const label = f.text("label", {
                ...labelStyle,
                content: "Done",
                offset: [14, 0],
              });
              return { face, tick, label };
            },
          );

          const failed = g.group(
            "failed",
            { opacity: state.match({ error: 1 }, { default: 0 }) },
            (f) => {
              const face = f.rect("face", { ...shape, fill: ERROR });
              const cross = f.group(
                "cross",
                {
                  offset: [-50, 0],
                  rotate: keyframes(shake, [0, -45, easing.out], [0.3, 45]),
                },
                (c) => {
                  c.rect("down", {
                    size: [STROKE, 16],
                    radius: STROKE / 2,
                    fill: INK,
                  });
                  c.rect("across", {
                    size: [16, STROKE],
                    radius: STROKE / 2,
                    fill: INK,
                  });
                },
              );
              const label = f.text("label", {
                ...labelStyle,
                content: "Try again",
                offset: [12, 0],
              });
              return { face, cross, label };
            },
          );

          return { surface, spinner, ready, passed, failed };
        },
      );
      return { button };
    },
  );

  const caption = s.text("caption", {
    content: state.match({
      idle: action.match({
        pay: "Secure checkout · Visa ending 4242",
        subscribe: "$8 per month · cancel anytime",
        send: "3 teammates will get an email",
      }),
      loading: "Hang tight, this takes a second…",
      success: "All set. A receipt is on its way.",
      error: "Something went wrong. Nothing was charged.",
    }),
    offset: [180, 160],
    fontSize: 13,
    weight: 500,
    fill: theme.match({ dark: "#a1a1aa", light: "#52525b" }),
  });

  return {
    backdrop,
    button: shaker.button,
    caption,
    state,
    action,
    theme,
    roundness,
  };
});

const { backdrop, button, caption, state } = submitButton.refs;
const { ready, passed, failed } = button;

export const submitButtonChecks = [
  check("Button stays on stage in every state", onStage(button.surface)),
  check(
    "Button is never smaller than a 44px touch target",
    width(button.surface).ge(44).and(height(button.surface).ge(44)),
  ),
  check(
    "Action label is legible on every accent, even mid-crossfade",
    legible({ layers: [ready.label], background: ready.face }),
  ),
  check(
    "Done and Try again are legible on their status colours",
    legible({ layers: [passed.label], background: passed.face }).and(
      legible({ layers: [failed.label], background: failed.face }),
    ),
  ),
  check(
    "Every action and status label leaves padding once settled",
    settled(state).implies(
      fits(ready.label, ready.face, { padding: [PADDING, 0] })
        .and(fits(passed.label, passed.face, { padding: [PADDING, 0] }))
        .and(fits(failed.label, failed.face, { padding: [PADDING, 0] })),
    ),
  ),
  check(
    "Spinner fits inside the button in every state",
    inside(button.spinner, button.surface),
  ),
  check(
    "Caption is legible in both themes",
    legible({ layers: [caption], background: backdrop }),
  ),
  check("Caption never touches the button", apart(caption, button.surface)),
  check("Caption stays on stage for every message", onStage(caption)),
  check("Text is at least 12px", readableSize(), { severity: "warning" }),
];
