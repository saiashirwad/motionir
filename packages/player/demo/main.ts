import {
  createPlayer,
  type Player,
  type SerializedScene,
} from "@motionir/player";

interface CatalogResponse {
  readonly examples: ReadonlyArray<string>;
  readonly initial: string;
}

const selectEl = document.getElementById("scene-select") as HTMLSelectElement;
const canvasEl = document.getElementById("stage") as HTMLCanvasElement;
const playBtn = document.getElementById("toggle-play") as HTMLButtonElement;
const restartBtn = document.getElementById("restart") as HTMLButtonElement;
const scrubber = document.getElementById("scrubber") as HTMLInputElement;
const timeReadout = document.getElementById("time-readout") as HTMLSpanElement;
const controlsEl = document.getElementById("controls") as HTMLDivElement;

let activePlayer: Player | undefined;
let activePayload: SerializedScene | undefined;
let activeDuration = 1;
let uiRaf: number | undefined;

const updatePlayLabel = () => {
  playBtn.textContent = activePlayer?.playing ? "Pause" : "Play";
};

const syncClockUi = () => {
  if (activePlayer !== undefined) {
    const t = activePlayer.trace.time;
    timeReadout.textContent = `${t.toFixed(2)}s`;
    if (activeDuration > 0) {
      scrubber.value = String(Math.min(activeDuration, t % activeDuration));
    }
    updatePlayLabel();
  }
  uiRaf = requestAnimationFrame(syncClockUi);
};

const buildControls = (payload: SerializedScene, player: Player) => {
  controlsEl.innerHTML = "";
  const entries = Object.entries(payload.ir.params);
  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "control-label";
    empty.textContent = "No interactive params";
    controlsEl.appendChild(empty);
    return;
  }

  for (const [id, spec] of entries) {
    const row = document.createElement("div");
    row.className = "control-row";
    const label = document.createElement("span");
    label.className = "control-label";
    label.textContent = id;
    row.appendChild(label);

    if (spec.kind === "choice") {
      const group = document.createElement("div");
      group.className = "pill-group";
      const buttons: HTMLButtonElement[] = [];
      for (const option of spec.values) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = option;
        button.dataset.param = id;
        button.dataset.value = option;
        if (option === spec.initial) button.classList.add("active");
        button.addEventListener("click", () => {
          player.set(id, option);
          for (const item of buttons) {
            item.classList.toggle("active", item === button);
          }
        });
        buttons.push(button);
        group.appendChild(button);
      }
      row.appendChild(group);
    } else {
      const wrap = document.createElement("div");
      wrap.className = "range-group";
      const input = document.createElement("input");
      input.type = "range";
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String((spec.max - spec.min) / 100);
      input.value = String(spec.initial);
      input.dataset.param = id;
      const readout = document.createElement("span");
      readout.className = "mono";
      readout.textContent = String(spec.initial);
      input.addEventListener("input", () => {
        const value = Number(input.value);
        readout.textContent = Number(value.toFixed(2)).toString();
        player.set(id, value);
      });
      wrap.appendChild(input);
      wrap.appendChild(readout);
      row.appendChild(wrap);
    }
    controlsEl.appendChild(row);
  }
};

const loadScene = async (name: string) => {
  activePlayer?.destroy();
  activePlayer = undefined;
  const response = await fetch(`/api/scene/${encodeURIComponent(name)}`);
  if (!response.ok) throw new Error(`failed to load scene ${name}`);
  const payload = (await response.json()) as SerializedScene;
  activeDuration = payload.ir.duration;
  scrubber.max = String(Math.max(activeDuration, 0.01));
  scrubber.value = "0";
  const player = createPlayer(canvasEl, payload, {
    autoplay: true,
    loop: true,
  });
  activePlayer = player;
  activePayload = payload;
  buildControls(payload, player);
  await player.ready;
  updatePlayLabel();
  document.documentElement.dataset.ready = name;
};

playBtn.addEventListener("click", () => {
  if (activePlayer === undefined) return;
  if (activePlayer.playing) activePlayer.pause();
  else activePlayer.play();
  updatePlayLabel();
});

restartBtn.addEventListener("click", () => {
  if (activePlayer === undefined) return;
  activePlayer.restart();
  if (activePayload !== undefined) buildControls(activePayload, activePlayer);
  updatePlayLabel();
});

scrubber.addEventListener("input", () => {
  activePlayer?.seek(Number(scrubber.value));
  updatePlayLabel();
});

selectEl.addEventListener("change", () => {
  void loadScene(selectEl.value);
});

const catalog = (await (
  await fetch("/api/examples")
).json()) as CatalogResponse;
for (const name of catalog.examples) {
  const opt = document.createElement("option");
  opt.value = name;
  opt.textContent = name;
  selectEl.appendChild(opt);
}
selectEl.value = catalog.initial;
await loadScene(catalog.initial);
if (uiRaf === undefined) uiRaf = requestAnimationFrame(syncClockUi);
