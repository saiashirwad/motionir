import type { Event, SceneIR, Trace } from "motionir";

export const own = <T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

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
      if (!state.playing) {
        return {
          ...state,
          params: { ...state.params, [action.param]: action.value },
          events: state.events.filter(
            (event) => event.at <= at && event.param !== action.param,
          ),
        };
      }
      return {
        ...state,
        events: [
          ...state.events.filter((event) => event.at <= at),
          {
            kind: "choose",
            at,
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

const eventSettleTime = (ir: SceneIR, event: Event): number => {
  if (event.kind === "set") return event.at;
  const param = own(ir.params, event.param);
  let end = event.at + (param?.kind === "choice" ? param.transition : 0);
  for (const clock of Object.values(ir.clocks)) {
    if (clock.kind === "since" && clock.param === event.param) {
      end = Math.max(end, event.at + clock.duration);
    }
  }
  return end;
};

export const settleEnd = (
  ir: SceneIR,
  events: ReadonlyArray<Event>,
): number => {
  let end = ir.duration;
  for (const event of events) {
    end = Math.max(end, eventSettleTime(ir, event));
  }
  return end;
};

export const compactEvents = (
  state: TransportState,
  ir: SceneIR,
  now: number,
  maxEvents = 64,
): TransportState => {
  if (state.events.length <= maxEvents) return state;
  const current = timeOf(state, now);
  const params: Record<string, string | number> = { ...state.params };
  const lastSettledByParam = new Map<string, number>();

  for (let i = 0; i < state.events.length; i++) {
    const event = state.events[i]!;
    if (event.at > current) continue;
    if (event.kind === "set") {
      lastSettledByParam.set(event.param, i);
      continue;
    }
    const settleAt = eventSettleTime(ir, event);
    if (settleAt > current) continue;
    let interrupted = false;
    for (let j = i + 1; j < state.events.length; j++) {
      const later = state.events[j]!;
      if (later.param === event.param && later.at < settleAt) {
        interrupted = true;
        break;
      }
    }
    if (!interrupted) lastSettledByParam.set(event.param, i);
  }

  const kept: Event[] = [];
  for (let i = 0; i < state.events.length; i++) {
    const event = state.events[i]!;
    const cutoff = lastSettledByParam.get(event.param);
    if (cutoff !== undefined && i <= cutoff) {
      params[event.param] = event.value;
    } else {
      kept.push(event);
    }
  }

  if (kept.length > maxEvents) {
    const drop = kept.length - maxEvents;
    for (let i = 0; i < drop; i++) {
      const dropped = kept[i]!;
      if (dropped.at <= current) params[dropped.param] = dropped.value;
    }
    return { ...state, params, events: kept.slice(drop) };
  }

  return { ...state, params, events: kept };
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
