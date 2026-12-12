import { draw } from "motionir/canvas";
import {
  livePickup,
  phase,
  chordAt,
  bridgeRange,
} from "../../../examples/phase.ts";
import { playback } from "./playback.ts";

const canvas = document.querySelector("canvas")!;
const ctx = canvas.getContext("2d")!;
const play = document.querySelector<HTMLButtonElement>("#listen")!;
const position = document.querySelector("input")!;
const stamp = document.querySelector("output")!;
const duration = phase.ir.duration;
position.max = String(duration);
canvas.setAttribute("aria-valuemin", String(bridgeRange.min));
canvas.setAttribute("aria-valuemax", String(bridgeRange.max));
const fabric = { ...phase.ir, root: "fabric" };
let piece = livePickup(360);
let bridge = 360;
canvas.setAttribute("aria-valuenow", String(bridge));
let time = 4;
let audio: AudioContext | undefined;
let sound: ReturnType<typeof playback> | undefined;
let timer: number | undefined;
let start = 0;
let animation = 0;
let dragFrame = 0;

function paint() {
  draw(ctx, fabric, time);
  draw(ctx, piece, time);
  position.value = String(time);
  stamp.textContent = time.toFixed(2) + " s";
}

function tick() {
  if (timer === undefined || !audio) return;
  time = (audio.currentTime - start) % duration;
  paint();
  animation = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(animation);
  clearInterval(timer);
  timer = undefined;
  sound?.cancel();
  play.textContent = "Play with sound";
}

function schedule() {
  sound?.schedule(piece.refs, start);
}

function startAudio() {
  audio ??= new AudioContext();
  void audio.resume();
  sound ??= playback(audio, duration);
  start = audio.currentTime - time;
  schedule();
  timer = window.setInterval(schedule, 50);
  play.textContent = "Pause";
  tick();
}
play.onclick = () => (timer === undefined ? startAudio() : stop());

function move(y: number) {
  const next = Math.max(bridgeRange.min, Math.min(bridgeRange.max, y));
  if (next === bridge) return;
  bridge = next;
  canvas.setAttribute("aria-valuenow", String(Math.round(bridge)));
  piece = livePickup(bridge);
  if (timer !== undefined) {
    sound?.cancel(true);
    schedule();
  } else paint();
}
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-time]",
)) {
  const at = Number(button.dataset.time);
  const chord = chordAt(phase.ir, at);
  if (!chord) continue;
  button.onclick = () => {
    stop();
    time = at - 1.5;
    move(chord.bridge);
    startAudio();
  };
}
position.oninput = () => {
  stop();
  time = position.valueAsNumber;
  animation = requestAnimationFrame(paint);
};
canvas.onkeydown = (e) => {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    move(bridge + (e.key === "ArrowUp" ? -24 : 24));
  }
};
const heightAt = (e: PointerEvent) =>
  ((e.clientY - canvas.getBoundingClientRect().top) * 720) /
  canvas.clientHeight;
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  move(Math.round(heightAt(e)));
};
canvas.onpointermove = (e) => {
  if (!canvas.hasPointerCapture(e.pointerId)) return;
  cancelAnimationFrame(dragFrame);
  dragFrame = requestAnimationFrame(() => move(Math.round(heightAt(e))));
};
canvas.onpointerup = (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) {
    cancelAnimationFrame(dragFrame);
    move(Math.round(heightAt(e)));
  }
};
canvas.onlostpointercapture = () => cancelAnimationFrame(dragFrame);
paint();
document.fonts.addEventListener("loadingdone", paint, { once: true });
