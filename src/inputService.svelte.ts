/**
 * Eingabe: MIDI-In, Tastatur-Spiel, Erkennung, Ampel, Übernehmen, Aufnahme, Thru; Controller (Akkord-Zone, Pads,
 * Aktionen, Regler, Lernen), Pattern-Schalter (padService) und Clock (clockService). Eigenes Modul neben
 * services.svelte.ts; importiert services, nicht umgekehrt – services kennt nur die Sperre `inputLock`.
 */
import { untrack } from "svelte";
import * as Tone from "tone";
import { ChordTracker, type TrackerChange } from "./input/tracker";
import { fitAgainst, type FitResult } from "./input/fit";
import { HeldNotes } from "./input/heldNotes";
import {
  CONTROLLER_FILE_EXTENSION, CONTROLLER_STORAGE_KEY, ControllerResolver, chordTarget, clearSlot, emptyControllerMap,
  exportControllerMap, fifthKey, padNumber, padsForChord, parseControllerMap, setFieldTarget, setKnobTarget, setZone,
  toggleTargetKind, unknownPorts, type Bank, type ChordZone, type ControllerAction, type ControllerEvent, type ControllerMap,
  type FieldTarget, type KnobTarget, type LearnRequest, type SlotRef,
} from "./input/controller";
import { KnobGesture } from "./input/knobGesture";
import { keyAction, keyDetection, releasesKeyChord, voiceKeyChord, voiceKeyChordSplit, type InversionChoice } from "./input/keys";
import { CONTROLLER_BACKUP_KEY, brokenBackup, loadController, serializeController } from "./input/liveSettings";
import { BarClock, RecClock, audibleAtMs, barPosition, contextLatency, positionOfBeat, type RecPosition } from "./input/recClock";
import { finishRecording, recGrid, type GridChoice, type RecEvent } from "./input/recorder";
import {
  DEFAULT_MELODY_GRID, MelodyTake, WaitingNotes, finishMelody, melodyPunch, punchMissed, punchReached, punchStart, type MelodyGridChoice, type MelodyPunch,
} from "./input/melodyRecorder";
import { barSpanAt } from "./input/barGrid";
import { Throttle } from "./input/throttle";
import { routeMidi } from "./input/melodyRoute";
import {
  DEFAULT_STEP_LENGTH, advance, back, defaultCursor, snapCursor, stepBeats, topNote, type Step, type StepLength, type StepState,
} from "./input/stepEntry";
import { MAX_NOTES, type AbsNote } from "./store/melody";
import { liveChainStep, trackerKeyStep } from "./input/workKey";
import { fixedPadChord } from "./store/leading";
import {
  DEFAULT_INPUT_SETTINGS, INPUT_SETTINGS_KEY, legacyLearned, parseInputSettings, type InputSettings,
} from "./input/settings";
import {
  clockBpm, clockElapsedAt, clockElapsedOf, clockFollowing, clockState, handleClock, setClockHooks, setClockMode, setClockSource,
  startMelodyAccompaniment, stopMelodyAccompaniment,
} from "./clockService.svelte";
import { downloadBlob } from "./export/download";
import { requestMidiAccess } from "./midi/access";
import { ask } from "./platform/ask";
import { isDesktop } from "./platform/detect";
import { isRealtime, type MidiMessage } from "./midi/messages";
import { isEchoPort } from "./midi/echo";
import { MidiIn } from "./midi/midiIn";
import type { PortInfo } from "./midi/midiOut";
import { thruBytes } from "./midi/thru";
import { padOff, padOn, reset as resetPad } from "./padService.svelte";
import {
  attachMidiOut, exportBusy, exportState, inputLock, liveNotesOff, liveNotesOn, midiOut, midiState, monitorMelodyOff,
  monitorMelodyOn, playUnderMelody, player, preview, previewMelodyNote, recordingBusy, setBeforeRenderHook, setMasterLevel,
  setPreviewTriggerHook, stopPreview, stopTemplatePreview, templatePreview, togglePlay, undo,
} from "./services.svelte";
import { DEFAULT_BPM, clampBpm, project } from "./store/project.svelte";
import { MAX_BEATS, itemAt, startBeats, type Bar } from "./store/progression";
import { barBeats, type Meter } from "./meter";
import { MAX_ITEMS } from "./persistence/projectFile";
import { detectChordInKey, shownSymbol, suggestNext, voiceChord, type Chord, type Detection } from "./theory";
import { controllerReasonText, learnedText, unresolvedText } from "./i18n/format/controller";
import { controllerErrorText, storedControllerErrorText } from "./i18n/format/validation";
import { fmt, t } from "./i18n/locale.svelte";
import { showToast } from "./ui/toast.svelte";
import { ui } from "./ui/uiState.svelte";
import { recordAction } from "./ui/barStatus";
import type { RecordKind } from "./ui/uiSettings";
import { uiSettings } from "./ui/uiSettings.svelte";

/** Name des gewählten MIDI-Ausgangs (für den Echo-Filter). */
function outputName(): string | null {
  return midiState.ports.find((p) => p.id === midiState.portId)?.name ?? null;
}

