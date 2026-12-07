/**
 * Clock-Folge: MIDI-Clock einer DAW → ClockFollower → Player (Start ab Position, Tempo mit Rampe, Nachregelung,
 * Sprünge, Ausfall). Das Projekt-Tempo bleibt unverändert. Die Eingabe (inputService) liefert die Nachrichten und hängt
 * sich für die Aufnahme mit Clock ein (setClockHooks).
 */
import * as Tone from "tone";
import { portMatches } from "./input/controller";
import { ClockFollower, SyncRegulator, mapToTimeline, type ClockCommand, type TimelineRange } from "./input/clockFollower";
import type { ClockMode } from "./input/liveSettings";
import { melodyClockTarget } from "./input/melodyRecorder";
import type { RealtimeMessage } from "./midi/messages";
import {
  exportState, inputLock, playbackEvents, player, playProject, playUnderMelody, setClockFollowingHook, templatePreview, transportState,
} from "./services.svelte";
import { fmt, t } from "./i18n/locale.svelte";
import { DEFAULT_BPM, clampBpm, project } from "./store/project.svelte";
import { showToast } from "./ui/toast.svelte";

export const clockState = $state({
  mode: "off" as ClockMode,
  /** Portname der Clock-Quelle (normalisiert verglichen); "" = alle Eingänge. */
  source: "",
  /** Geschätztes Clock-Tempo (eine Nachkommastelle) oder null. */
  bpm: null as number | null,
  /** DAW läuft (erster Tick nach Start/Continue empfangen). */
  running: false,
  /** Start/Continue empfangen, erster Tick steht aus. */
  waiting: false,
  /** 500 ms ohne Tick während der Wiedergabe (bis zum nächsten Start). */
  lost: false,
});

/** Clock „folgen“: Play/Pause/Stop, Loop und BPM-Feld sind gesperrt, die DAW steuert die Wiedergabe. */
export function clockFollowing(): boolean {
  return clockState.mode === "follow";
}
// Player-Vorschauen setzen bei Clock-Folge keine Pause-Position (die DAW bestimmt den Lauf).
setClockFollowingHook(clockFollowing);

/**
 * Anzeige in der Eingabe-Leiste und Transportzeile (leer bei „aus“): „Ext · 120,0 BPM“ (DAW läuft), „Clock
 * verloren“, „wartet auf DAW-Start“ (Ticks ohne Start, z. B. Clock im Stillstand), sonst „wartet auf Clock“.
 * Wird beim Anzeigen formatiert (der Zustand ist strukturiert), folgt also einem Sprachwechsel.
 */
export function clockText(): string {
  if (clockState.mode !== "follow") return "";
  if (clockState.lost && !clockState.running) return t("transport.clock.lost");
  if (clockState.running && clockState.bpm !== null) return t("transport.clock.external", { bpm: fmt().num(clockState.bpm, 1) });
  if (clockState.bpm !== null) return t("transport.clock.waitingForStart");
  return t("transport.clock.waiting");
}

export interface ClockHooks {
  /** DAW-Start (erster Tick): true = von der Aufnahme übernommen (die Timeline spielt dann nicht). */
  dawStart?: (position: number) => boolean;
  /** DAW-Stopp oder Clock verloren. */
  dawStop?: () => void;
  /** Modus oder Quelle geändert (Speichern). */
  changed?: () => void;
}

let hooks: ClockHooks = {};
export function setClockHooks(h: ClockHooks): void {
  hooks = h;
}

const follower = new ClockFollower();
/** Nachregelung mit Gedächtnis (Tempo-Rampen der DAW); nach jedem (Neu-)Start zurückgesetzt. */
const regulator = new SyncRegulator();
/** Zeitstempel (performance.now()) des letzten Ticks. */
let lastTickMs = 0;
let lostTimer: ReturnType<typeof setInterval> | null = null;

const TEMPO_RAMP_S = 0.2;
const LOST_CHECK_MS = 100;

const projectBpm = () => clampBpm(project.bpm, DEFAULT_BPM);

function timelineRange(): TimelineRange {
  return { length: project.length, loop: project.loop.enabled ? project.loopRange : null };
}

/** Audiozeit → performance.now()-Zeitbasis (ohne Ausgangslatenz). */
function perfAt(audioTime: number): number {
  return performance.now() + (audioTime - Tone.immediate()) * 1000;
}

/**
 * DAW-Position (Beats) zum Zeitpunkt `ms` (performance.now()), vom letzten Tick aus im Clock-Tempo fortgeschrieben
 * (auch über den nächsten Tick hinaus, z. B. für den Startzeitpunkt des Players); ohne laufende Clock die gemerkte.
 */
export function clockPositionAt(ms: number): number {
  if (!follower.running) return follower.position;
  const bpm = follower.bpm ?? projectBpm();
  return follower.position + ((ms - lastTickMs) * bpm) / 60000;
}

