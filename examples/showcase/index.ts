import type { Event, Scene } from "motionir";
import type { Check } from "motionir/prove";
import { clockwork, clockworkChecks } from "./clockwork.ts";
import { kanban, kanbanChecks } from "./kanban.ts";
import { morphFab, morphFabChecks } from "./morph-fab.ts";
import { pendulum, pendulumChecks } from "./pendulum.ts";
import { route, routeChecks } from "./route.ts";
import { scanner, scannerChecks } from "./scanner.ts";
import { solar, solarChecks } from "./solar.ts";
import { typewriter, typewriterChecks } from "./typewriter.ts";
import { waveform, waveformChecks } from "./waveform.ts";
import { weather, weatherChecks } from "./weather.ts";

export interface ShowcaseEntry {
  readonly id: string;
  readonly title: string;
  readonly scene: Scene;
  readonly checks: ReadonlyArray<Check>;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly events?: ReadonlyArray<Event>;
}

export const showcase: ReadonlyArray<ShowcaseEntry> = [
  {
    id: "pendulum",
    title: "Coupled Pendulum",
    scene: pendulum,
    checks: pendulumChecks,
  },
  {
    id: "waveform",
    title: "Audio Waveform & Voice Orb",
    scene: waveform,
    checks: waveformChecks,
    params: { mode: "idle" },
    events: [
      { kind: "choose", at: 0.7, param: "mode", value: "listening" },
      { kind: "choose", at: 2.1, param: "mode", value: "speaking" },
    ],
  },
  {
    id: "clockwork",
    title: "Analog Mechanical Watch",
    scene: clockwork,
    checks: clockworkChecks,
  },
  {
    id: "route",
    title: "GPS Transit Navigation",
    scene: route,
    checks: routeChecks,
  },
  {
    id: "morph-fab",
    title: "Morphing Action Button",
    scene: morphFab,
    checks: morphFabChecks,
    params: { phase: "idle" },
    events: [
      { kind: "choose", at: 0.8, param: "phase", value: "loading" },
      { kind: "choose", at: 2.3, param: "phase", value: "success" },
      { kind: "choose", at: 3.7, param: "phase", value: "error" },
    ],
  },
  { id: "solar", title: "Orbital Orrery", scene: solar, checks: solarChecks },
  {
    id: "kanban",
    title: "Kanban Drag & Drop",
    scene: kanban,
    checks: kanbanChecks,
  },
  {
    id: "scanner",
    title: "Biometric QR Scanner",
    scene: scanner,
    checks: scannerChecks,
  },
  {
    id: "weather",
    title: "Illustrated Weather Widget",
    scene: weather,
    checks: weatherChecks,
    params: { temp: 0.25 },
  },
  {
    id: "typewriter",
    title: "Kinetic Editorial Title",
    scene: typewriter,
    checks: typewriterChecks,
  },
];