// Einstellungen ----------------------------------------------------------------

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const initial: InputSettings = (() => {
  try {
    return parseInputSettings(readStorage(INPUT_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_INPUT_SETTINGS };
  }
})();

/** Controller-Belegung und Live-Einstellungen; einmalig mit dem Übernehmen-Schalter früherer Versionen. */
const loaded = loadController(readStorage(CONTROLLER_STORAGE_KEY), legacyLearned(readStorage(INPUT_SETTINGS_KEY)));
/**
 * Version 1 bzw. der alte Übernehmen-Schalter speicherten Port-IDs; die Namen der Eingänge kennt erst die
 * MIDI-Freigabe. Bis dahin gilt die Belegung vorläufig für alle Eingänge; beim Verbinden wird sie mit den Namen neu
 * gelesen (finishPortMigration). Speichert der Nutzer vorher etwas, bleibt es bei „alle Eingänge“.
 */
let pendingPortMigration = loaded.needsPorts;

// Zustand ----------------------------------------------------------------------

/** waitClock: Aufnahme mit Clock wartet auf den nächsten DAW-Start. */
export type RecStatus = "idle" | "waitClock" | "countIn" | "recording";

class InputStore {
  /** Leiste aktiviert: MIDI-In verbunden oder erstmals per Tastatur bzw. Eingang gespielt (nicht gespeichert). */
  active = $state(false);
  /** Per × ausgeblendet (gespeichert). */
  hidden = $state(initial.hidden);
  /** Aktuelle stabile Erkennung; null, solange nichts gehalten wird. */
  detection = $state<Detection | null>(null);
  /** Töne der aktuellen Erkennung. */
  notes = $state<number[]>([]);
  /** Zuletzt erkannter Akkord (für Übernehmen). */
  lastChord = $state<Chord | null>(null);
  /** Umkehrungswahl der Computer-Tastatur (Q/W/E). */
  inversion = $state<InversionChoice>("auto");
  grid = $state<GridChoice>(initial.grid);
  thru = $state(initial.thru);
  /** Gewählter Eingang; "" = alle. */
  portId = $state(initial.portId);
  inputs = $state<PortInfo[]>([]);
  /** Pattern-Schalter: Akkord-Trigger (Zone, Pads, Computer-Tastatur) spielen das Standard-Pattern. */
  pattern = $state(loaded.live.pattern);
  /** Ein Akkord-Trigger klingt (gehalten, ggf. per Pattern-Schalter) – Anlass gegen App Nap in der Desktop-App. */
  holding = $state(false);
  /** Hinweis in der Leiste (z. B. Stufe ohne Akkord in dieser Tonart); verschwindet nach kurzer Zeit. */
  hint = $state<string | null>(null);
  rec = $state<RecStatus>("idle");
  /** Anzeige während der Aufnahme. */
  recBar = $state(1);
  recBeat = $state(1);
  /** Art der laufenden Aufnahme: Akkorde bzw. Melodie; ohne Aufnahme „chords“. */
  recKind = $state<"chords" | "melody">("chords");
  /** Raster der Melodie-Aufnahme (16tel, Achtel, Zählzeit; nicht gespeichert). */
  melodyGrid = $state<MelodyGridChoice>(DEFAULT_MELODY_GRID);
  /** Einsatz und Ende der laufenden Melodie-Aufnahme (absolute Beats; Anzeige in der Spur); null ohne. */
  melodyPunch = $state<MelodyPunch | null>(null);
  /** Bisher gespielte Töne der laufenden Melodie-Aufnahme (absolut, ungerastert; ein klingender bis jetzt). */
  melodyLive = $state<AbsNote[]>([]);
  /** Schritt-Eingabe an. */
  stepOn = $state(false);
  /** Einfügemarke der Schritt-Eingabe (Beats, im 16tel-Raster). */
  stepCursor = $state(0);
  /** Notenwert der Schritt-Eingabe (auch Länge beim Doppelklick in die Melodiespur). */
  stepLength = $state<StepLength>(DEFAULT_STEP_LENGTH);
  stepDotted = $state(false);
  /** Mithören der Melodie-Eingabe im Browser-Melodieklang (gespeichert). */
  monitor = $state(initial.monitor);

  /**
   * Gewählter Eingang hört den gewählten Ausgang (gleicher Name, z. B. IAC-Bus): Thru wäre eine Rückkopplung und
   * bleibt aus; eigene Nachrichten verwirft der Echo-Schutz.
   */
  echoInput = $derived.by(() => {
    if (!this.portId) return false;
    return isEchoPort(this.inputs.find((p) => p.id === this.portId)?.name, outputName());
  });

  get visible(): boolean {
    return this.active && !this.hidden;
  }

  get recording(): boolean {
    return this.rec !== "idle";
  }

  /** Melodie-Eingabe aktiv (Aufnahme samt Vorzähler/Warten bzw. Schritt-Eingabe): MIDI-In geht in die Melodie. */
  get melodyMode(): boolean {
    return this.stepOn || (this.rec !== "idle" && this.recKind === "melody");
  }

  /** Index des klingenden Timeline-Akkords bei laufender Wiedergabe (nicht bei Vorschau oder Aufnahme), sonst −1. */
  runningIndex = $derived.by<number>(() => {
    if (!player.playing || templatePreview.id || this.rec !== "idle") return -1;
    const item = itemAt(project.items, player.position);
    return item ? project.items.findIndex((i) => i.id === item.id) : -1;
  });

  /** Klingender Timeline-Akkord bei laufender Wiedergabe (nicht bei Vorschau oder Aufnahme). */
  running = $derived<Chord | null>(this.runningIndex >= 0 ? (project.items[this.runningIndex]?.chord ?? null) : null);

  /**
   * Ampel: gespielter Griff gegen den laufenden Akkord – in dessen geltender Tonart (Funktion, Optionen-Skala; bei
   * Tonartwechseln nicht die Tonart an der Bezugsstelle, die mit der Wiedergabeposition nichts zu tun hat).
   */
  fit = $derived.by<FitResult | null>(() => {
    const running = this.running;
    if (!running || !this.notes.length) return null;
    return fitAgainst(this.notes, running, project.keyAtIndex(this.runningIndex), this.detection?.chord ?? null);
  });
}

export const inputState = new InputStore();

/**
 * Gespeicherter Eingang: bleibt beim Abziehen erhalten (nur zur Laufzeit gilt dann „Alle“) und wird beim erneuten
 * Anschließen wieder gewählt; ändert sich nur durch die Auswahl des Nutzers.
 */
let preferredPortId = initial.portId;

/** Speichert die Eingabe-Einstellungen (ohne den alten Übernehmen-Schalter – der liegt in der Controller-Belegung). */
function saveSettings(): void {
  const s: InputSettings = {
    portId: preferredPortId,
    thru: inputState.thru,
    grid: inputState.grid,
    hidden: inputState.hidden,
    monitor: inputState.monitor,
  };
  // Noch nicht übernommener alter Übernehmen-Schalter (wartet auf die Portnamen) bleibt erhalten.
  const learned = pendingPortMigration ? legacyLearned(readStorage(INPUT_SETTINGS_KEY)) : null;
  try {
    localStorage.setItem(INPUT_SETTINGS_KEY, JSON.stringify(learned ? { ...s, learned } : s));
  } catch {
    // Speicher nicht verfügbar: Einstellungen gelten nur für diese Sitzung.
  }
}

// Erkennung --------------------------------------------------------------------

const held = new HeldNotes();
/** Töne, die der Tracker zuletzt gedeutet hat (für die Ampel). */
let detectedNotes: number[] = [];

function runningChordNow(): Chord | null {
  if (!player.playing || templatePreview.id || inputState.rec !== "idle") return null;
  return itemAt(project.items, player.position)?.chord ?? null;
}

const tracker: ChordTracker = new ChordTracker((midis): Detection => {
  detectedNotes = midis;
  return detectChordInKey(midis, project.workKey, { running: runningChordNow(), previous: tracker.last });
});

let tickTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleTick(): void {
  if (tickTimer) clearTimeout(tickTimer);
  tickTimer = null;
  const due = tracker.dueAt;
  if (due === null) return;
  tickTimer = setTimeout(() => {
    tickTimer = null;
    const change = tracker.tick(performance.now());
    if (change) applyChange(change);
    else scheduleTick();
  }, Math.max(0, due - performance.now()) + 1);
}

/**
 * Gehaltene Töne haben sich geändert. Regel: Klingt nur ein Tastatur-Akkord (keine MIDI-Töne), gilt sofort der
 * gewählte Akkord (keine Entprellung, keine Neudeutung); sobald MIDI-Töne mitklingen, gilt die entprellte Erkennung
 * über alle gehaltenen Töne.
 */
function notesChanged(): void {
  if (current && !held.notes("midi").length) {
    if (tickTimer) clearTimeout(tickTimer);
    tickTimer = null;
    detectedNotes = held.notes();
    applyChange(tracker.force(detectedNotes, current.detection, performance.now()));
    return;
  }
  const change = tracker.update(held.notes(), performance.now());
  if (change) applyChange(change);
  scheduleTick();
}

function applyChange(change: TrackerChange): void {
  const current = tracker.current;
  inputState.detection = current;
  inputState.notes = current ? [...detectedNotes] : [];
  inputState.lastChord = tracker.last;
  if (
    recTime && inputState.recKind === "chords" && (inputState.rec === "countIn" || inputState.rec === "recording") && change.onset
    && change.detection.chord
  ) {
    recEvents.push({ beat: recTime.beatAt(change.at), chord: structuredClone(change.detection.chord), notes: [...detectedNotes] });
  }
}

/**
 * Tonartwechsel: Erkennung und „zuletzt erkannt“ hängen an der Tonart (Schreibweise, Boni) – Tracker zurücksetzen
 * und gehaltene Töne in der neuen Tonart neu deuten.
 */
function resetTracker(): void {
  if (tickTimer) clearTimeout(tickTimer);
  tickTimer = null;
  tracker.reset();
  inputState.detection = null;
  inputState.notes = [];
  inputState.lastChord = null;
  lastKeyNotes = [];
  lastKeyChord = null;
  if (held.notes().length) notesChanged();
}

// Übernehmen -------------------------------------------------------------------

/** Zuletzt erkannten Akkord nach dem Bezug einfügen: Länge ein Takt, Lage wie gespielt. */
export function take(): void {
  if (inputState.recording) {
    showToast(t("common.notWhileRecording"), "error");
    return;
  }
  if (exportBusy()) return;
  const chord = tracker.last;
  if (!chord) {
    showToast(t("toasts.noChordDetected"));
    return;
  }
  // mit den gespielten Tönen: Bass und Lage wie gespielt
  if (!project.insertAfterReference(structuredClone(chord), undefined, false, tracker.lastNotes)) {
    showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
  }
}

// Akkord-Trigger (Computer-Tastatur, Zone, Pads) --------------------------------------

/**
 * Gerade klingender Akkord-Trigger: die zuletzt gedrückte Taste bzw. das zuletzt angeschlagene Pad gilt (wie das
 * Tastatur-Spiel); ältere, noch gehaltene Trigger verstummen und ihr Loslassen wird ignoriert.
 */
interface Trigger {
  /** "key:<code>" für die Computer-Tastatur, sonst die id des ControllerResolvers. */
  id: string;
  notes: number[];
  sounding: boolean;
  /** Spielt per Pattern-Schalter (padService) statt als Liegeakkord. */
  pattern: boolean;
  detection: Detection;
  /** Program Change (kein Loslassen): Ende nach einem Takt. */
  timer: ReturnType<typeof setTimeout> | null;
}
let current: Trigger | null = null;
/** Zuletzt per Trigger gespielte Töne (Ausgang der alten Stimmführung, Projekte in der alten Darstellung). */
let lastKeyNotes: number[] = [];
/** Zuletzt per Trigger gespielter Akkord (Vorgänger von `leadStep`, neue Darstellung). */
let lastKeyChord: Chord | null = null;

function keyPrevious(): number[] {
  if (inputState.inversion !== "auto" || !project.leadingOn) return [];
  if (lastKeyNotes.length) return lastKeyNotes;
  const last = project.lastChord;
  return last ? voiceChord($state.snapshot(last) as Chord) : [];
}

/** Vorgänger der Live-Führung: der zuletzt gespielte Trigger-Akkord, sonst der letzte Akkord der Timeline. */
function keyPreviousChord(): Chord | null {
  if (lastKeyChord) return lastKeyChord;
  const last = project.lastChord;
  return last ? ($state.snapshot(last) as Chord) : null;
}

/**
 * Lage eines geführten Live-Akkords: alte Darstellung mit der alten Kette auf den zuletzt gespielten Tönen, neue
 * Darstellung mit getrenntem Bass und `leadStep` im Projektstil.
 */
function voiceTrigger(chord: Chord): Chord {
  if (project.legacyVoicing) return voiceKeyChord(chord, inputState.inversion, keyPrevious());
  return voiceKeyChordSplit(chord, inputState.inversion, keyPreviousChord(), project.leadStyle, project.workKey);
}

/** Reaktiver Merker „Trigger klingt“ (inputState.holding) nach jeder Änderung von `current` bzw. `sounding`. */
function syncHolding(): void {
  const holding = !!current?.sounding;
  if (inputState.holding !== holding) inputState.holding = holding;
}

/** Klang eines Triggers beenden; legato: ein folgender Pattern-Trigger übernimmt das laufende Pattern. */
function silence(t: Trigger, legato = false): void {
  if (t.timer) clearTimeout(t.timer);
  t.timer = null;
  if (!t.sounding) return;
  t.sounding = false;
  if (t.pattern) {
    if (!legato) padOff();
  } else liveNotesOff(t.notes);
  syncHolding();
}

/**
 * Akkord-Trigger an: Lage per Auto-Stimmführung bzw. Q/W/E (feste Akkorde behalten ihre Lage), Klang als
 * Liegeakkord oder per Pattern-Schalter, Erkennung per `force` (Leiste, Ampel, Übernehmen, Aufnahme).
 */
function triggerOn(id: string, chord: Chord, velocity: number, keepVoicing: boolean): Trigger {
  inputState.active = true;
  inputState.hint = null;
  // Feste Pad-Akkorde: gespeicherte Lage; im umgestellten Projekt mit getrenntem Bass
  const voiced = keepVoicing ? fixedPadChord(structuredClone(chord), project.legacyVoicing, project.leadStyle) : voiceTrigger(chord);
  const notes = voiceChord(voiced);
  const pattern = inputState.pattern;
  if (current) silence(current, pattern && current.pattern);
  // Ein Akkord zur Zeit: ein laufendes Vorhören endet.
  stopPreview();
  const t: Trigger = { id, notes, sounding: false, pattern, detection: keyDetection(voiced), timer: null };
  current = t;
  if (pattern) {
    if (!exportState.rendering) {
      padOn(voiced, velocity);
      t.sounding = true;
    }
  } else {
    t.sounding = liveNotesOn(notes, velocity);
  }
  syncHolding();
  lastKeyNotes = notes;
  lastKeyChord = voiced;
  held.set("keys", notes);
  notesChanged();
  return t;
}

/** Trigger los: nur der gerade klingende reagiert. */
function triggerOff(id: string): void {
  if (!current || current.id !== id) return;
  silence(current);
  current = null;
  syncHolding();
  held.set("keys", []);
  notesChanged();
}

/** Alle Controller-Trigger lösen (Abziehen, Thru aus, Export); mit Tastatur auch den Tastatur-Akkord. */
function releaseTriggers(includeKeys: boolean): void {
  resolver.releaseAll();
  if (current && (includeKeys || !current.id.startsWith("key:"))) triggerOff(current.id);
}

/**
 * Tastendruck für das Tastatur-Spiel; true, wenn er verbraucht wurde (Aufrufer ruft preventDefault).
 * inField: Fokus in Eingabe-/Auswahlfeld oder Dialog.
 */
export function handleKeyDown(e: KeyboardEvent, inField: boolean): boolean {
  const action = keyAction(
    { code: e.code, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey, ctrl: e.ctrlKey, repeat: e.repeat, inField },
    project.workKey,
    project.sevenths,
    inputState.inversion,
  );
  if (!action) return false;
  switch (action.kind) {
    case "chord": {
      void Tone.start();
      triggerOn(`key:${action.code}`, action.chord, LIVE_VELOCITY, false);
      return true;
    }
    case "inversion":
      inputState.inversion = action.inversion;
      return true;
    case "take":
      take();
      return true;
  }
}

const LIVE_VELOCITY = 0.8;

/** Taste losgelassen: die Ziffer des klingenden Akkords beendet ihn, ebenso Cmd (macOS verschluckt sonst das keyup). */
export function handleKeyUp(e: KeyboardEvent): void {
  if (current?.id.startsWith("key:") && (current.id === `key:${e.code}` || releasesKeyChord(e))) releaseKeys();
}

/** Löst den Tastatur-Akkord (Loslassen, Fenster verliert den Fokus). */
export function releaseKeys(): void {
  if (current?.id.startsWith("key:")) triggerOff(current.id);
}

/** Vorhören (Palette, Zirkel, Timeline …) beendet einen gehaltenen Trigger; die Erkennung bleibt, das Loslassen zählt nicht mehr. */
setPreviewTriggerHook(() => {
  if (current) silence(current);
});

/** Pattern-Schalter umschalten; ein klingender Trigger verstummt (die Erkennung bleibt). */
export function setPattern(on: boolean): void {
  if (on === inputState.pattern) return;
  if (current) silence(current);
  inputState.pattern = on;
  saveController();
}

// Controller --------------------------------------------------------------------------

/** Zustand für Dialog, Leiste, Palette und Zirkel. */
class ControllerStore {
  /** Aktive Belegung (unveränderlich ersetzt). */
  map = $state.raw<ControllerMap>(loaded.map);
  /** Wartet auf eine lernbare Nachricht. */
  learning = $state.raw<LearnRequest | null>(null);
  /** „Akkord wählen“: der nächste Klick auf einen Akkord legt ihn auf dieses Feld. */
  picking = $state.raw<{ bank: Bank; index: number } | null>(null);
  /** Kurz aufleuchtendes Feld („A0“ … „B7“, „K0“ … „K7“, „zone“). */
  flash = $state<string | null>(null);
}

export const controllerState = new ControllerStore();

const resolver = new ControllerResolver();

function saveController(): void {
  if (pendingPortMigration) {
    pendingPortMigration = false;
    saveSettings(); // `learned` (alter Übernehmen-Schalter) ist damit übernommen
  }
  try {
    localStorage.setItem(
      CONTROLLER_STORAGE_KEY,
      serializeController(controllerState.map, {
        pattern: inputState.pattern,
        clock: { mode: clockState.mode, source: clockState.source },
      }),
    );
  } catch {
    // Speicher nicht verfügbar: Belegung gilt nur für diese Sitzung.
  }
}

function setMap(map: ControllerMap): void {
  controllerState.map = map;
  saveController();
}

/** Schlüssel eines Feldes/Reglers für das Aufleuchten. */
export function slotKey(slot: SlotRef | "zone"): string {
  if (slot === "zone") return "zone";
  return slot.kind === "field" ? `${slot.bank}${slot.index}` : `K${slot.index}`;
}

let flashTimer: ReturnType<typeof setTimeout> | null = null;
function flash(slot: SlotRef | "zone"): void {
  controllerState.flash = slotKey(slot);
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(() => (controllerState.flash = null), 250);
}

let hintTimer: ReturnType<typeof setTimeout> | null = null;
function showHint(text: string): void {
  inputState.hint = text;
  if (hintTimer) clearTimeout(hintTimer);
  hintTimer = setTimeout(() => (inputState.hint = null), 3000);
}

/** Program Change auf einem Akkord-Feld hat kein Loslassen: der Akkord klingt einen Takt (Länge beim Übernehmen). */
function oneShotMs(): number {
  return (barBeats(project.workMeter) * 60000) / clampBpm(project.bpm, DEFAULT_BPM);
}

/** Pattern-Regler: eine Drehbewegung = ein Verlaufsschritt (der erste echte Wechsel). */
const patternKnob = new KnobGesture(500);

function onKnob(target: KnobTarget, value: number): void {
  // Während des WAV-Exports gesperrt (ohne Hinweis – ein Regler sendet viele Werte).
  if (exportBusy(false)) return;
  switch (target) {
    case "bpm":
      // Bei „folgen“ kommt das Tempo von der DAW (BPM-Feld gesperrt). Das Tempo ist kein Verlaufsschritt (wie das BPM-Feld).
      if (!clockFollowing()) project.setBpm(value);
      return;
    case "volume":
      setMasterLevel(value);
      return;
    case "pattern": {
      const p = project.patterns[value];
      const changed = !!p && p.id !== project.defaultPatternId;
      const record = patternKnob.move(performance.now(), changed, project.historyRevision);
      if (changed) project.setDefaultPattern(p.id, record);
      if (record) patternKnob.recorded(project.historyRevision);
      return;
    }
  }
}

/** Ersten starken Vorschlag nach dem Bezug einfügen (wie Doppelklick) und kurz anspielen. */
function playSuggestion(): void {
  if (recordingBusy() || exportBusy()) return;
  const ref = project.reference;
  const s = suggestNext(ref.ref, ref.prev, project.keyAtReference, project.sevenths).strong[0];
  if (!s) {
    showToast(t("toasts.noSuggestion"));
    return;
  }
  if (!project.insertAfterReference(s.chord)) {
    showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
    return;
  }
  // eingefügt bzw. in ein N.C. gesetzt – danach gewählt
  const inserted = project.selected?.chord;
  if (inserted) void preview($state.snapshot(inserted) as Chord);
}

function runAction(action: ControllerAction): void {
  if (exportBusy()) return;
  switch (action) {
    case "take":
      take();
      return;
    case "playStop":
      if (clockFollowing()) showHint(t("toasts.clockFollowPlay"));
      else togglePlay();
      return;
    case "loop":
      if (clockFollowing()) showHint(t("toasts.clockFollowLoop"));
      else if (inputState.recording) showToast(t("common.notWhileRecording"), "error");
      else project.loop.enabled = !project.loop.enabled;
      return;
    case "record":
      toggleRecordOf(uiSettings.recordKind);
      return;
    case "undo":
      undo();
      return;
    case "suggest":
      playSuggestion();
      return;
    case "keyUp":
    case "keyDown":
      if (project.keyLocked) showToast(t("common.notWhileRecording"), "error");
      else project.setSectionKey(fifthKey(project.keyAtReference, action === "keyUp" ? 1 : -1));
      return;
  }
}

function onControllerEvent(ev: ControllerEvent): boolean {
  switch (ev.kind) {
    case "pass":
      return false;
    case "consumed":
      flash(ev.slot);
      return true;
    case "chordOn": {
      flash(ev.slot);
      // Feste Akkorde behalten ihre Lage; Stufen und Zone werden geführt wie das Tastatur-Spiel.
      const fixed = ev.slot !== "zone" && targetOf(ev.slot)?.kind === "chord";
      const t = triggerOn(ev.id, ev.chord, ev.velocity, fixed);
      if (ev.oneShot) t.timer = setTimeout(() => triggerOff(ev.id), oneShotMs());
      return true;
    }
    case "chordOff":
      triggerOff(ev.id);
      return true;
    case "unresolved":
      flash(ev.slot);
      if (current) triggerOff(current.id);
      showHint(unresolvedText(fmt(), ev));
      return true;
    case "action":
      flash(ev.slot);
      runAction(ev.action);
      return true;
    case "knob":
      flash(ev.slot);
      onKnob(ev.target, ev.value);
      return true;
    case "learned":
      controllerState.learning = null;
      setMap(ev.map);
      flash(ev.slot);
      showToast(learnedText(fmt(), ev));
      return true;
    case "learnFailed":
      controllerState.learning = null;
      showToast(controllerReasonText(fmt(), ev.reason), "error");
      return true;
  }
}

function targetOf(slot: SlotRef): FieldTarget | null {
  if (slot.kind !== "field") return null;
  return controllerState.map.fields.find((f) => f.bank === slot.bank && f.index === slot.index)?.target ?? null;
}

// MIDI-Eingang -----------------------------------------------------------------

function onMidiMessage(msg: MidiMessage, _portId: string, portName: string, timeStamp: number): void {
  // Clock geht über onRealtime an der Eingangswahl vorbei; hier nur zur Sicherheit.
  if (isRealtime(msg)) return;
  inputState.active = true;
  // Gelernt und zugeordnet wird über den Portnamen (portabel), nicht über die Port-ID.
  const ev = resolver.handle(msg, portName, controllerState.map, {
    key: project.workKey,
    sevenths: project.sevenths,
    patternCount: project.patterns.length,
  });
  // Belegte Nachrichten gehen weder per Thru weiter noch in den Tracker (außer als Akkord-Trigger).
  if (onControllerEvent(ev)) return;
  // Melodie-Eingabe: Thru auf dem Melodie-Kanal, Töne in die Melodie statt in die Erkennung.
  const route = routeMidi(msg.type, {
    melody: inputState.melodyMode, thru: inputState.thru, echo: inputState.echoInput,
    chordChannel: midiOut.channel, melodyChannel: midiState.melodyChannel,
  });
  if (route.thru !== null) {
    const bytes = thruBytes(msg, route.thru);
    if (bytes) midiOut.sendRaw(bytes);
  }
  if (route.notes === "melody") {
    if (msg.type === "noteOn") melodyNoteOn(msg.note, msg.velocity, timeStamp);
    else if (msg.type === "noteOff") melodyNoteOff(msg.note, timeStamp);
    return;
  }
  if (msg.type === "noteOn") {
    if (held.press("midi", msg.note)) notesChanged();
  } else if (msg.type === "noteOff") {
    if (held.release("midi", msg.note)) notesChanged();
  }
}

function onInputPortsChanged(disconnected: PortInfo | null): void {
  inputState.inputs = midiIn.inputs();
  if (!disconnected) {
    // Gespeicherter Eingang wieder da: erneut wählen.
    const back = preferredPortId && !inputState.portId ? inputState.inputs.find((p) => p.id === preferredPortId) : null;
    if (back) {
      held.releaseAll("midi");
      notesChanged();
      inputState.portId = back.id;
      midiIn.select(back.id);
      showToast(t("toasts.midiInputBack", { name: back.name }));
    }
    return;
  }
  const relevant = !inputState.portId || inputState.portId === disconnected.id;
  if (!relevant) return;
  // Gehaltene Töne lösen (Erkennung und Thru), Auswahl fällt zur Laufzeit auf „Alle“ zurück (gespeichert bleibt sie).
  held.releaseAll("midi");
  notesChanged();
  releaseTriggers(false);
  midiOut.releaseRaw();
  // Melodie-Eingabe: ein mitgehörter Ton endet (sein Note-Off käme nicht mehr)
  stepHeld.clear();
  monitorMelodyOff();
  if (inputState.portId === disconnected.id) {
    inputState.portId = "";
    midiIn.select(null);
  }
  showToast(t("toasts.midiInputLost", { name: disconnected.name }), "error");
}

const midiIn = new MidiIn(onMidiMessage, onInputPortsChanged, { outputName, echo: midiOut.echo, onRealtime: handleClock });

let connecting: Promise<void> | null = null;

/**
 * „MIDI verbinden“: eine Freigabe für Ein- und Ausgang. Eine laufende Anfrage wird wiederverwendet, eine bestehende
 * Verbindung nicht erneut verkabelt (keine doppelten Listener und Toasts); nach Verweigerung ist ein neuer Versuch möglich.
 */
export function connectMidi(): Promise<void> {
  if (midiIn.connected) {
    inputState.active = true;
    return Promise.resolve();
  }
  connecting ??= doConnect().finally(() => {
    connecting = null;
  });
  return connecting;
}

async function doConnect(): Promise<void> {
  const { status, access } = await requestMidiAccess();
  midiState.status = status;
  if (status === "denied") showToast(t("input.midiDenied"), "error");
  if (!access) return;
  attachMidiOut(access);
  midiIn.attach(access);
  inputState.inputs = midiIn.inputs();
  finishPortMigration();
  // Gespeicherter, gerade nicht angeschlossener Eingang: zur Laufzeit „Alle“, gespeichert bleibt er.
  inputState.portId = inputState.inputs.some((p) => p.id === preferredPortId) ? preferredPortId : "";
  midiIn.select(inputState.portId || null);
  inputState.active = true;
}

/**
 * Gespeicherte Port-IDs (Version 1, alter Übernehmen-Schalter) jetzt über die bekannten Eingänge in Namen übersetzen.
 * Auch bei unlesbarem Speicher (Basis leer; gesichert wurde er schon beim Start): Der alte Schalter wird mit Namen
 * übernommen und gespeichert – sonst ginge `learned` beim nächsten Speichern der Eingabe-Einstellungen verloren.
 */
function finishPortMigration(): void {
  if (!pendingPortMigration) return;
  const names = new Map(midiIn.inputs().map((p) => [p.id, p.name]));
  const r = loadController(readStorage(CONTROLLER_STORAGE_KEY), legacyLearned(readStorage(INPUT_SETTINGS_KEY)), (id) => names.get(id));
  pendingPortMigration = false;
  releaseTriggers(false);
  controllerState.map = r.map;
  setClockSource(r.live.clock.source, false);
  saveController();
  saveSettings();
}

/**
 * Simuliert eingehende MIDI-Bytes (Browser-Prüfung): derselbe Weg wie echte Nachrichten – Port-Filter, Controller
 * (Lernen, Zone, Pads, Regler), Thru, Erkennung; Clock (0xF8, 0xFA–0xFC, 0xF2) über die Clock-Folge. Ohne Port-ID
 * gilt der gewählte Eingang bzw. "sim"; `timeStamp` (ms, Zeitbasis performance.now()) für Clock und die
 * Melodie-Eingabe (Noten; höchstens 10 s alt bzw. 1 s voraus, `messageTime`), Standard jetzt.
 */
export function simulateMidiIn(bytes: number[], portId?: string, timeStamp?: number): void {
  midiIn.receive(bytes, portId ?? (inputState.portId || "sim"), timeStamp);
}

export function selectInput(id: string): void {
  if (id !== inputState.portId) {
    held.releaseAll("midi");
    notesChanged();
    midiOut.releaseRaw();
  }
  inputState.portId = id;
  preferredPortId = id;
  midiIn.select(id || null);
  saveSettings();
}

export function setThru(on: boolean): void {
  inputState.thru = on;
  if (!on) {
    releaseTriggers(false);
    midiOut.releaseRaw();
  }
  saveSettings();
}

export function setGrid(grid: GridChoice): void {
  inputState.grid = grid;
  saveSettings();
}

export function hideBar(): void {
  // Während der Aufnahme bleibt die Leiste sichtbar (Stop, Taktzähler).
  if (inputState.recording) return;
  inputState.hidden = true;
  saveSettings();
}

/** Knopf „Eingabe“ in der Kopfleiste. */
export function showBar(): void {
  inputState.hidden = false;
  inputState.active = true;
  saveSettings();
}

// Aufnahme ---------------------------------------------------------------------

/** Zeitbasis der Aufnahme: RecClock (Vorzähler, Metronom) bzw. Clock-Position der DAW. */
interface RecTime {
  /** Taktart am Anfügeort (beim Start festgehalten): Raster, Anzeige, Länge des letzten Akkords. */
  readonly meter: Meter;
  beatAt(ms: number): number;
  position(ms: number): RecPosition;
}

let recTime: RecTime | null = null;
/** Metronom nur ohne Clock (mit Clock zählt die DAW vor); Melodie am echten Takt (BarClock). */
let recClicks: RecClock | BarClock | null = null;
let recEvents: RecEvent[] = [];
/** Beim Start der Aufnahme bereits gehaltener Akkord (gilt ab Beat 0). */
let recInitial: Chord | null = null;
/** Gespielte Töne von recInitial. */
let recInitialNotes: number[] | undefined;
let recTimer: ReturnType<typeof setInterval> | null = null;
let clickSynth: Tone.Synth | null = null;
/** Audiozeit des ersten Vorzähler-Klicks und Nummer des nächsten zu planenden Klicks. */
let clickStart = 0;
let nextClick = 0;

const SCHEDULE_MS = 25;
const LOOKAHEAD_S = 0.3;

/** Kurzer Klick nur im Browser-Audio (unabhängig von Sound und Stummschaltung). */
function click(): Tone.Synth {
  if (!clickSynth) {
    clickSynth = new Tone.Synth({
      oscillator: { type: "square" },
      envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
      volume: -14,
    }).toDestination();
  }
  return clickSynth;
}

/** Tonhöhe und Velocity je Klick-Art: Eins betont, Zählzeiten normal, Achtel in x/8 leise. */
const CLICK_SOUND = { bar: ["C6", 1], pulse: ["G5", 0.6], sub: ["G5", 0.25] } as const;

function scheduleClicks(spb: number): void {
  if (!recClicks) return;
  const ctx = Tone.getContext();
  const synth = click();
  for (;;) {
    const c = recClicks.click(nextClick);
    const at = clickStart + c.beat * spb;
    if (at >= ctx.currentTime + LOOKAHEAD_S) break;
    const [note, velocity] = CLICK_SOUND[c.kind];
    if (at >= ctx.currentTime) synth.triggerAttackRelease(note, 0.03, at, velocity);
    nextClick++;
  }
}

function updateRecPosition(): void {
  if (!recTime) return;
  const now = performance.now();
  const pos = recTime.position(now);
  inputState.rec = pos.countIn ? "countIn" : "recording";
  inputState.recBar = pos.bar;
  inputState.recBeat = pos.beat;
  if (inputState.recKind === "melody") melodyTick(recTime.beatAt(now));
}

/** Sperren während der Aufnahme (keine Wiedergabe, kein Tonartwechsel, kein Rückgängig). */
function lockForRecording(): void {
  stopTemplatePreview();
  player.stop();
  cancelControllerLearn();
  inputLock.recording = true;
  project.keyLocked = true;
}

/**
 * ● Aufnahme: ein Takt Vorzähler, dann Metronom ab dem Timeline-Ende (die Timeline spielt nicht). Zeitbasis: Audiozeit
 * für die Klicks, umgerechnet auf performance.now() (Zeitbasis des Trackers), korrigiert um die Ausgangslatenz (der
 * Nutzer spielt zum gehörten Klick). Mit Clock „folgen“: wartet auf den nächsten DAW-Start; ab dann zählt die
 * Clock-Position (kein eigener Vorzähler, kein Metronom – beides liefert die DAW), DAW-Stopp beendet die Aufnahme.
 */
export async function startRecording(): Promise<void> {
  if (inputState.recording || exportBusy()) return;
  // Schritt-Eingabe endet: MIDI-In geht wieder in die Akkord-Erkennung.
  if (inputState.stepOn) setStepEntry(false);
  if (project.items.length >= MAX_ITEMS) {
    showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
    return;
  }
  if (clockFollowing()) {
    lockForRecording();
    recEvents = [];
    inputState.rec = "waitClock";
    return;
  }
  await Tone.start();
  if (inputState.recording || exportState.rendering) return;
  lockForRecording();
  recEvents = [];
  const held = tracker.current?.chord;
  recInitial = held ? structuredClone(held) : null;
  recInitialNotes = held ? [...inputState.notes] : undefined;
  // Vorzähler und Metronom in der Taktart am Anfügeort (beim Sperren festgehalten, `workMeter`).
  startRecClock((ms, bpm) => new RecClock(ms, bpm, project.workMeter));
}

/**
 * Vorzähler und Metronom starten: Zeitbasis aus `make` (Akkord-Aufnahme: RecClock in der Taktart am Anfügeort;
 * Melodie: BarClock am echten Takt) mit dem Beginn des Vorzählers (performance.now(), hörbar). Rückgabe: Audiozeit
 * von Beat 0 der Aufnahme (Ende des Vorzählers; dort setzt die Begleitung der Melodie-Aufnahme ein).
 */
function startRecClock(make: (anchorMs: number, bpm: number) => RecClock | BarClock): number {
  const bpm = clampBpm(project.bpm, DEFAULT_BPM);
  const spb = 60 / bpm;
  const ctx = Tone.getContext();
  clickStart = ctx.currentTime + 0.15;
  nextClick = 0;
  const latency = contextLatency(ctx.rawContext as Parameters<typeof contextLatency>[0]);
  recClicks = make(audibleAtMs(clickStart, ctx.currentTime, performance.now(), latency), bpm);
  recTime = recClicks;
  inputState.rec = "countIn";
  updateRecPosition();
  scheduleClicks(spb);
  recTimer = setInterval(() => {
    scheduleClicks(spb);
    updateRecPosition();
  }, SCHEDULE_MS);
  return clickStart + recClicks.countInBeats * spb;
}

/**
 * DAW-Start während „wartet auf DAW-Start“: Aufnahme beginnt mit dem ersten Tick; gezählt werden die Beats seit dem
 * Start (monoton – Song Position oder Cycle der DAW während der Aufnahme springen nicht zurück).
 */
function beginClockRecording(position = 0): boolean {
  if (inputState.rec !== "waitClock") return false;
  if (inputState.recKind === "melody") return beginClockMelody(position);
  // Raster und Anzeige in der Taktart am Anfügeort; Takte zählen ab dem DAW-Start.
  const meter = project.workMeter;
  recTime = {
    meter,
    beatAt: (ms) => clockElapsedAt(ms),
    position(ms) {
      return positionOfBeat(this.beatAt(ms), meter, 0);
    },
  };
  recClicks = null;
  recEvents = [];
  const held = tracker.current?.chord;
  recInitial = held ? structuredClone(held) : null;
  recInitialNotes = held ? [...inputState.notes] : undefined;
  updateRecPosition();
  recTimer = setInterval(updateRecPosition, SCHEDULE_MS);
  return true;
}

function unlockRecording(): void {
  if (recTimer) clearInterval(recTimer);
  recTimer = null;
  // Bereits vorausgeplante Klicks verwerfen.
  clickSynth?.dispose();
  clickSynth = null;
  recInitial = null;
  recInitialNotes = undefined;
  recTime = null;
  recClicks = null;
  recEvents = [];
  // Melodie-Aufnahme: Begleitung endet, Mitschnitt verworfen (übernommen hat ihn stopMelodyRecording vorher).
  if (inputState.recKind === "melody") {
    // Mithören zuerst beenden: der Stopp der Begleitung schlüge einen gehaltenen Ton sonst neu an
    monitorMelodyOff();
    waitingNotes.clear();
    stopMelodyAccompaniment();
    player.stop();
    cancelLive();
    melodyTake = null;
    melodyRecPunch = null;
    inputState.melodyPunch = null;
    inputState.melodyLive = [];
    leaveMelodyMode();
  }
  inputState.recKind = "chords";
  inputState.rec = "idle";
  inputLock.recording = false;
  project.keyLocked = false;
}

/**
 * ■ Stop: Ereignisse ins Raster, am Timeline-Ende anhängen (ein Verlaufsschritt, ohne Stimmführung; in der
 * Arbeitstonart der Aufnahme).
 */
export function stopRecording(): void {
  if (!inputState.recording) return;
  if (inputState.recKind === "melody") {
    stopMelodyRecording();
    return;
  }
  if (!recTime) {
    // Noch auf den DAW-Start gewartet: nichts aufgenommen.
    unlockRecording();
    showToast(t("toasts.recordingCancelled"));
    return;
  }
  const stopBeat = recTime.beatAt(performance.now());
  const { chords, beats, played } = finishRecording(recEvents, stopBeat, recGrid(inputState.grid, recTime.meter), {
    maxBeats: MAX_BEATS,
    initial: recInitial,
    initialNotes: recInitialNotes,
  });
  // In der festgehaltenen Arbeitstonart erkannt: gilt am Ende inzwischen eine andere (letzter Abschnitt während der
  // Aufnahme gelöscht), bekommt der erste neue Akkord einen Wechsel. Ebenso die Taktart des Rasters: der erste neue
  // Akkord beginnt einen Takt dieser Taktart.
  const key = project.workKey;
  const meter = recTime.meter;
  unlockRecording();
  if (!chords.length) {
    showToast(t("toasts.nothingRecorded"));
    return;
  }
  if (!project.insertMany(chords, beats, "append", false, key, meter, played)) {
    showToast(t("toasts.recordingTooMany", { max: MAX_ITEMS }), "error");
    return;
  }
  showToast(t("toasts.recorded", { count: chords.length }));
}

export function toggleRecording(): void {
  if (inputState.recording) stopRecording();
  else void startRecording();
}

// Melodie-Aufnahme -------------------------------------------------------------------

/** Mitschnitt der laufenden Melodie-Aufnahme (null ohne bzw. beim Warten auf die DAW). */
let melodyTake: MelodyTake | null = null;
/** Einsatz und Ende der laufenden Melodie-Aufnahme. */
let melodyRecPunch: MelodyPunch | null = null;
/** Takt-Abbildung beim Start der Melodie-Aufnahme: Raster, Vorzähler, Metronom und Anzeige am echten Takt. */
let melodyRecBars: Bar[] = [];
/** Auswahl beim Start der Melodie-Aufnahme mit Clock (Einsatz kommt erst mit dem DAW-Start). */
let melodySelection: { start: number; end: number } | null = null;
/** Töne beim Warten auf den DAW-Start; beim Start übernommen, soweit sie nach dem ersten Tick klingen. */
const waitingNotes = new WaitingNotes();

/** Fast gleichzeitig gegriffene Töne (ms): der oberste zählt. */
const MELODY_CHORD_MS = 40;

/** Gewählter Bereich als Beats [start, end); null ohne Auswahl. */
function selectionSpan(): { start: number; end: number } | null {
  const r = project.selectionRange;
  if (!r) return null;
  const starts = startBeats(project.items);
  return { start: starts[r.from], end: starts[r.to] + project.items[r.to].beats };
}

/** Melodie-Eingabe beginnt bzw. endet: gehaltene Töne lösen (Erkennung, Thru auf dem bisherigen Kanal). */
function enterMelodyMode(): void {
  held.releaseAll("midi");
  notesChanged();
  midiOut.releaseRaw();
}

function leaveMelodyMode(): void {
  if (stepTimer) clearTimeout(stepTimer);
  stepTimer = null;
  stepPending = [];
  stepHeld.clear();
  midiOut.releaseRaw();
  monitorMelodyOff();
}

function newTake(bpm: number): MelodyTake {
  return new MelodyTake((MELODY_CHORD_MS / 1000) * (bpm / 60));
}

/**
 * ● Melodie aufnehmen: Vorzähler und Metronom am echten Takt der Folge (die Eins liegt auf dem Taktanfang der
 * Takt-Abbildung, auch bei einem Einsatz mitten im Takt), die vorhandenen Akkorde spielen mit (N.C. stumm). Mit Auswahl
 * Einsatz an ihrem Anfang und Ende an ihrem Ende (endet selbst), ohne Auswahl ab 0 offen bis Stopp. Mit Clock „folgen“:
 * wartet auf den DAW-Start, Einsatz ist die Song Position (die Auswahl begrenzt nur das Ende).
 */
export async function startMelodyRecording(): Promise<void> {
  if (inputState.recording || exportBusy()) return;
  if (inputState.stepOn) setStepEntry(false);
  const selection = selectionSpan();
  if (clockFollowing()) {
    lockForRecording();
    inputState.recKind = "melody";
    melodySelection = selection;
    enterMelodyMode();
    waitingNotes.clear();
    inputState.rec = "waitClock";
    return;
  }
  await Tone.start();
  if (inputState.recording || exportState.rendering) return;
  lockForRecording();
  inputState.recKind = "melody";
  enterMelodyMode();
  const punch = melodyPunch(selection);
  beginMelodyTake(punch, clampBpm(project.bpm, DEFAULT_BPM));
  const beat0 = startRecClock((ms, bpm) => new BarClock(ms, bpm, melodyRecBars, punch.from));
  playUnderMelody(punch.from, punch.end ?? project.length, { at: beat0 });
}

function beginMelodyTake(punch: MelodyPunch, bpm: number): void {
  melodyRecPunch = punch;
  melodyRecBars = $state.snapshot(project.barMap) as Bar[];
  melodyTake = newTake(bpm);
  inputState.melodyPunch = punch;
  inputState.melodyLive = [];
}

/**
 * DAW-Start während der wartenden Melodie-Aufnahme: Einsatz an der Song Position, die Folge spielt ab dort synchron
 * zur DAW mit (Versatz und Nachregelung im clockService). Mit Auswahl wird nur in ihr ersetzt: startet die DAW davor,
 * ist die Strecke bis zum Auswahlanfang Vorlauf (Begleitung und Mithören, ersetzt wird ab dem Auswahlanfang); startet
 * sie am oder hinter dem Auswahlende, endet die Aufnahme ohne Änderung mit einem Hinweis, und der Start gilt als nicht
 * übernommen (false) – die App folgt der DAW danach normal.
 */
function beginClockMelody(position: number): boolean {
  const punch = melodyPunch(melodySelection, position);
  if (punchMissed(punch)) {
    unlockRecording();
    showToast(t("melodyInput.punchMissed"));
    return false;
  }
  const bpm = clockBpm() ?? clampBpm(project.bpm, DEFAULT_BPM);
  beginMelodyTake(punch, bpm);
  const bars = melodyRecBars;
  recTime = {
    meter: barSpanAt(bars, punch.from).meter,
    beatAt: (ms) => clockElapsedAt(ms),
    position(ms) {
      return barPosition(bars, punch.from, this.beatAt(ms));
    },
  };
  recClicks = null;
  // Töne seit dem ersten Tick (die Clock meldet den Start ohne Tempo erst einige Ticks danach)
  const take = melodyTake!;
  waitingNotes.replay(take, clockElapsedOf);
  const held = take.live().at(-1);
  if (take.sounding !== null && held) followMonitor(take.sounding, held.velocity);
  refreshLive();
  updateRecPosition();
  recTimer = setInterval(updateRecPosition, SCHEDULE_MS);
  startMelodyAccompaniment(punch.from, punch.end ?? project.length);
  return true;
}

/** Anzeige der laufenden Aufnahme höchstens alle LIVE_MS neu (entlastet den Hauptthread). */
const LIVE_MS = 50;
const liveThrottle = new Throttle(LIVE_MS);
let liveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Bisherige Töne für die Anzeige (absolut; ein klingender bis jetzt) – gedrosselt: innerhalb von LIVE_MS nach der
 * letzten Aktualisierung plant sie ein Zeitgeber, der den dann aktuellen Stand schreibt (der letzte Stand erscheint).
 */
function refreshLive(): void {
  if (liveTimer) return;
  const wait = liveThrottle.delay(performance.now());
  if (wait > 0) {
    liveTimer = setTimeout(() => {
      liveTimer = null;
      writeLive();
    }, wait);
    return;
  }
  writeLive();
}

function writeLive(): void {
  if (!melodyTake || !melodyRecPunch || !recTime) return;
  const now = performance.now();
  liveThrottle.mark(now);
  const beat = recTime.beatAt(now);
  const from = melodyRecPunch.from;
  // erst ab dem Beginn des Ersetzens (nach einem Vorlauf mit Clock der Auswahlanfang)
  const replaceFrom = punchStart(melodyRecPunch);
  inputState.melodyLive = melodyTake.live().flatMap((n) => {
    const start = Math.max(replaceFrom, from + Math.max(0, n.start));
    const end = from + (n.end ?? beat);
    return end > replaceFrom ? [{ start, beats: Math.max(0, end - start), pitch: n.pitch, velocity: n.velocity }] : [];
  });
}

function cancelLive(): void {
  if (liveTimer) clearTimeout(liveTimer);
  liveTimer = null;
  liveThrottle.reset();
}

/** Je Takt-Tick: Anzeige des klingenden Tons; mit Punch-Ende stoppt die Aufnahme dort selbst. */
function melodyTick(beat: number): void {
  if (!melodyRecPunch) return;
  if (melodyTake?.sounding !== null && melodyTake?.sounding !== undefined) refreshLive();
  if (punchReached(melodyRecPunch, beat)) stopMelodyRecording();
}

/**
 * Meldung an den Grenzen: zu viele Noten bzw. zu viele Elemente (N.C.-Plätze hinter dem Ende der Folge); applied = ein
 * Teil wurde übernommen (count Noten).
 */
function limitToast(cut: "items" | "notes", applied: boolean, count: number): void {
  if (cut === "notes") {
    showToast(applied ? t("melodyInput.cutNotes", { max: MAX_NOTES, count }) : t("melodyInput.tooManyNotes", { max: MAX_NOTES }), "error");
  } else {
    showToast(applied ? t("melodyInput.cutItems", { max: MAX_ITEMS, count }) : t("melodyInput.tooManyItems", { max: MAX_ITEMS }), "error");
  }
}

/**
 * ■ Stop der Melodie-Aufnahme: Töne ins Raster, ersetzt die Melodie vom Einsatz bis zum Ende (ein Verlaufsschritt).
 * An den Grenzen (Noten, Elemente) wird so viel wie möglich übernommen, die Meldung nennt die Ursache.
 */
function stopMelodyRecording(): void {
  if (!recTime || !melodyTake || !melodyRecPunch) {
    // Noch auf den DAW-Start gewartet: nichts aufgenommen.
    unlockRecording();
    showToast(t("toasts.recordingCancelled"));
    return;
  }
  const stopBeat = recTime.beatAt(performance.now());
  const result = finishMelody(melodyTake.notes(stopBeat), stopBeat, { choice: inputState.melodyGrid, bars: melodyRecBars }, melodyRecPunch);
  unlockRecording();
  if (!result) {
    showToast(t("toasts.nothingRecorded"));
    return;
  }
  const r = project.replaceMelodyClamped(result.start, result.end, result.notes);
  if (r.cut) {
    limitToast(r.cut, r.applied, r.notes);
    return;
  }
  showToast(t("melodyInput.recorded", { count: r.notes }));
}

export function toggleMelodyRecording(): void {
  if (inputState.recording) stopRecording();
  else void startMelodyRecording();
}

/**
 * ● in der Transportzeile und Controller-Aktion „Aufnahme“: eine laufende Aufnahme stoppen, sonst die gewählte Art
 * (Umschalter Akkorde | Melodie) starten – derselbe Weg mit denselben Sperren.
 */
export function toggleRecordOf(kind: RecordKind): void {
  const action = recordAction(kind, inputState.recording);
  if (action === "stop") stopRecording();
  else if (action === "chords") void startRecording();
  else void startMelodyRecording();
}

export function setMelodyGrid(grid: MelodyGridChoice): void {
  inputState.melodyGrid = grid;
}

/** Mithören folgt dem klingenden Ton (null: Stille); ohne Schalter nichts. */
function followMonitor(pitch: number | null, velocity: number): void {
  if (!inputState.monitor) return;
  if (pitch === null) monitorMelodyOff();
  else monitorMelodyOn(pitch, velocity);
}

/** Melodie-Ton an (Aufnahme bzw. Schritt-Eingabe); ms = Zeitstempel der MIDI-Nachricht (performance.now()). */
function melodyNoteOn(pitch: number, velocity: number, ms: number): void {
  inputState.active = true;
  if (inputState.recKind === "melody" && inputState.recording) {
    if (!recTime || !melodyTake) {
      // wartet auf den DAW-Start: merken, beim Start übernommen
      if (inputState.rec === "waitClock") waitingNotes.on(pitch, velocity, ms);
      return;
    }
    melodyTake.noteOn(recTime.beatAt(ms), pitch, velocity);
    // einstimmig wie der Mitschnitt: ein gleichzeitig gegriffener tieferer Ton klingt nicht
    followMonitor(melodyTake.sounding, velocity);
    refreshLive();
    return;
  }
  if (inputState.stepOn) {
    stepHeld.add(pitch);
    queueStep(pitch, velocity, ms);
  }
}

function melodyNoteOff(pitch: number, ms: number): void {
  if (inputState.recKind === "melody" && inputState.rec === "waitClock") {
    waitingNotes.off(pitch, ms);
    return;
  }
  if (inputState.recKind === "melody" && recTime && melodyTake) {
    melodyTake.noteOff(recTime.beatAt(ms), pitch);
    followMonitor(melodyTake.sounding, 0);
    refreshLive();
    return;
  }
  if (inputState.stepOn) {
    stepHeld.delete(pitch);
    monitorMelodyOff(pitch);
  }
}

// Schritt-Eingabe ------------------------------------------------------------------------

/** Gesetzte Schritte seit dem letzten Setzen der Marke (für den Rückschritt). */
let stepHistory: Step[] = [];
/** Verlaufsrevision nach dem letzten eigenen Schritt (fremde Änderungen verwerfen die Schritte). */
let stepRevision = 0;
/** Fast gleichzeitig angeschlagene Tasten (der oberste Ton zählt) und der Zeitstempel der ersten. */
let stepPending: { pitch: number; velocity: number }[] = [];
let stepPendingAt = 0;
/** Gehaltene Tasten der Schritt-Eingabe (Mithören bis zum Loslassen). */
const stepHeld = new Set<number>();
let stepTimer: ReturnType<typeof setTimeout> | null = null;
const STEP_CHORD_MS = 30;

/** Zustand für die reinen Funktionen (Marke, Schritte, Revision). */
function stepStateNow(): StepState {
  return { cursor: inputState.stepCursor, steps: stepHistory, revision: stepRevision };
}

/** Schalter „Schritt-Eingabe“: Marke am Anfang der Auswahl bzw. am Ende der Melodie. Nicht während der Aufnahme. */
export function setStepEntry(on: boolean): void {
  if (on === inputState.stepOn) return;
  if (on && inputState.recording) {
    showToast(t("common.notWhileRecording"), "error");
    return;
  }
  if (on) {
    inputState.stepCursor = defaultCursor(project.melody, selectionSpan()?.start ?? null);
    stepHistory = [];
    stepRevision = project.historyRevision;
    enterMelodyMode();
    inputState.stepOn = true;
    // Klick auf den Schalter: Audio freigeben (Mithören, Vorhören des gesetzten Tons)
    void Tone.start();
  } else {
    inputState.stepOn = false;
    leaveMelodyMode();
  }
}

/** Marke setzen (Klick in die Melodiespur); der Rückschritt beginnt dort neu. */
export function setStepCursor(beat: number): void {
  inputState.stepCursor = snapCursor(beat);
  stepHistory = [];
}

export function setStepLength(length: StepLength): void {
  inputState.stepLength = length;
}

export function setStepDotted(dotted: boolean): void {
  inputState.stepDotted = dotted;
}

/** Länge eines Schritts (gewählter Notenwert, ggf. punktiert – nicht bei 16teln). */
export function stepLengthBeats(): number {
  return stepBeats(inputState.stepLength, inputState.stepDotted);
}

/** Taste der Schritt-Eingabe; Tasten innerhalb STEP_CHORD_MS (nach Zeitstempel) bilden einen Griff. */
function queueStep(pitch: number, velocity: number, ms: number): void {
  if (stepPending.length && ms - stepPendingAt > STEP_CHORD_MS) flushStep();
  if (!stepPending.length) stepPendingAt = ms;
  stepPending.push({ pitch, velocity });
  stepTimer ??= setTimeout(flushStep, STEP_CHORD_MS);
}

function flushStep(): void {
  if (stepTimer) clearTimeout(stepTimer);
  stepTimer = null;
  const top = topNote(stepPending);
  stepPending = [];
  if (top && inputState.stepOn && writeStepAt(top)) soundStep(top);
}

/**
 * Der gesetzte Ton klingt: mit Mithören, solange die Taste gehalten ist, im Melodieklang; sonst (Mithören aus bzw.
 * schon losgelassen) als kurzes Vorhören.
 */
function soundStep(note: { pitch: number; velocity: number }): void {
  if (inputState.monitor && stepHeld.has(note.pitch)) monitorMelodyOn(note.pitch, note.velocity);
  else previewMelodyNote(note.pitch);
}

/**
 * Note bzw. Pause (null) an der Marke; die Marke rückt weiter (ein Verlaufsschritt je Schritt). An den Grenzen so viel
 * wie möglich, mit Meldung. Rückgabe: geschrieben.
 */
function writeStepAt(note: { pitch: number; velocity: number } | null): boolean {
  if (exportBusy()) return false;
  const beats = stepLengthBeats();
  const start = inputState.stepCursor;
  const before = project.historyRevision;
  const r = project.replaceMelodyClamped(start, start + beats, note ? [{ start, beats, ...note }] : []);
  if (r.cut) limitToast(r.cut, r.applied, r.notes);
  if (!r.applied) return false;
  const next = advance(stepStateNow(), beats, !note, before, project.historyRevision);
  stepHistory = next.steps;
  stepRevision = next.revision;
  inputState.stepCursor = next.cursor;
  return true;
}

/** Knopf bzw. Taste „Pause“: überschreibt unter der Marke und rückt weiter. */
export function stepRest(): void {
  if (inputState.stepOn) writeStepAt(null);
}

/**
 * Knopf bzw. Backspace „Rückschritt“: den letzten eigenen Schritt per Rückgängig zurücknehmen (Note bzw. Pause samt
 * angelegten N.C.-Plätzen), Marke an seinen Anfang. Hat sich der Verlauf inzwischen anders geändert (⌘Z, Laden, andere
 * Aktion), geht nur die Marke zurück, gelöscht wird nichts.
 */
export function stepBack(): void {
  if (!inputState.stepOn || exportBusy()) return;
  const r = back(stepStateNow(), project.historyRevision);
  if (r.undo) project.undo();
  stepHistory = r.state.steps;
  stepRevision = project.historyRevision;
  inputState.stepCursor = r.state.cursor;
}

/** Schalter „Mithören“ (gespeichert); aus beendet einen klingenden Ton. */
export function setMonitor(on: boolean): void {
  inputState.monitor = on;
  if (!on) monitorMelodyOff();
  saveSettings();
}

// Vor dem WAV-Export synchron lösen, solange der Kontext online ist: Note-Offs gehen an Browser-Klang und MIDI-Out
// (ein erst danach gelöster Trigger hinterließe in der DAW einen hängenden Ton). Zuerst die Trigger (Pattern-Trigger
// planen ihr Loslassen), dann das Pattern verwerfen – dessen klingende Töne beendet der folgende Player-Stopp.
setBeforeRenderHook(() => {
  releaseTriggers(true);
  resetPad();
  // mitgehörter Ton der Melodie-Eingabe (Export, Druck, Beenden)
  monitorMelodyOff();
});

setClockHooks({
  dawStart: (position) => beginClockRecording(position),
  dawStop: () => {
    if (inputState.rec === "recording" || inputState.rec === "countIn") {
      if (recClicks === null) stopRecording();
    }
  },
  changed: saveController,
});

// Controller-Dialog, Palette, Zirkel -------------------------------------------------

/** Lernen starten (Feld, Regler, Zonen-Start oder „Auf Pad legen“); gesperrt während der Aufnahme. */
export function startControllerLearn(request: LearnRequest): void {
  if (inputState.recording) {
    showToast(t("common.notWhileRecording"), "error");
    return;
  }
  if (midiState.status !== "ready") {
    showHint(isDesktop() ? t("toasts.midiUnavailable") : t("toasts.midiNotConnected", { connect: t("header.connectMidi") }));
  }
  controllerState.picking = null;
  resolver.learn(request);
  controllerState.learning = resolver.learning;
}

export function cancelControllerLearn(): void {
  resolver.learn(null);
  controllerState.learning = null;
}

export function openControllerDialog(): void {
  if (inputState.recording) return;
  controllerState.picking = null;
  ui.controllerOpen = true;
}

/** Dialog schließen; ein laufendes Lernen endet. */
export function closeControllerDialog(): void {
  cancelControllerLearn();
  ui.controllerOpen = false;
}

export function clearControllerSlot(ref: SlotRef): void {
  setMap(clearSlot(controllerState.map, ref));
}

export function setControllerAction(bank: Bank, index: number, action: ControllerAction | null): void {
  setMap(setFieldTarget(controllerState.map, { bank, index }, action ? { kind: "action", action } : null));
}

/** Stufe ↔ fest. */
export function toggleFieldKind(bank: Bank, index: number): void {
  const target = targetOf({ kind: "field", bank, index });
  if (!target) return;
  setMap(setFieldTarget(controllerState.map, { bank, index }, toggleTargetKind(target, project.workKey)));
}

export function setControllerKnob(index: number, target: KnobTarget | null): void {
  setMap(setKnobTarget(controllerState.map, index, target));
}

export function setControllerZone(patch: Partial<ChordZone>): void {
  // Gehaltene Zonen-Akkorde lösen der ControllerResolver per Note-Off weiterhin.
  setMap(setZone(controllerState.map, patch));
}

/** „Akkord wählen“: Dialog weg, der nächste Klick auf einen Akkord (Palette, Zirkel, Vorschläge, Timeline) zählt. */
export function startChordPick(bank: Bank, index: number): void {
  cancelControllerLearn();
  controllerState.picking = { bank, index };
  ui.controllerOpen = false;
}

export function cancelChordPick(): void {
  if (!controllerState.picking) return;
  controllerState.picking = null;
  ui.controllerOpen = true;
}

/** Zeitpunkt der letzten Übernahme per „Akkord wählen“ (Rest eines Doppelklicks verschlucken). */
let offeredAt = -Infinity;
const OFFER_SWALLOW_MS = 600;

/**
 * Klick, Doppelklick oder Enter auf einen Akkord: Wartet „Akkord wählen“, wird er auf das Feld gelegt (Standard
 * „Stufe“, sonst „fest“) und der Dialog kehrt zurück – true, dann übernimmt der Aufrufer die Eingabe nicht (kein
 * Vorhören, kein Einfügen). Der Rest eines Doppelklicks (zweiter Klick, dblclick) wird ebenfalls verschluckt.
 */
export function offerChord(chord: Chord): boolean {
  const pick = controllerState.picking;
  if (!pick) return performance.now() - offeredAt < OFFER_SWALLOW_MS;
  offeredAt = performance.now();
  const snap = $state.snapshot(chord) as Chord;
  setMap(setFieldTarget(controllerState.map, pick, chordTarget(snap, project.workKey)));
  controllerState.picking = null;
  showToast(t("toasts.padAssigned", { pad: padNumber(pick.bank, pick.index), chord: shownSymbol(snap) }));
  ui.controllerOpen = true;
  return true;
}

/** Kontextmenü „Auf Pad legen …“: der nächste Pad-Anschlag übernimmt den Akkord. */
export function assignChordToPad(chord: Chord): void {
  const snap = $state.snapshot(chord) as Chord;
  startControllerLearn({ kind: "assign", target: chordTarget(snap, project.workKey) });
  if (!controllerState.learning) return;
  // Hinweis auch bei ausgeblendeter Leiste.
  inputState.active = true;
  showToast(t("toasts.hitPadFor", { chord: shownSymbol(snap), hint: t("input.assignHint") }));
}

/** Pad-Kürzel („P1“ …) der Felder mit diesem Akkord in der aktuellen Tonart. */
export function padLabels(chord: Chord): string[] {
  return padsForChord(controllerState.map, chord, project.workKey).map((n) => t("controller.dialog.padShort", { n }));
}

/** Kontextmenü „Pad-Belegung entfernen“: Ziel der Felder mit diesem Akkord leeren (die gelernte Quelle bleibt). */
export function removePadsFor(chord: Chord): void {
  let map = controllerState.map;
  for (const label of padLabels(chord)) {
    const n = Number(label.slice(1));
    const bank: Bank = n > 8 ? "B" : "A";
    map = setFieldTarget(map, { bank, index: (n - 1) % 8 }, null);
  }
  setMap(map);
}

/**
 * Export als `.controller.json`: standardmäßig ohne Portnamen (gilt auf jedem Rechner für jeden Eingang);
 * `keepPorts` behält sie (mehrere Geräte senden dieselben Nachrichten).
 */
export function exportController(keepPorts = false): void {
  const blob = new Blob([exportControllerMap(controllerState.map, { keepPorts })], { type: "application/json" });
  downloadBlob(blob, `${t("controller.fileName")}${CONTROLLER_FILE_EXTENSION}`);
}

/**
 * Import einer `.controller.json` (Version 1 mit Port-IDs: IDs über die verbundenen Eingänge, sonst „alle“);
 * ungültig → Hinweis, alte Belegung bleibt. Unbekannte Portnamen werden gemeldet, die Belegung gilt trotzdem.
 */
export function importController(text: string): boolean {
  const names = new Map(inputState.inputs.map((p) => [p.id, p.name]));
  const r = parseControllerMap(text, { portName: (id) => names.get(id) });
  if (!r.map) {
    showToast(controllerErrorText(fmt(), r.error), "error");
    return false;
  }
  releaseTriggers(false);
  cancelControllerLearn();
  setMap(r.map);
  const unknown = unknownPorts(r.map, inputState.inputs.map((p) => p.name));
  if (unknown.length) {
    showToast(t("toasts.controllerLoadedMissing", { names: unknown.join(", ") }));
  } else showToast(t("toasts.controllerLoaded"));
  return true;
}

export async function clearController(): Promise<void> {
  if (!(await ask(t("confirm.clearMapping")))) return;
  releaseTriggers(false);
  cancelControllerLearn();
  setMap(emptyControllerMap());
}

export { setClockMode, setClockSource };

// Start: Clock-Einstellung übernehmen, einmalige Migration speichern.
setClockSource(loaded.live.clock.source, false);
setClockMode(loaded.live.clock.mode, false);
if (loaded.error) {
  // Vor dem ersten Speichern sichern (wie der defekte Autosave), damit nichts unwiederbringlich verloren geht.
  const backup = brokenBackup(readStorage(CONTROLLER_STORAGE_KEY), loaded);
  try {
    if (backup) localStorage.setItem(CONTROLLER_BACKUP_KEY, backup);
  } catch {
    // Speicher nicht verfügbar
  }
  showToast(t("toasts.controllerBroken", { error: storedControllerErrorText(fmt(), loaded.error) }), "error");
}
// Der alte Übernehmen-Schalter bzw. eine Belegung der Version 1 (Port-IDs) wird erst mit den Portnamen beim Verbinden
// gespeichert (finishPortMigration); bis dahin bleiben `learned` und der alte Speicher erhalten.
if (loaded.migrated && !pendingPortMigration) {
  saveController();
  // `learned` aus den Eingabe-Einstellungen entfernen (saveSettings schreibt ihn nicht mehr).
  saveSettings();
}

// Tonartwechsel der Arbeitstonart (am Modulende: alle Zustände sind deklariert). Nur bei geändertem Paar Grundton/Skala
// zurücksetzen – auch wenn die Bezugsstelle in einen Abschnitt mit anderer Tonart wechselt.
let trackedKey: string | null = null;
let trackedChain: string | null = null;
$effect.root(() => {
  // Laden eines Projekts bzw. Umstellen der Darstellung: die Live-Führung beginnt neu.
  $effect(() => {
    const step = liveChainStep(trackedChain, project.loadCount, project.legacyVoicing);
    trackedChain = step.tracked;
    if (step.reset) {
      lastKeyChord = null;
      lastKeyNotes = [];
    }
  });
  $effect(() => {
    // Arbeitstonart: während der Aufnahme fest (Tonart am Anfügeort); dann nie zurücksetzen.
    const step = trackerKeyStep(trackedKey, project.workKey, untrack(() => inputState.recording));
    trackedKey = step.tracked;
    if (step.reset) untrack(resetTracker);
  });
  // Export: Trigger und Pattern lösen. Regulär schon vor dem Rendern (setBeforeRenderHook, Kontext noch online); hier
  // nur als Absicherung (der globale Kontext ist dann offline; klingende Töne beendet der Player-Stopp).
  $effect(() => {
    if (!exportState.rendering) return;
    untrack(() => {
      resetPad();
      releaseTriggers(true);
    });
  });
});

// Browser-Prüfung: im Dev-Server global erreichbar.
if (import.meta.env.DEV && typeof window !== "undefined") {
  Object.assign(window, {
    simulateMidiIn, inputState, controllerState, clockState,
    // Melodie-Eingabe ohne Knöpfe: Aufnahme, Schritt-Eingabe
    melodyInput: { startMelodyRecording, stopRecording, setStepEntry, setStepCursor, setStepLength, setStepDotted, stepRest, stepBack },
  });
}