/**
 * Beats seit dem DAW-Start zum Zeitpunkt `ms`, monoton (Song Position bzw. Cycle während der Aufnahme erzeugen keine
 * rückläufigen Beats); zwischen Ticks höchstens bis zum nächsten Tick fortgeschrieben; nach Stop/Ausfall die
 * eingefrorene Laufzeit.
 */
export function clockElapsedAt(ms: number): number {
  if (!follower.running) return follower.elapsed; // nach Stop/Ausfall eingefroren (Aufnahme-Ende im Stop-Hook)
  const bpm = follower.bpm ?? projectBpm();
  return follower.elapsed + Math.min(1 / 24, Math.max(0, ((ms - lastTickMs) * bpm) / 60000));
}

/**
 * Beats seit dem DAW-Start zum (auch früheren) Zeitpunkt `ms`, zwischen den Ticks interpoliert, vor dem ersten Tick
 * negativ; null ohne laufende Clock. Für Töne, die beim Warten der Melodie-Aufnahme kamen.
 */
export function clockElapsedOf(ms: number): number | null {
  return clockState.mode === "follow" ? follower.elapsedAt(ms) : null;
}

/** DAW-Position zur Audiozeit, falls die Clock läuft (Pattern-Schalter ohne Wiedergabe); sonst null. */
export function clockPositionAtAudio(audioTime: number): number | null {
  return clockState.mode === "follow" && follower.running ? clockPositionAt(perfAt(audioTime)) : null;
}

/** Clock-Tempo, falls „folgen“ und bekannt. */
export function clockBpm(): number | null {
  return clockState.mode === "follow" ? follower.bpm : null;
}

function refreshState(): void {
  if (clockState.bpm !== follower.bpm) clockState.bpm = follower.bpm;
  if (clockState.running !== follower.running) clockState.running = follower.running;
  if (clockState.waiting !== follower.waiting) clockState.waiting = follower.waiting;
}

/** Spielt die Timeline ab der aktuellen DAW-Position (Abbildung mit Loop, siehe mapToTimeline). */
function startPlayback(): void {
  if (exportState.rendering || inputLock.recording || !project.items.length || !follower.running) return;
  const range = timelineRange();
  const { start, end } = project.playRange;
  templatePreview.id = null;
  // Die DAW bestimmt die Position: eine Pause-Position der Transportzeile gilt nicht mehr.
  transportState.paused = null;
  regulator.reset();
  void player.play(playbackEvents(), {
    bpm: follower.syncBpm ?? follower.bpm ?? projectBpm(),
    start,
    end,
    loop: project.loop.enabled,
    offset: (startAt) => {
      const m = mapToTimeline(clockPositionAt(perfAt(startAt)), range);
      return m.ended ? null : m.position - start;
    },
  });
}

// Begleitung der Melodie-Aufnahme mit Clock ---------------------------------------------------

/** Bereich der Folge, den die laufende Melodie-Aufnahme mit Clock begleitet; null sonst (auch bei der Akkord-Aufnahme). */
let melodyRange: { from: number; end: number } | null = null;

/** Beats seit dem DAW-Start zum Zeitpunkt `ms`, über den letzten Tick hinaus fortgeschrieben (Startzeit des Players). */
function elapsedAhead(ms: number): number {
  if (!follower.running) return follower.elapsed;
  const bpm = follower.bpm ?? projectBpm();
  return follower.elapsed + Math.max(0, ((ms - lastTickMs) * bpm) / 60000);
}

/**
 * DAW-Start der wartenden Melodie-Aufnahme: die Folge von `from` bis `end` spielt synchron zur DAW mit (Versatz aus
 * der Clock zur Startzeit des Laufs wie `startPlayback`) und wird wie die Wiedergabe nachgeregelt (`sync`). Ziel ist
 * der Beat, auf dem gespielte Töne landen (Einsatz + Beats seit dem DAW-Start, `melodyClockTarget`).
 */
export function startMelodyAccompaniment(from: number, end: number): void {
  melodyRange = { from, end };
  playMelodyAccompaniment();
}

function playMelodyAccompaniment(): void {
  const r = melodyRange;
  if (!r || exportState.rendering || !follower.running) return;
  regulator.reset();
  playUnderMelody(r.from, r.end, {
    bpm: follower.syncBpm ?? follower.bpm ?? projectBpm(),
    offset: (startAt) => {
      const m = melodyClockTarget(r, elapsedAhead(perfAt(startAt)));
      return m.ended ? null : m.position - r.from;
    },
  });
}

/** Ende der Melodie-Aufnahme (die Begleitung stoppt der Aufrufer). */
export function stopMelodyAccompaniment(): void {
  melodyRange = null;
}

/** Nachregelung der Begleitung (alle 24 Ticks) gegen den Beat der Aufnahme; läuft sie nicht, starten. */
function syncMelody(r: { from: number; end: number }): void {
  const m = melodyClockTarget(r, follower.elapsed);
  if (m.ended) return;
  if (!player.playing) {
    if (!player.starting) playMelodyAccompaniment();
    return;
  }
  const p = player.positionAt(Tone.immediate() - (performance.now() - lastTickMs) / 1000);
  if (p === null) return;
  const reg = regulator.regulate(p, m.position, follower.syncBpm ?? follower.bpm ?? projectBpm());
  if (reg.type === "tempo") player.setTempo(reg.bpm, 0);
  else playMelodyAccompaniment();
}

