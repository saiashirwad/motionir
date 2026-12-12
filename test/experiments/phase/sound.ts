import { strings, type phase } from "../../../examples/phase.ts";

export const sampleRate = 48000;

function mallet(midi: number) {
  const hz = 440 * 2 ** ((midi - 69) / 12);
  const decay = 0.56 * (130 / hz) ** 0.28;
  const data = new Float32Array(Math.ceil(8 * decay * sampleRate));
  for (let i = 0; i < data.length; i++) {
    const t = i / sampleRate;
    const angle = 2 * Math.PI * hz * t;
    const fundamental = Math.sin(
      angle + 0.5 * Math.sin(2 * angle) * Math.exp(-35 * t),
    );
    const resonator =
      0.31 * Math.sin(2.003 * angle) * Math.exp((-2 * t) / decay);
    const click = 0.19 * Math.sin(4.08 * angle) * Math.exp(-17 * t);
    data[i] =
      (fundamental + resonator + click) *
      Math.min(1, t / 0.004) *
      Math.exp(-t / decay);
  }
  return data;
}

export const bank = strings.map(({ midi }, voice) => {
  const pan = ((0.14 + (0.72 * voice) / (strings.length - 1)) * Math.PI) / 2;
  const gain = 0.32 * 2 ** (-voice / 9);
  return {
    sample: mallet(midi),
    l: gain * Math.cos(pan),
    r: gain * Math.sin(pan),
  };
});

export function soundtrack(piece: typeof phase) {
  const frames = Math.round(piece.ir.duration * sampleRate);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (const { time, voice } of piece.refs) {
    const { sample, l, r } = bank[voice]!;
    const start = Math.round(time * sampleRate);
    for (let j = 0; j < sample.length; j++) {
      const i = (start + j) % frames;
      left[i] = left[i]! + l * sample[j]!;
      right[i] = right[i]! + r * sample[j]!;
    }
  }
  for (const channel of [left, right]) {
    for (let i = 0; i < frames; i++) channel[i] = 0.9 * Math.tanh(channel[i]!);
  }
  return [left, right] as const;
}
