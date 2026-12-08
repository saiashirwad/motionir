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
const stageAreaEl = document.getElementById("stage-area") as HTMLElement;
const viewportEl = document.getElementById("viewport") as HTMLDivElement;
const canvasEl = document.getElementById("stage") as HTMLCanvasElement;
const playBtn = document.getElementById("toggle-play") as HTMLButtonElement;
const restartBtn = document.getElementById("restart") as HTMLButtonElement;
const scrubber = document.getElementById("scrubber") as HTMLInputElement;
const timeReadout = document.getElementById("time-readout") as HTMLSpanElement;
const controlsEl = document.getElementById("controls") as HTMLDivElement;
const factsEl = document.getElementById("facts") as HTMLDListElement;
const eventsEl = document.getElementById("events") as HTMLUListElement;

const pauseSvg =
  '<svg class="solid" viewBox="0 0 16 16"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>';
const playSvg =
  '<svg class="solid" viewBox="0 0 16 16"><path d="M5 3.5v9a.5.5 0 0 0 .77.42l7-4.5a.5.5 0 0 0 0-.84l-7-4.5A.5.5 0 0 0 5 3.5z"/></svg>';
const chevronSvg =
  '<svg viewBox="0 0 16 16"><path d="M4.5 6.5L8 10l3.5-3.5"/></svg>';

let activePlayer: Player | undefined;
let activePayload: SerializedScene | undefined;
let activeDuration = 1;
let lastPlaying: boolean | undefined;
let lastEventCount = -1;

const STAGE_PADDING = 48;
const MAX_SCALE = 2;

const setRangeFill = (input: HTMLInputElement) => {
  const min = Number(input.min);
  const max = Number(input.max);
  const val = Number(input.value);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty("--fill", `${Math.max(0, Math.min(100, pct))}%`);
};

const fitViewport = () => {
  if (activePayload === undefined) return;
  const [w, h] = activePayload.ir.size;
  const availW = Math.max(120, stageAreaEl.clientWidth - STAGE_PADDING);
  const availH = Math.max(120, stageAreaEl.clientHeight - STAGE_PADDING);
  const scale = Math.min(MAX_SCALE, availW / w, availH / h);
  viewportEl.style.width = `${Math.floor(w * scale)}px`;
  viewportEl.style.height = `${Math.floor(h * scale)}px`;
};

const updatePlayButton = () => {
  const playing = activePlayer?.playing ?? false;
  if (playing === lastPlaying) return;
  lastPlaying = playing;
  playBtn.innerHTML = playing ? pauseSvg : playSvg;
  playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
};

const renderEvents = () => {
  const events = activePlayer?.trace.events ?? [];
  if (events.length === lastEventCount) return;
  lastEventCount = events.length;
  eventsEl.innerHTML = "";
  if (events.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "None yet";
    eventsEl.appendChild(empty);
    return;
  }
  for (const event of events.toReversed()) {
    const item = document.createElement("li");
    item.className = "event";
    const at = document.createElement("span");
    at.textContent = `${Math.max(0, event.at).toFixed(2)}s`;
    const detail = document.createElement("span");
    detail.textContent = `${event.param} → ${event.value}`;
    item.append(at, detail);
    eventsEl.appendChild(item);
  }
};

const renderFacts = (payload: SerializedScene) => {
  factsEl.innerHTML = "";
  const [w, h] = payload.ir.size;
  const rows: ReadonlyArray<readonly [string, string]> = [
    ["Size", `${w} × ${h}`],
    ["Duration", `${payload.ir.duration.toFixed(2)}s`],
    ["Inputs", String(Object.keys(payload.ir.params).length)],
    ["Fonts", String(payload.fonts?.length ?? 0)],
  ];
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    factsEl.append(dt, dd);
  }
};