/**
 * Alle 24 Ticks: Player gegen die Clock-Position prüfen (Tempo ±2 %, bei anhaltender Abweichung in einer Richtung
 * ±5 %, bzw. harter Sprung); läuft er nicht, starten. Während einer Aufnahme nur die Begleitung der Melodie-Aufnahme
 * (die Akkord-Aufnahme spielt nichts).
 */
function sync(position: number): void {
  if (exportState.rendering || templatePreview.id) return;
  if (inputLock.recording) {
    if (melodyRange) syncMelody(melodyRange);
    return;
  }
  const range = timelineRange();
  const m = mapToTimeline(position, range);
  if (!player.playing) {
    if (!player.starting && !m.ended) startPlayback();
    return;
  }
  if (m.ended) return;
  // Player-Position zum Zeitpunkt des Ticks.
  const p = player.positionAt(Tone.immediate() - (performance.now() - lastTickMs) / 1000);
  if (p === null) return;
  const loopLength = range.loop ? range.loop.end - range.loop.start : undefined;
  const r = regulator.regulate(p, m.position, follower.syncBpm ?? follower.bpm ?? projectBpm(), loopLength);
  if (r.type === "tempo") player.setTempo(r.bpm, 0);
  else startPlayback();
}

function exec(cmd: ClockCommand): void {
  switch (cmd.type) {
    case "start":
      clockState.lost = false;
      if (exportState.rendering) return;
      if (hooks.dawStart?.(cmd.position)) return;
      startPlayback();
      return;
    case "stop":
      hooks.dawStop?.();
      if (!templatePreview.id) player.stop();
      return;
    case "tempo":
      // Mit der laufenden Korrektur der Nachregelung (sonst ginge sie bis zum nächsten Sync verloren).
      if (player.playing && !templatePreview.id && !exportState.rendering) {
        player.setTempo(regulator.tempo(follower.syncBpm ?? cmd.bpm), TEMPO_RAMP_S);
      }
      return;
    case "seek":
      if (player.playing && !templatePreview.id) startPlayback();
      return;
    case "sync":
      sync(cmd.position);
      return;
    case "lost":
      clockState.lost = true;
      hooks.dawStop?.();
      if (!templatePreview.id) player.stop();
      showToast(t("transport.clock.lost"), "error");
      return;
  }
}

/**
 * Clock-Nachricht eines Eingangs (unabhängig vom gewählten Eingabe-Eingang): nur bei „folgen“ und passender Quelle.
 * `timeStamp` in ms (Web-MIDI-Zeitstempel bzw. performance.now()).
 */
export function handleClock(msg: RealtimeMessage, _portId: string, timeStamp: number, portName: string): void {
  if (clockState.mode !== "follow") return;
  if (!portMatches(clockState.source, portName)) return;
  if (msg.type === "clock") lastTickMs = timeStamp;
  const cmds = follower.receive(msg, timeStamp);
  refreshState();
  // Während des Exports ist der globale Kontext offline: Befehle verwerfen (die Nachregelung startet danach neu).
  if (exportState.rendering) return;
  // Tempo und Sync im selben Tick: Der Sync setzt das neue Tempo samt Korrektur (eine Rampe würde er abbrechen).
  const hasSync = cmds.some((c) => c.type === "sync");
  for (const c of cmds) if (!(hasSync && c.type === "tempo")) exec(c);
}

function checkLost(): void {
  if (exportState.rendering) return;
  const cmds = follower.lost(performance.now());
  if (cmds.length) refreshState();
  for (const c of cmds) exec(c);
}

/** „Clock: aus | folgen“; gesperrt während der Aufnahme. Beide Richtungen beenden eine laufende Wiedergabe. */
export function setClockMode(mode: ClockMode, notify = true): void {
  if (mode === clockState.mode) return;
  if (inputLock.recording) {
    showToast(t("common.notWhileRecording"), "error");
    return;
  }
  if (player.playing || player.starting) player.stop();
  templatePreview.id = null;
  transportState.paused = null;
  follower.reset();
  clockState.mode = mode;
  clockState.lost = false;
  refreshState();
  if (lostTimer) clearInterval(lostTimer);
  lostTimer = mode === "follow" ? setInterval(checkLost, LOST_CHECK_MS) : null;
  if (notify) hooks.changed?.();
}

/** Clock-Quelle (Portname, "" = alle Eingänge). */
export function setClockSource(name: string, notify = true): void {
  if (name === clockState.source) return;
  clockState.source = name;
  follower.reset();
  refreshState();
  if (notify) hooks.changed?.();
}

/**
 * Neustart nach Änderungen an Folge, Loop, Patterns oder Sound (App): mit Clock an der DAW-Position, sonst ab
 * Bereichsbeginn.
 */
export function restartPlayback(): void {
  if (clockState.mode === "follow") startPlayback();
  else playProject();
}
