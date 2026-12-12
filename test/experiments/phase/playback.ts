import type { phase } from "../../../examples/phase.ts";
import { bank, sampleRate } from "./sound.ts";

export function playback(audio: AudioContext, duration: number) {
  const buffers = bank.map(({ sample, l, r }) => {
    const buffer = audio.createBuffer(2, sample.length, sampleRate);
    const left = buffer.getChannelData(0),
      right = buffer.getChannelData(1);
    for (let i = 0; i < sample.length; i++) {
      left[i] = sample[i]! * l;
      right[i] = sample[i]! * r;
    }
    return buffer;
  });
  const mix = audio.createGain();
  mix.gain.value = 0.25;
  const limiter = audio.createWaveShaper();
  limiter.curve = Float32Array.from(
    { length: 4097 },
    (_, i) => 0.9 * Math.tanh(i / 512 - 4),
  );
  mix.connect(limiter).connect(audio.destination);
  const playing = new Map<AudioBufferSourceNode, number>();
  let until = 0;
  return {
    cancel(futureOnly = false) {
      const now = audio.currentTime;
      for (const [node, when] of playing) {
        if (!futureOnly || when >= now) {
          node.stop();
          playing.delete(node);
        }
      }
      until = now;
    },
    schedule(events: typeof phase.refs, origin: number) {
      const from = Math.max(audio.currentTime, until);
      until = audio.currentTime + 0.2;
      for (const event of events) {
        const first = origin + event.time;
        const when = first + Math.ceil((from - first) / duration) * duration;
        if (when >= until) continue;
        const node = audio.createBufferSource();
        node.buffer = buffers[event.voice]!;
        node.connect(mix);
        node.onended = () => playing.delete(node);
        playing.set(node, when);
        node.start(when);
      }
    },
  };
}
