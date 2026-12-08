import type { Event, SceneIR, Trace } from "motionir";

export interface TransportState {
  readonly playing: boolean;
  readonly at: number;
  readonly since: number;
  readonly params: Readonly<Record<string, string | number>>;
  readonly events: ReadonlyArray<Event>;
}

export type TransportAction =
  | {
      readonly kind: "choose";
      readonly param: string;
      readonly value: string;
      readonly transition: number;
    }
  | { readonly kind: "set"; readonly param: string; readonly value: number }
  | { readonly kind: "scrub"; readonly time: number }
  | { readonly kind: "pause" }
  | { readonly kind: "resume" }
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
  events: [],
});

export const timeOf = (state: TransportState, now: number): number =>
  state.playing ? state.at + (now - state.since) : state.at;

export const traceOf = (state: TransportState, now: number): Trace => ({
  time: timeOf(state, now),
  params: state.params,
  events: state.events,
});

export const step = (
  state: TransportState,
  action: TransportAction,
  now: number,
): TransportState => {
  const at = timeOf(state, now);
  switch (action.kind) {
    case "choose": {
      const stamped = state.playing ? at : Math.max(0, at - action.transition);
      return {
        ...state,
        events: [
          ...state.events.filter(
            (event) =>
              event.at <= at &&
              (state.playing ||
                event.param !== action.param ||
                event.at < stamped),
          ),
          {
            kind: "choose",
            at: stamped,
            param: action.param,
            value: action.value,
          },
        ],
      };
    }
    case "set":
      return {
        ...state,
        events: [
          ...state.events.filter(
            (event) =>
              event.at <= at &&
              (state.playing ||
                event.param !== action.param ||
                event.at !== at),
          ),
          { kind: "set", at, param: action.param, value: action.value },
        ],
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
        events: [],
      };
    case "replay":
      return {
        playing: false,
        at: action.trace.time,
        since: now,
        params: action.trace.params,
        events: action.trace.events,
      };
  }
};

export const settleEnd = (
  ir: SceneIR,
  events: ReadonlyArray<Event>,
): number => {
  let end = ir.duration;
  for (const event of events) {
    if (event.kind === "set") {
      end = Math.max(end, event.at);
      continue;
    }
    const param = ir.params[event.param];
    const transition = param?.kind === "choice" ? param.transition : 0;
    end = Math.max(end, event.at + transition);
    for (const clock of Object.values(ir.clocks)) {
      if (clock.kind === "since" && clock.param === event.param) {
        end = Math.max(end, event.at + clock.duration);
      }
    }
  }
  return end;
};

export const wrapLoop = (
  state: TransportState,
  ir: SceneIR,
  now: number,
): TransportState => {
  if (!state.playing || ir.duration <= 0) return state;
  const current = timeOf(state, now);
  if (current < ir.duration) return state;
  if (current < settleEnd(ir, state.events)) return state;
  const params: Record<string, string | number> = { ...state.params };
  for (const event of state.events) {
    if (event.at <= current) params[event.param] = event.value;
  }
  return {
    playing: true,
    at: current % ir.duration,
    since: now,
    params,
    events: [],
  };
};
