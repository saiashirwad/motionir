export interface Tick {
  readonly at: number;
  readonly label: string | null;
  readonly align: "start" | "middle" | "end";
}

export const ticksOf = (duration: number): ReadonlyArray<Tick> => {
  if (duration <= 0)
    return [
      { at: 0, label: "0s", align: "start" },
      { at: 0, label: null, align: "middle" },
    ];
  const minor = duration <= 2 ? 0.25 : 0.5;
  const major = duration <= 4 ? 0.5 : duration <= 12 ? 1 : 2;
  const ticks: Tick[] = [];
  for (let t = 0; t <= duration + 1e-9; t += minor) {
    const at = Math.min(t, duration) / duration;
    ticks.push({ at, label: null, align: "middle" });
    const isMajor =
      t === 0 || Math.abs(t / major - Math.round(t / major)) < 1e-6;
    const isEnd = Math.abs(t - duration) < 1e-6;
    if (isMajor && (isEnd || duration - t >= major * 0.35)) {
      ticks.push({
        at,
        label: `${Number(t.toFixed(2))}s`,
        align: t === 0 ? "start" : isEnd ? "end" : "middle",
      });
    }
  }
  if (Math.abs(duration / major - Math.round(duration / major)) >= 1e-6) {
    ticks.push({
      at: 1,
      label: `${Number(duration.toFixed(2))}s`,
      align: "end",
    });
  }
  return ticks;
};

export const playheadAt = (time: number, duration: number) =>
  duration <= 0 ? 0 : Math.min(Math.max(time, 0), duration) / duration;
