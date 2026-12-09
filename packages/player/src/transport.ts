import type { SceneIR, Trace } from "motionir";

export const own = <T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

export interface TransportState {
  readonly at: number;
  readonly since: number;
  readonly playing: boolean;
  readonly params: Readonly<Record<string, string | number>>;
}

export type TransportAction =
  | { readonly kind: "choose"; readonly param: string; readonly value: string }
  | { readonly kind: "set"; readonly param: string; readonly value: number }
  | { readonly kind: "pause" }
  | { readonly kind: "resume" }
  | { readonly kind: "scrub"; readonly time: number }
  | {
      readonly kind: "restart";
      readonly params?: Readonly<Record<string, string | number>>;
    }
  | { readonly kind: "replay"; readonly trace: Trace };

export const createTransport = (
  now: number,
  options: {
    readonly playing?: boolean;
    readonly params?: Readonly<Record<string, string | number>>;
  } = {},
): TransportState => ({
  playing: options.playing ?? true,
  at: 0,
  since: now,
  params: options.params ?? {},
});

export const timeOf = (state: TransportState, now: number): number =>
  state.playing ? state.at + (now - state.since) : state.at;

export const traceOf = (state: TransportState, now: number): Trace => ({
  time: timeOf(state, now),
  params: state.params,
});

export const step = (
  state: TransportState,
  action: TransportAction,
  now: number,
): TransportState => {
  const at = timeOf(state, now);
  switch (action.kind) {
    case "choose":
    case "set":
      return {
        ...state,
        at,
        since: now,
        params: { ...state.params, [action.param]: action.value },
      };
    case "scrub":
      return { ...state, playing: false, at: action.time, since: now };
    case "pause":
      return state.playing
        ? { ...state, playing: false, at, since: now }
        : state;
    case "resume":
      return state.playing
        ? state
        : { ...state, playing: true, at, since: now };
    case "restart":
      return {
        playing: true,
        at: 0,
        since: now,
        params: action.params ?? {},
      };
    case "replay":
      return {
        playing: false,
        at: action.trace.time,
        since: now,
        params: action.trace.params,
      };
  }
};

export const wrapLoop = (
  state: TransportState,
  ir: SceneIR,
  now: number,
): TransportState => {
  if (!state.playing || ir.duration <= 0) return state;
  const elapsed = timeOf(state, now);
  if (elapsed < ir.duration) return state;
  return {
    ...state,
    at: elapsed % ir.duration,
    since: now,
  };
};