const syncClockUi = () => {
  if (activePlayer !== undefined) {
    const t = activePlayer.trace.time;
    const shown =
      activeDuration > 0 ? (t >= activeDuration ? t % activeDuration : t) : t;
    timeReadout.textContent = `${shown.toFixed(2)}s / ${activeDuration.toFixed(2)}s`;
    if (activeDuration > 0) {
      scrubber.value = String(Math.min(activeDuration, shown));
      setRangeFill(scrubber);
    }
    updatePlayButton();
    renderEvents();
  }
  requestAnimationFrame(syncClockUi);
};

const buildControls = (payload: SerializedScene, player: Player) => {
  controlsEl.innerHTML = "";
  const entries = Object.entries(payload.ir.params);
  if (entries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-note";
    empty.textContent = "None";
    controlsEl.appendChild(empty);
    return;
  }

  for (const [id, spec] of entries) {
    const row = document.createElement("div");
    row.className = "control";
    const label = document.createElement("label");
    label.className = "control-label";
    label.textContent = id;
    label.title = id;
    row.appendChild(label);

    if (spec.kind === "choice") {
      const wrap = document.createElement("div");
      wrap.className = "select-wrap";
      const select = document.createElement("select");
      select.className = "select-control mono-select";
      select.dataset.param = id;
      select.setAttribute("aria-label", id);
      for (const option of spec.values) {
        const opt = document.createElement("option");
        opt.value = option;
        opt.textContent = option;
        select.appendChild(opt);
      }
      select.value = spec.initial;
      select.addEventListener("change", () => {
        player.set(id, select.value);
        renderEvents();
      });
      const chevron = document.createElement("span");
      chevron.className = "select-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.innerHTML = chevronSvg;
      wrap.append(select, chevron);
      row.appendChild(wrap);
    } else {
      const wrap = document.createElement("div");
      wrap.className = "slider";
      const input = document.createElement("input");
      input.type = "range";
      input.className = "range-input";
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String((spec.max - spec.min) / 100);
      input.value = String(spec.initial);
      input.dataset.param = id;
      input.setAttribute("aria-label", id);
      setRangeFill(input);
      const readout = document.createElement("output");
      readout.className = "slider-value";
      readout.textContent = Number(spec.initial.toFixed(2)).toString();
      input.addEventListener("input", () => {
        const value = Number(input.value);
        setRangeFill(input);
        readout.textContent = Number(value.toFixed(2)).toString();
        player.set(id, value);
        renderEvents();
      });
      wrap.append(input, readout);
      row.appendChild(wrap);
    }
    controlsEl.appendChild(row);
  }
};

const loadScene = async (name: string) => {
  activePlayer?.destroy();
  activePlayer = undefined;
  lastPlaying = undefined;
  lastEventCount = -1;
  const response = await fetch(`/api/scene/${encodeURIComponent(name)}`);
  if (!response.ok) throw new Error(`failed to load scene ${name}`);
  const payload = (await response.json()) as SerializedScene;
  activePayload = payload;
  activeDuration = payload.ir.duration;
  fitViewport();
  scrubber.max = String(Math.max(activeDuration, 0.01));
  scrubber.value = "0";
  setRangeFill(scrubber);
  renderFacts(payload);

  const player = createPlayer(canvasEl, payload, {
    autoplay: true,
    loop: true,
    fit: "contain",
  });
  activePlayer = player;
  buildControls(payload, player);
  renderEvents();
  await player.ready;
  updatePlayButton();
  document.documentElement.dataset.ready = name;
};

new ResizeObserver(fitViewport).observe(stageAreaEl);

playBtn.addEventListener("click", () => {
  if (activePlayer === undefined) return;
  if (activePlayer.playing) activePlayer.pause();
  else activePlayer.play();
  updatePlayButton();
});

restartBtn.addEventListener("click", () => {
  if (activePlayer === undefined) return;
  activePlayer.restart();
  if (activePayload !== undefined) buildControls(activePayload, activePlayer);
  lastEventCount = -1;
  renderEvents();
  updatePlayButton();
});

scrubber.addEventListener("input", () => {
  setRangeFill(scrubber);
  activePlayer?.seek(Number(scrubber.value));
  updatePlayButton();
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
requestAnimationFrame(syncClockUi);
