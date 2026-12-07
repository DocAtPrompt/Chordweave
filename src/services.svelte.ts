import { untrack } from "svelte";
import * as Tone from "tone";
import { FALLBACK_INSTRUMENT, createInstrument, instrumentInfo } from "./audio/instruments";
import { OutputChain, PartBus } from "./audio/output";
import { PreviewChannel } from "./audio/previewChannel";
import { RESTRIKE_DELAY, releaseAfter } from "./audio/restrike";
import { SinkRouter } from "./audio/router";
import type { InstrumentSink } from "./audio/sink";
import { SynthSink } from "./audio/synth";
import { downloadBlob } from "./export/download";
import { exportFileName } from "./export/fileName";
import { keyAtBeat, keyChangesInRange } from "./export/keys";
import { meterAtBeat, timeSigsInRange } from "./export/meters";
import type { Meter } from "./meter";
import { buildMidiFile } from "./export/midiFile";
import { renderWav } from "./export/wav";
import type { BitDepth } from "./export/wavEncode";
import { MidiOutSink, type MidiStatus, type PortInfo } from "./midi/midiOut";
import { STRUM_MS, renderEvents } from "./pattern/render";
import { Autosave, browserStore } from "./persistence/autosave";
import { contentHash } from "./persistence/contentHash";
import { openProjectFile, saveProjectFile, type FileRef, type OpenedFile } from "./persistence/fileAccess";
import { ask } from "./platform/ask";
import { parseProject, serializeProject, type ProjectData } from "./persistence/projectFile";
import { DEFAULT_BPM, ProjectStore, clampBpm, project, type PreviewItems, type PreviewPlace } from "./store/project.svelte";
import { insertItems, itemsInRange, totalBeats, withMeters, type TimelineItem } from "./store/progression";
import { voiceChord, type Chord, type Key } from "./theory";
import { buildEvents, melodyEvents, type NoteEvent } from "./transport/events";
import type { PlayPart } from "./transport/parts";
import { DEFAULT_MELODY_SOUND, DEFAULT_MELODY_VOLUME, distributeNotes, soundingMelody } from "./store/melody";
import { pausePosition, resumePosition } from "./transport/pause";
import { Player, type PlayOptions } from "./transport/player.svelte";
import { dynKey } from "./i18n/fmt";
import { projectErrorText } from "./i18n/format/validation";
import { fmt, t } from "./i18n/locale.svelte";
import { showToast } from "./ui/toast.svelte";

// Klang ---------------------------------------------------------------------

const output = new OutputChain();
/** Zuletzt genutzte Sample-Instrumente bleiben erhalten (LRU, Reihenfolge der Map), damit ein erneuter Wechsel sofort klappt. */
const sampleSinks = new Map<string, InstrumentSink>();
const MAX_CACHED_SAMPLES = 3;
const pendingSamples = new Map<string, Promise<InstrumentSink>>();
const router = new SinkRouter(new SynthSink(FALLBACK_INSTRUMENT, output.input), (s) =>
  [...sampleSinks.values()].includes(s),
);
/**
 * Melodie: eigener Klang (eigene Instanz, auch bei gleichem Instrument wie die Akkorde – Stopp und Stumm-Schalter
 * treffen nur ihn) mit eigenem Pegel vor der gemeinsamen Ausgangskette (Hall, Master).
 */
const melodyBus = new PartBus(output.input, DEFAULT_MELODY_VOLUME);
const MELODY_FALLBACK = "lead";
const melodyRouter = new SinkRouter(new SynthSink(MELODY_FALLBACK, melodyBus.input));
export const midiOut = new MidiOutSink();
/**
 * Gehaltene Live-Töne (Liegeakkorde von Computer-Tastatur, Zone, Pads) mit Velocity. Der Stopp bzw. Neustart der
 * Wiedergabe (allOff, z. B. bei jedem Clock-Start/-Sprung) darf sie nicht beenden: MIDI-Out führt sie getrennt
 * (liveOn/liveOff, allOff lässt sie klingen); die Browser-Klangerzeuger führen Stimmen nur je Tonhöhe, nicht je
 * Quelle – sie getrennt zu führen hieße Synth, Samples und Router umzubauen. Dort werden die Töne nach dem Stopp
 * neu angeschlagen (kurz nach dem Lösen, das allOff zur Kontextzeit plant).
 */
const liveHeld = new Map<number, { velocity: number; at: number }>();

function restrikeLive(): void {
  if (exportState.rendering || !liveHeld.size) return;
  const t = Tone.now() + RESTRIKE_DELAY;
  for (const [m, held] of liveHeld) {
    router.noteOn(m, held.velocity, t);
    // Zeit des Neu-Anschlags: ein Loslassen kurz danach löst erst dahinter (sonst hinge der Ton)
    held.at = t;
  }
}

/**
 * Mithören der Melodie-Eingabe: der gespielte Ton im Browser-Melodieklang, einstimmig (ein neuer Ton beendet den
 * vorigen), nicht auf MIDI-Out (dafür gibt es Thru). Stumm mit „Ton aus“ (der Router ist dann stumm).
 */
let monitorNote: { pitch: number; velocity: number; at: number } | null = null;

function restrikeMonitor(): void {
  if (exportState.rendering || !monitorNote) return;
  const t = Tone.now() + RESTRIKE_DELAY;
  melodyRouter.noteOn(monitorNote.pitch, monitorNote.velocity / 127, t);
  monitorNote.at = t;
}

/** Weitere Neuanschläge nach dem allOff der Wiedergabe (Pattern-Schalter, registriert von padService). */
const afterAllOffHooks: (() => void)[] = [];
export function onAfterAllOff(fn: () => void): void {
  afterAllOffHooks.push(fn);
}

/**
 * Stumm-Schalter „Melodie“ bzw. „Akkorde“: gelten für die Wiedergabe der Timeline (auch per Clock) an Browser-Klang und
 * MIDI-Out, nicht für Player-Vorschauen (Vorlagen, Neu führen …) – die spielen, was sie zeigen.
 */
function partMuted(part: PlayPart): boolean {
  if (templatePreview.id) return false;
  return part === "melody" ? project.melodyMuted : project.chordsMuted;
}

export const player = new Player(
  [router, midiOut],
  {
    afterAllOff: () => {
      restrikeLive();
      restrikeMonitor();
      for (const fn of afterAllOffHooks) fn();
    },
  },
  [melodyRouter, midiOut.melody],
  partMuted,
);

export const sound = $state({
  /** Tatsächlich spielendes Instrument (project.soundId ist der Wunsch). */
  active: FALLBACK_INSTRUMENT as string,
  loading: null as string | null,
  progress: 0,
  loaded: [] as string[],
  muted: false,
  /** Master-Lautstärke 0–1 (Controller-Regler; 0,5 = Grundpegel, nicht gespeichert). */
  level: 0.5,
});

export const exportState = $state({
  /** Während des WAV-Renderings ist der globale Tone-Kontext offline: keine Wiedergabe, kein Laden. */
  rendering: false,
});

/** true, wenn gerade exportiert wird; meldet es optional dem Nutzer. */
export function exportBusy(notify = true): boolean {
  if (!exportState.rendering) return false;
  if (notify) showToast(t("toasts.exportBusy"), "error");
  return true;
}

/** Sperre während der Echtzeit-Aufnahme (gesetzt von inputService): keine Wiedergabe, kein Vorhören. */
export const inputLock = $state({ recording: false });

/** true während der Aufnahme; meldet es optional dem Nutzer. */
export function recordingBusy(notify = true): boolean {
  if (!inputLock.recording) return false;
  if (notify) showToast(t("common.notWhileRecording"), "error");
  return true;
}

/** Lädt ein Sample-Instrument höchstens einmal, auch bei gleichzeitigen Anfragen. */
function loadSample(id: string): Promise<InstrumentSink> {
  let pending = pendingSamples.get(id);
  if (!pending) {
    pending = createInstrument(id, output, (f) => {
      if (sound.loading === id) sound.progress = f;
    }).then(
      (sink) => {
        pendingSamples.delete(id);
        cacheSample(id, sink);
        return sink;
      },
      (err: unknown) => {
        pendingSamples.delete(id);
        throw err;
      },
    );
    pendingSamples.set(id, pending);
  }
  return pending;
}

/** Legt ein Sample-Instrument als zuletzt genutzt ab und verdrängt die ältesten über der Grenze. */
function cacheSample(id: string, sink: InstrumentSink): void {
  sampleSinks.delete(id);
  sampleSinks.set(id, sink);
  if (!sound.loaded.includes(id)) sound.loaded.push(id);
  for (const [oldId, old] of sampleSinks) {
    if (sampleSinks.size <= MAX_CACHED_SAMPLES) break;
    sampleSinks.delete(oldId);
    sound.loaded = sound.loaded.filter((x) => x !== oldId);
    // Das gerade spielende Instrument entsorgt der Router beim nächsten Wechsel (nicht mehr im Cache).
    if (old !== router.active) old.dispose();
  }
}

/** Nur die jeweils letzte Anfrage darf Ladeanzeige und aktiven Sound ändern. */
let selectSeq = 0;

/**
 * Ergebnis eines Soundwechsels: ok, failed (vorheriger Sound bleibt, project.soundId zeigt ihn),
 * superseded (spätere Anfrage kam dazwischen), busy (Export läuft).
 */
export type SelectSoundResult = "ok" | "failed" | "superseded" | "busy";

/** Wechselt den Sound; Samples werden erst nach erfolgreichem Laden aktiv. */
export async function selectSound(id: string): Promise<SelectSoundResult> {
  if (exportBusy()) return "busy";
  const seq = ++selectSeq;
  project.soundId = id;
  const info = instrumentInfo(id);
  const cached = sampleSinks.get(id);
  if (id === sound.active || !info || cached) {
    sound.loading = null;
    if (!info) {
      project.soundId = sound.active;
      return "failed";
    }
    if (cached) {
      cacheSample(id, cached);
      router.set(cached);
      sound.active = id;
    }
    return "ok";
  }
  sound.loading = id;
  sound.progress = 0;
  try {
    const sink = info.kind === "sample" ? await loadSample(id) : await createInstrument(id, output);
    if (seq !== selectSeq || project.soundId !== id) {
      if (info.kind !== "sample") sink.dispose();
      return "superseded";
    }
    router.set(sink);
    sound.active = id;
    return "ok";
  } catch (err) {
    console.error(err);
    if (seq !== selectSeq) return "superseded";
    showToast(t("toasts.soundUnavailable"), "error");
    if (project.soundId !== id) return "superseded";
    project.soundId = sound.active;
    return "failed";
  } finally {
    if (seq === selectSeq) sound.loading = null;
  }
}

/** Master-Lautstärke des Browser-Sounds (Controller-Regler). */
export function setMasterLevel(level: number): void {
  sound.level = Math.min(1, Math.max(0, level));
  output.setLevel(sound.level);
}

// Melodieklang ---------------------------------------------------------------------------------------------------

export const melodySound = $state({
  /** Tatsächlich spielendes Instrument der Melodie (project.melodySoundId ist der Wunsch). */
  active: MELODY_FALLBACK as string,
  loading: null as string | null,
  progress: 0,
});

let melodySeq = 0;

/**
 * Wechselt den Melodieklang (eigene Instanz, unabhängig vom Akkordklang); Samples werden erst nach erfolgreichem Laden
 * aktiv, sonst bleibt der vorige (Hinweis). Ergebnis wie `selectSound`.
 */
export async function selectMelodySound(id: string): Promise<SelectSoundResult> {
  if (exportBusy()) return "busy";
  const seq = ++melodySeq;
  project.melodySoundId = id;
  const info = instrumentInfo(id);
  if (!info || id === melodySound.active) {
    melodySound.loading = null;
    if (!info) project.melodySoundId = melodySound.active;
    return info ? "ok" : "failed";
  }
  melodySound.loading = id;
  melodySound.progress = 0;
  try {
    const sink = await createInstrument(id, melodyBus, (f) => {
      if (melodySound.loading === id) melodySound.progress = f;
    });
    if (seq !== melodySeq || project.melodySoundId !== id) {
      sink.dispose();
      return "superseded";
    }
    // Export dazwischen (der Klang wechselt während des Renderns nicht): wieder der spielende Klang (wie bei einem
    // Fehlschlag in `selectSound`).
    if (exportState.rendering) {
      sink.dispose();
      project.melodySoundId = melodySound.active;
      return "busy";
    }
    melodyRouter.set(sink);
    melodySound.active = id;
    return "ok";
  } catch (err) {
    console.error(err);
    if (seq !== melodySeq) return "superseded";
    showToast(t("toasts.soundUnavailable"), "error");
    if (project.melodySoundId !== id) return "superseded";
    project.melodySoundId = melodySound.active;
    return "failed";
  } finally {
    if (seq === melodySeq) melodySound.loading = null;
  }
}

/** Melodie-Lautstärke 0–1 (0,5 = Grundpegel; im Projekt gespeichert, ohne Verlauf; wirkt sofort und im WAV). */
export function setMelodyVolume(level: number): void {
  project.melodyVolume = Math.min(1, Math.max(0, Number.isFinite(level) ? level : DEFAULT_MELODY_VOLUME));
  melodyBus.setLevel(project.melodyVolume);
}

/** Stumm-Schalter Melodie (Wiedergabe, WAV, MIDI-Out; im Projekt gespeichert, ohne Verlauf). */
export function setMelodyMuted(muted: boolean): void {
  project.melodyMuted = muted;
  if (muted && timelinePlaying()) player.silence("melody");
}

/** Stumm-Schalter Akkorde – nur die Melodie hören (Wiedergabe, WAV, MIDI-Out). */
export function setChordsMuted(muted: boolean): void {
  project.chordsMuted = muted;
  if (muted && timelinePlaying()) player.silence("chords");
}

/** Blockakkorde als Strum (Gitarren-Sounds) – wie bei der Wiedergabe. */
export function strumBlocks(): boolean | undefined {
  return instrumentInfo(sound.active)?.strum;
}

export function setAudioMuted(muted: boolean): void {
  sound.muted = muted;
  router.muted = muted;
  melodyRouter.muted = muted;
}

// MIDI ----------------------------------------------------------------------

export const midiState = $state({
  status: "idle" as MidiStatus | "idle",
  ports: [] as PortInfo[],
  portId: "",
  channel: 1,
  melodyChannel: 2,
});

/** Verbindet den Ausgang mit einer bereits erteilten Freigabe (gemeinsam mit dem Eingang, siehe inputService). */
export function attachMidiOut(access: MIDIAccess): void {
  midiOut.attach(access, () => {
    midiState.ports = midiOut.outputs();
    // Gewählter Port getrennt: Auswahl zurücksetzen, Oberfläche zeigt „MIDI aus“.
    if (midiState.portId && midiOut.selectedId === null) midiState.portId = "";
  });
  midiState.ports = midiOut.outputs();
}

export function selectMidiPort(id: string): void {
  midiState.portId = id;
  midiOut.select(id || null);
}

export function setMidiChannel(ch: number): void {
  // Nur die Töne der Akkorde (Wiedergabe, Live) enden auf dem alten Kanal – die Melodie klingt weiter, auch auf
  // demselben Kanal (Buchführung je Teil).
  midiOut.changeChannel("chords", ch);
  // Thru-Töne auf dem alten Kanal lösen, sonst trifft ihr Note-Off den neuen Kanal.
  midiOut.releaseRaw();
  midiState.channel = ch;
}

/**
 * MIDI-Kanal der Melodie (gleicher Kanal wie die Akkorde erlaubt): nur die Melodie-Töne auf dem alten Kanal beenden
 * (Buchführung je Teil), Thru-Töne lösen (Thru läuft bei der Melodie-Eingabe auf diesem Kanal, sonst träfe ihr Note-Off
 * den neuen Kanal).
 */
export function setMelodyChannel(ch: number): void {
  midiOut.changeChannel("melody", ch);
  midiOut.releaseRaw();
  midiState.melodyChannel = ch;
}

// Wiedergabe ------------------------------------------------------------------

/**
 * Noten einer Akkordfolge mit den Patterns des Projekts; meter = Anfangstaktart der Folge (Takt-Abbildung der Patterns;
 * Wechsel stehen an den Akkorden).
 */
function chordEvents(items: TimelineItem[], meter: Meter): NoteEvent[] {
  return renderEvents(items, {
    patterns: project.patterns,
    defaultPatternId: project.defaultPatternId,
    bpm: clampBpm(project.bpm, DEFAULT_BPM),
    seed: project.seed,
    strumBlocks: instrumentInfo(sound.active)?.strum,
    meter,
  });
}

/** Akkorde mit Patterns und die Melodie der Einträge (Player-Vorschauen von Timeline-Einträgen spielen sie mit). */
function itemEvents(items: TimelineItem[], meter: Meter): NoteEvent[] {
  return [...chordEvents(items, meter), ...melodyEvents(soundingMelody(items))];
}

/** Noten der ganzen Folge mit Patterns, ohne Melodie (Grundlage für MIDI-Export, Mess-Hilfe `patternTimes`). */
export function projectEvents(): NoteEvent[] {
  return chordEvents(project.items, project.meter);
}

/** Melodie der Folge als Noten-Ereignisse (Spur „melody“; Wiedergabe, Export). */
export function projectMelodyEvents(): NoteEvent[] {
  return melodyEvents(project.melody);
}

/** Alles, was die Timeline spielt: Akkorde mit Patterns und Melodie (Wiedergabe, Clock-Folge, WAV). */
export function playbackEvents(): NoteEvent[] {
  return [...projectEvents(), ...projectMelodyEvents()];
}

/** Vorlage, die gerade vorgehört wird (null = Wiedergabe der Timeline oder Stille). */
export const templatePreview = $state({ id: null as string | null });

/**
 * Spielt Akkorde einmal mit dem Standard-Pattern, ohne die Timeline zu ändern (Vorschau von Vorlagen,
 * Generator-Varianten, Reharmonisierungen und Modulations-Routen). Die Stimmführung beginnt bei `from`; ohne
 * Angabe wie beim „Anhängen“ am letzten Akkord der Timeline; mit `null` bleibt der erste Akkord, wie er ist. Die
 * letzten `fixedTail` Akkorde werden unverändert gespielt (z. B. der Folgeakkord aus der Timeline, den ein
 * Übernehmen nicht neu legt). `meter` = Taktart der Vorschau (Pattern-Takte; Standard: Taktart der Eingabe an der
 * Bezugsstelle, `workMeter`). Am Ende wird templatePreview.id gelöscht.
 */
export function playChords(
  id: string, chords: (Chord | null)[], beats: number[], from?: Chord | null, fixedTail = 0, meter: Meter = project.workMeter,
  meters?: (Meter | undefined)[], place?: PreviewPlace,
): void {
  if (exportBusy() || recordingBusy()) return;
  // Stimmführung wie beim Übernehmen (Vorschau = Ergebnis; alte Darstellung mit der alten Kette,
  // `project.voicedPreview`; mit „automatisch nachführen“ über die ganze Folge an der Einfügestelle `place`).
  const voiced = project.voicedPreview(chords, from, fixedTail, place, beats);
  // Taktartwechsel je Akkord (Reharmonisierung: wie beim Übernehmen); meter = Taktart am ersten Akkord. Ersetzt bzw.
  // füllt die Vorschau einen Bereich mit Melodie, klingt diese mit (nach Startzeit wie beim Übernehmen).
  const items = withMeters(insertItems([], 0, voiced, beats), meters);
  // in der Taktlage der Timeline: stummer Vorlauf vor dem ersten gespielten Element
  const preview = project.previewAtPlace(distributeNotes(items, project.previewMelody(beats, from, fixedTail, place)), meter, place, from);
  playItems(id, preview.items, preview.meter, preview.start ?? 0);
}

/**
 * Folgt die App einer externen Clock? Gesetzt vom clockService (`setClockFollowingHook`) – die Dienste importieren ihn
 * nicht (Zyklus). Ohne Anmeldung: nein.
 */
let clockFollows: () => boolean = () => false;
export function setClockFollowingHook(fn: () => boolean): void {
  clockFollows = fn;
}

/**
 * Spielt Timeline-Einträge einmal, wie sie sind (ohne Stimmführung; eigene Patterns, Taktartwechsel an den Einträgen):
 * Vorschauen „Neu führen“ bisher/neu und Bass-Vorschlag (`project.revoicePreview`, `project.bassSuggestionPreview`).
 * meter = Taktart am ersten Eintrag; start = Beginn der Wiedergabe (davor ein stummer Vorlauf für die Taktlage,
 * `previewWindow`). Am Ende wird templatePreview.id gelöscht.
 */
export function playItems(id: string, items: TimelineItem[], meter: Meter, start = 0): void {
  if (exportBusy() || recordingBusy()) return;
  // Eine Vorschau pausiert die Timeline; die Pause-Position bleibt, ▶ setzt dort fort. Bei Clock-Folge bestimmt die DAW
  // die Position: keine Pause-Position.
  if (clockFollows()) transportState.paused = null;
  else if (timelinePlaying()) pausePlayback();
  templatePreview.id = id;
  void player.play(itemEvents(items, meter), {
    bpm: clampBpm(project.bpm, DEFAULT_BPM),
    start,
    end: totalBeats(items),
    loop: false,
    onEnd: () => {
      if (templatePreview.id === id) templatePreview.id = null;
    },
  });
}

/** Läuft gerade die Vorschau mit dieser ID? */
export function isPreviewing(id: string): boolean {
  return templatePreview.id === id && (player.playing || player.starting);
}

/** Startet bzw. beendet die Vorschau mit dieser ID (Knopf ▶/■). */
export function togglePreview(
  id: string, chords: (Chord | null)[], beats: number[], from?: Chord | null, fixedTail = 0, meter?: Meter, meters?: (Meter | undefined)[],
  place?: PreviewPlace,
): void {
  if (isPreviewing(id)) stopTemplatePreview();
  else playChords(id, chords, beats, from, fixedTail, meter, meters, place);
}

/** Startet bzw. beendet eine Vorschau von Timeline-Einträgen (Neu führen bisher/neu, Bass-Vorschlag); eine andere endet. */
export function togglePlayItems(id: string, preview: PreviewItems | null): void {
  if (isPreviewing(id)) stopTemplatePreview();
  else if (preview) playItems(id, preview.items, preview.meter, preview.start ?? 0);
}

/**
 * Beendet eine laufende Vorlagen-Vorschau. Eine vorher laufende Timeline-Wiedergabe wurde bereits durch die
 * Vorschau beendet und startet nicht von selbst wieder.
 */
export function stopTemplatePreview(): void {
  if (templatePreview.id && (player.playing || player.starting)) player.stop();
  templatePreview.id = null;
}

// Vorhören: ein Akkord zur Zeit -----------------------------------------------------------------------------

const PREVIEW_SECONDS = 1.2;

/** Gehaltene Trigger beenden, bevor ein Akkord vorgehört wird (gesetzt von inputService). */
let releaseTriggersForPreview: () => void = () => {};
export function setPreviewTriggerHook(fn: () => void): void {
  releaseTriggersForPreview = fn;
}

/**
 * Gemeinsamer Kanal für alles Vorhören (Palette, Quintenzirkel, Vorschläge, Timeline-Klick, Inspektor ▶,
 * Klaviatur-Klick, Aktion „Vorschlag spielen“): ein neues Vorhören beendet das vorige (Browser-Klang mit ≈ 30 ms
 * Ausklang, MIDI-Out per Note-Off) und gehaltene Trigger; ein neuer Trigger beendet das Vorhören (stopPreview). Nicht
 * betroffen: Wiedergabe, Player-Vorschauen, Thru. Oberflächen-Aufrufer gehen über ui/uiPreview und pausieren vorher
 * eine laufende Wiedergabe; die Live-Wege rufen preview/previewMelodyNote direkt.
 */
const previewChannel = new PreviewChannel({
  sound: (notes, seconds, strum) => {
    router.preview(notes, seconds, strum);
    midiOut.preview(notes, seconds, strum);
  },
  cut: () => {
    router.stopPreview();
    // auch eine vorgehörte Melodienote (ein Vorhören zur Zeit; MIDI-Out führt beide gemeinsam)
    melodyRouter.stopPreview();
    midiOut.stopPreview();
  },
  releaseTriggers: () => releaseTriggersForPreview(),
});

const MELODY_PREVIEW_SECONDS = 0.6;

/**
 * Vorhören einer Melodienote (Auswahl einer Note, Doppelklick, Schritt-Eingabe) mit dem Melodieklang und auf dem
 * MIDI-Kanal der Melodie; wie alles Vorhören ein Ton bzw. Akkord zur Zeit (beendet ein laufendes Vorhören), gehaltene
 * Trigger bleiben. Gesperrt während Export und Aufnahme.
 */
const melodyPreviewChannel = new PreviewChannel({
  sound: (notes, seconds) => {
    melodyRouter.preview(notes, seconds);
    midiOut.preview(notes, seconds, 0, "melody");
  },
  cut: () => {
    router.stopPreview();
    melodyRouter.stopPreview();
    midiOut.stopPreview();
  },
  releaseTriggers: () => {},
});

export function previewMelodyNote(pitch: number): void {
  if (exportBusy(false) || recordingBusy(false) || !Number.isInteger(pitch) || pitch < 0 || pitch > 127) return;
  void Tone.start().then(() => {
    if (!exportState.rendering) melodyPreviewChannel.play([pitch], MELODY_PREVIEW_SECONDS);
  });
}

export async function preview(chord: Chord): Promise<void> {
  if (exportBusy() || recordingBusy(false)) return;
  await Tone.start();
  // Während des Wartens auf Tone.start kann der Export begonnen haben (globaler Kontext offline).
  if (exportState.rendering) return;
  previewChannel.play(voiceChord(chord), PREVIEW_SECONDS);
}

/**
 * Bestimmte Töne über den Vorhör-Kanal (Griffbild ▶), bei Instrumenten mit Strum leicht geschlagen (Abstand wie bei
 * der Wiedergabe, STRUM_MS): tief → hoch bzw. mit `inOrder` in der übergebenen Reihenfolge (Saitenreihenfolge des
 * Griffs, z. B. Ukulele mit hohem G zuerst).
 */
export async function previewNotes(notes: number[], inOrder = false): Promise<void> {
  if (exportBusy() || recordingBusy(false)) return;
  await Tone.start();
  if (exportState.rendering) return;
  const ordered = inOrder ? [...notes] : [...notes].sort((a, b) => a - b);
  previewChannel.play(ordered, PREVIEW_SECONDS, strumBlocks() ? STRUM_MS / 1000 : 0);
}

/** Ein Trigger (Tastatur, Zone, Pad, Pattern-Schalter) beginnt: laufendes Vorhören beenden. */
export function stopPreview(): void {
  if (exportState.rendering) return;
  previewChannel.stop();
}

const LIVE_VELOCITY = 0.8;

/**
 * Gehaltene Töne (Computer-Tastatur): sofort an, wie das Vorhören an Browser-Sound und MIDI-Out. false während des
 * Exports (dann klingt nichts, die Erkennung läuft weiter). Tone.immediate() statt Tone.now(): ohne den Lookahead
 * (≈ 100 ms) der geplanten Wiedergabe; MIDI geht damit ohne Zeitstempel-Verzögerung hinaus.
 */
export function liveNotesOn(midis: number[], velocity = LIVE_VELOCITY): boolean {
  if (exportState.rendering) return false;
  const t = Tone.immediate();
  for (const m of midis) {
    liveHeld.set(m, { velocity, at: t });
    router.noteOn(m, velocity, t);
    midiOut.liveOn(m, velocity);
  }
  return true;
}

/**
 * Ein vorausgeplantes Ereignis (Pattern-Schalter) an Browser-Sound und MIDI-Out wie bei der Wiedergabe, zur
 * Audiozeit `time`. false während des Exports (globaler Kontext offline).
 */
export function scheduleNote(ev: { midi: number; velocity: number; type: "on" | "off" }, time: number): boolean {
  if (exportState.rendering) return false;
  if (ev.type === "on") {
    router.noteOn(ev.midi, ev.velocity, time);
    midiOut.noteOn(ev.midi, ev.velocity, time);
  } else {
    router.noteOff(ev.midi, time);
    midiOut.noteOff(ev.midi, time);
  }
  return true;
}

/**
 * Löst gehaltene Töne einzeln (kein releaseAll). MIDI-Out auch während des Exports (sonst hinge der Ton in der DAW
 * und „All Notes Off“ bliebe unterdrückt); der Browser-Klang nicht (globaler Kontext offline, der Player-Stopp vor
 * dem Rendern hat ihn beendet).
 */
export function liveNotesOff(midis: number[]): void {
  const struck = new Map<number, number>();
  for (const m of midis) {
    const held = liveHeld.get(m);
    if (held) struck.set(m, held.at);
    liveHeld.delete(m);
    midiOut.liveOff(m);
  }
  if (exportState.rendering) return;
  const t = Tone.immediate();
  // nie vor einem noch geplanten Neu-Anschlag (nach dem Stopp der Wiedergabe; sonst hinge der Ton)
  for (const m of midis) router.noteOff(m, releaseAfter(t, struck.get(m) ?? -Infinity));
}

/**
 * Transportzeile: Pause-Position (null = gestoppt, Play beginnt am Bereichsanfang). Änderungen während der Pause
 * behalten sie; liegt sie beim Fortsetzen außerhalb des Abspielbereichs, beginnt Play am Bereichsanfang.
 */
export const transportState = $state({ paused: null as number | null });
/** Position, ab der der letzte Lauf der Timeline beginnen sollte (Pause, während er noch auf Tone.start wartet). */
let startedFrom = 0;

/** Spielt die Timeline ab `from` (Beats ab Timeline-Anfang, Standard Bereichsanfang). */
export function playProject(from?: number): void {
  if (exportBusy(false) || recordingBusy(false)) return;
  templatePreview.id = null;
  transportState.paused = null;
  const { start, end } = project.playRange;
  startedFrom = from ?? start;
  void player.play(playbackEvents(), {
    bpm: clampBpm(project.bpm, DEFAULT_BPM),
    start,
    end,
    loop: project.loop.enabled,
    offset: startedFrom - start,
  });
}

/**
 * Begleitung der Melodie-Aufnahme: spielt die Folge einmal von `from` bis `end` (ohne Loop – der Loop-Schalter spielt
 * keine Rolle), Beginn zur Audiozeit `at` (nach dem Vorzähler; ohne Angabe sofort, z. B. beim DAW-Start). Läuft trotz
 * der Aufnahme-Sperre; N.C. sind stumm. Die normale Wiedergabe bleibt unverändert.
 */
export function playUnderMelody(from: number, end: number, opts: { at?: number; bpm?: number; offset?: PlayOptions["offset"] } = {}): void {
  if (exportState.rendering) return;
  templatePreview.id = null;
  transportState.paused = null;
  if (!(end > from)) return;
  void player.play(projectEvents(), {
    bpm: opts.bpm ?? clampBpm(project.bpm, DEFAULT_BPM),
    start: from,
    end,
    loop: false,
    at: opts.at,
    // mit Clock: Versatz aus der DAW-Position zur Startzeit des Laufs (wie die Clock-Wiedergabe)
    offset: opts.offset,
  });
}

/**
 * Mithören an (Melodie-Aufnahme, Schritt-Eingabe): `pitch` sofort im Melodieklang, ein klingender anderer Ton endet
 * (einstimmig). velocity 1–127. Nicht während des Exports.
 */
export function monitorMelodyOn(pitch: number, velocity: number): void {
  if (exportState.rendering || !Number.isInteger(pitch) || pitch < 0 || pitch > 127) return;
  if (monitorNote?.pitch === pitch) return;
  const t = Tone.immediate();
  // der vorige Ton endet nie vor seinem (Neu-)Anschlag, der neue klingt sofort
  if (monitorNote) melodyRouter.noteOff(monitorNote.pitch, releaseAfter(t, monitorNote.at));
  monitorNote = { pitch, velocity, at: t };
  melodyRouter.noteOn(pitch, velocity / 127, t);
}

/** Mithören aus: der klingende Ton (bzw. nur, wenn er `pitch` ist) endet. */
export function monitorMelodyOff(pitch?: number): void {
  if (!monitorNote || (pitch !== undefined && monitorNote.pitch !== pitch)) return;
  const { pitch: p, at } = monitorNote;
  monitorNote = null;
  if (!exportState.rendering) melodyRouter.noteOff(p, releaseAfter(Tone.immediate(), at));
}

/** Läuft die Timeline (nicht eine Player-Vorschau)? */
export function timelinePlaying(): boolean {
  return (player.playing || player.starting) && !templatePreview.id;
}

/** ❚❚ Pause: hält an der aktuellen Position. */
export function pausePlayback(): void {
  if (!timelinePlaying()) return;
  const paused = pausePosition({ playing: player.playing, position: player.position, startedFrom });
  player.stop();
  transportState.paused = paused;
}

/** ■ Stop: hält an (auch eine Player-Vorschau) und setzt die Position auf den Anfang des Abspielbereichs. */
export function stopPlayback(): void {
  if (player.playing || player.starting) player.stop();
  templatePreview.id = null;
  transportState.paused = null;
}

/**
 * ▶/❚❚ Play/Pause (Leertaste, Controller-Aktion): Play setzt an der Pause-Position fort. Während einer Player-Vorschau
 * (Vorlagen, Generator, Reharmonisierung, Modulation) zeigt die Transportzeile ▶: Play beendet die Vorschau und setzt
 * an der Pause-Position fort (ohne Pause am Bereichsanfang).
 */
export function togglePlay(): void {
  // Während der Aufnahme gesperrt – auch, wenn die Folge die Melodie-Aufnahme begleitet.
  if (recordingBusy()) return;
  if (timelinePlaying()) pausePlayback();
  else if (!exportBusy() && !recordingBusy()) playProject(resumePosition(transportState.paused, project.playRange));
}

// Export --------------------------------------------------------------------

export type ExportRange = "all" | "loop";

function exportRange(range: ExportRange): { start: number; end: number } {
  return range === "loop" ? project.loopRange : { start: 0, end: project.length };
}

/** Namensteile für Exportdateien in der Sprache der Oberfläche. */
function exportNames(): { fallback: string; scale: string } {
  return { fallback: t("export.fallbackName"), scale: t(dynKey(`scales.${project.key.scale}`)) };
}

/**
 * MIDI-Datei des Bereichs (Download, „In die DAW ziehen“, Ziehgriff „⠿ MIDI“): Akkorde mit Pattern bzw. als Block und
 * die Melodie als eigene Spur auf ihrem Kanal. Die Stumm-Schalter gelten hier nicht – die DAW entscheidet. Ohne
 * Melodie byte-gleich wie ohne Melodiespur.
 */
export function midiExport(mode: "pattern" | "block", range: ExportRange): { bytes: Uint8Array; fileName: string } {
  const events = [...(mode === "block" ? buildEvents(project.items) : projectEvents()), ...projectMelodyEvents()];
  const { start, end } = exportRange(range);
  const bytes = buildMidiFile(events, {
    start, end,
    bpm: clampBpm(project.bpm, DEFAULT_BPM),
    name: project.name,
    trackNames: { chord: t("export.tracks.chords"), bass: t("export.tracks.bass"), melody: t("export.tracks.melody") },
    melodyChannel: midiState.melodyChannel,
    // Key-Signature-Ereignisse: Tonart am Bereichsanfang und je Tonartwechsel
    keys: keyChangesInRange(project.items, project.key, start, end),
    // Time-Signature-Ereignisse: Taktart am Bereichsanfang, an Wechseln und verkürzten Takten
    timeSigs: timeSigsInRange(project.items, project.meter, start, end),
  });
  return { bytes, fileName: exportFileName(project.name, project.key, project.bpm, "mid", exportNames()) };
}

/** Akkorde im Exportbereich als unveränderliche Kopie (Text-Export, Leadsheet). */
export function exportItems(range: ExportRange): TimelineItem[] {
  const { start, end } = exportRange(range);
  return $state.snapshot(itemsInRange(project.items, start, end)) as TimelineItem[];
}

/**
 * Anfangstonart des Exportbereichs (Text-Export, Leadsheet): bei der ganzen Folge die Anfangstonart des Projekts,
 * beim Loop-Bereich die am Bereichsanfang geltende Tonart. Die Dateinamen der Exporte nennen immer die Anfangstonart
 * des Projekts.
 */
export function exportKey(range: ExportRange): Key {
  return { ...keyAtBeat(project.items, project.key, exportRange(range).start) };
}

/**
 * Anfangstaktart des Exportbereichs (Text-Export, Leadsheet): die am Bereichsanfang geltende Taktart; die Takte der
 * Ausgaben zählen ab dem Bereichsanfang (wie der MIDI-Export).
 */
export function exportMeter(range: ExportRange): Meter {
  return $state.snapshot(meterAtBeat(project.items, project.meter, exportRange(range).start)) as Meter;
}

/** Text-Export als .txt mit dem üblichen Export-Dateinamen. */
export function downloadText(text: string): void {
  const fileName = exportFileName(project.name, project.key, project.bpm, "txt", exportNames());
  downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), fileName);
}

export function downloadMidi(mode: "pattern" | "block", range: ExportRange): void {
  const { bytes, fileName } = midiExport(mode, range);
  downloadBlob(new Blob([bytes as BlobPart], { type: "audio/midi" }), fileName);
}

/**
 * Vor dem WAV-Rendern, solange der Kontext noch online ist: Live-Spiel lösen (gehaltene Trigger, Pattern-Schalter,
 * laufende Program-Change-Akkorde) – gesetzt von inputService.
 */
let beforeRender: (() => void) | null = null;
export function setBeforeRenderHook(fn: () => void): void {
  beforeRender = fn;
}

/**
 * Vor window.print() (Leadsheet): Der Druckdialog blockiert den Hauptthread – Tone-Callbacks und geplante Note-Offs
 * liefen nicht (hängende Töne, danach ein Schwall verspäteter Noten). Wie vor dem WAV-Export Live-Spiel lösen
 * (Trigger, Pattern-Schalter) und den Player stoppen (beendet auch klingende Pattern-Töne); die Timeline hält dabei
 * an ihrer Position (Pause), eine Player-Vorschau endet. Dazu das Vorhören beenden.
 */
export function prepareForPrint(): void {
  try {
    beforeRender?.();
  } catch (err) {
    console.error("Lösen vor dem Druck fehlgeschlagen", err);
  }
  if (timelinePlaying()) pausePlayback();
  else {
    player.stop();
    templatePreview.id = null;
  }
  previewChannel.stop();
}

/**
 * Vor dem Beenden der Desktop-App: Mit dem Prozess enden auch die vorausgeplanten Note-Offs – also Live-Spiel lösen
 * (Trigger, Pattern-Schalter), Wiedergabe und Vorhören beenden, gehaltene Live- und Thru-Töne lösen und zuletzt alle
 * Töne der Wiedergabe per Note-Off bzw. „All Notes Off“ beenden.
 */
export function releaseForExit(): void {
  try {
    beforeRender?.();
  } catch (err) {
    console.error("Lösen vor dem Beenden fehlgeschlagen", err);
  }
  stopPlayback();
  previewChannel.stop();
  midiOut.releaseLive();
  midiOut.releaseRaw();
  midiOut.allOff();
}

export async function downloadWav(o: { range: ExportRange; repeats: number; tailSeconds: number; bitDepth: BitDepth }): Promise<void> {
  if (exportState.rendering || recordingBusy()) return;
  try {
    beforeRender?.();
  } catch (err) {
    console.error("Lösen vor dem Export fehlgeschlagen", err);
  }
  player.stop();
  // Name aus dem Stand beim Start (Controller-Regler o. Ä. könnten Tempo/Tonart während des Renderns ändern).
  const fileName = exportFileName(project.name, project.key, project.bpm, "wav", exportNames());
  exportState.rendering = true;
  try {
    // Melodie im Mix mit Lautstärke und Stumm-Schaltern wie in der Wiedergabe
    const melody = project.melodyMuted ? [] : projectMelodyEvents();
    const blob = await renderWav({
      events: project.chordsMuted ? [] : projectEvents(),
      ...exportRange(o.range),
      bpm: clampBpm(project.bpm, DEFAULT_BPM),
      repeats: o.repeats,
      tailSeconds: o.tailSeconds,
      soundId: sound.active,
      bitDepth: o.bitDepth,
      ...(melody.length ? { melody: { events: melody, soundId: melodySound.active, level: project.melodyVolume } } : {}),
    });
    downloadBlob(blob, fileName);
  } finally {
    exportState.rendering = false;
  }
}

// Speichern -------------------------------------------------------------------

let fileHandle = $state.raw<FileRef | null>(null);
/**
 * savedJson = Stand der Datei bzw. des letzten Speicherns ("" = keiner, z. B. ungesicherter Autosave); dirty = ●;
 * busy = ein Dateivorgang (Neu, Öffnen, Speichern samt Rückfrage bzw. Dialog) läuft – weitere sind wirkungslos;
 * hash = Prüfsumme des zuletzt gelesenen bzw. geschriebenen Dateiinhalts (Desktop-App: außerhalb geändert?).
 */
export const fileState = $state({ savedJson: "", dirty: false, busy: false, hash: "" });
/**
 * Generation des geladenen Projekts: steigt mit jedem Laden bzw. Neu. Ein Speichern bzw. Wiederherstellen, das über
 * einen Wechsel hinweg dauert, übernimmt sein Ziel nicht für das andere Projekt.
 */
let fileGen = 0;

export function fileGeneration(): number {
  return fileGen;
}

/** Datei, in die ⌘S speichert (null = noch keine); reaktiv (Desktop-App merkt sich den Pfad). */
export function currentFile(): FileRef | null {
  return fileHandle;
}

/** Projektdaten nach dem Laden in den Store (gleicher Weg wie project.load, ohne das sichtbare Projekt zu ändern). */
function normalizedJson(data: ProjectData): string {
  return serializeProject(new ProjectStore(data).toData());
}

/**
 * Desktop-App nach dem Neustart: Der Autosave hat das Projekt wiederhergestellt, die Datei liegt noch am gemerkten
 * Ort → wieder dorthin speichern; ●-Markierung je nachdem, ob der Stand von der Datei abweicht. false, wenn die Datei
 * nicht lesbar ist oder seit `gen` ein anderes Projekt geladen wurde.
 */
export function restoreFile(ref: FileRef, text: string, gen: number): boolean {
  if (gen !== fileGen) return false;
  const r = parseProject(text);
  if (!r.ok) return false;
  fileHandle = ref;
  fileState.hash = contentHash(text);
  fileState.savedJson = normalizedJson(r.data);
  fileState.dirty = currentJson() !== fileState.savedJson;
  return true;
}

/**
 * Der Stand ist in keiner Datei gesichert (Neustart mit ungesichertem Autosave; gemerkte Datei fehlt oder wurde
 * außerhalb geändert): ● bis zum nächsten Speichern, Rückfrage vor dem Verwerfen. false, wenn seit `gen` ein anderes
 * Projekt geladen wurde.
 */
export function markUnsaved(gen: number): boolean {
  if (gen !== fileGen) return false;
  fileState.savedJson = "";
  fileState.dirty = true;
  return true;
}

const autosave = new Autosave(browserStore(), () =>
  showToast(t("toasts.storageFull"), "error"),
);

const currentJson = () => serializeProject(project.toData());

function markSaved(): void {
  fileState.savedJson = currentJson();
  fileState.dirty = false;
}

async function confirmDiscard(): Promise<boolean> {
  return !fileState.dirty || ask(t("confirm.discardChanges"));
}

/** Übernimmt geladene Daten synchron als gespeicherten Stand. */
function applyLoaded(data: ProjectData): void {
  stopPlayback();
  project.load(data);
  fileGen++;
  markSaved();
}

/**
 * Lädt den Sound des Projekts. Scheitert er, spielt der vorherige Sound weiter und project.soundId zeigt ihn;
 * war der Stand vorher gesichert und unterscheidet sich nur im Sound, zählt der Rückfall nicht als ungesichert.
 * Kommt eine andere Soundwahl dazwischen, bleibt alles, wie der Nutzer es gewählt hat.
 */
async function restoreSound(): Promise<void> {
  const wanted = project.soundId;
  const wantedMelody = project.melodySoundId;
  const wasClean = currentJson() === fileState.savedJson;
  // Akkord- und Melodieklang gleichzeitig laden (Melodieklang wie `soundId` im Projekt)
  const [result, melodyResult] = await Promise.all([selectSound(wanted), selectMelodySound(wantedMelody)]);
  if ((result !== "failed" && melodyResult !== "failed") || !wasClean) return;
  if (serializeProject({ ...project.toData(), soundId: wanted, melodySoundId: wantedMelody }) === fileState.savedJson) markSaved();
}

/** Stellt den letzten Stand wieder her und beobachtet danach Änderungen (Autosave, ungesichert-Markierung). */
export function initPersistence(): () => void {
  const saved = autosave.load();
  const restored = saved ? parseProject(saved) : null;
  if (restored?.ok) {
    applyLoaded(restored.data);
    // War der Stand beim letzten Mal ungesichert, bleibt er es (sonst ersetzte Öffnen ihn ohne Rückfrage).
    if (autosave.loadDirty()) markUnsaved(fileGen);
    void restoreSound();
  } else {
    if (saved && restored && !restored.ok) {
      // Vor dem ersten Autosave sichern, sonst ginge der alte Stand verloren.
      const kept = autosave.backup(saved);
      const error = projectErrorText(fmt(), restored.error);
      showToast(t(kept ? "toasts.autosaveBrokenKept" : "toasts.autosaveBroken", { error }), "error");
    }
    markSaved();
  }
  const stopEffects = $effect.root(() => {
    $effect(() => {
      const json = currentJson();
      untrack(() => {
        fileState.dirty = json !== fileState.savedJson;
        autosave.schedule(json, fileState.dirty);
      });
    });
    // Speichern bzw. Wiederherstellen ändert ● ohne neuen Stand: Merker des Autosaves nachziehen.
    $effect(() => {
      const dirty = fileState.dirty;
      untrack(() => autosave.setDirty(dirty));
    });
    // Melodie-Lautstärke des Projekts (auch nach Laden bzw. Neu) am Bus der Melodie
    $effect(() => {
      const level = project.melodyVolume;
      untrack(() => melodyBus.setLevel(level));
    });
  });
  // Beim Schließen/Verlassen der Seite den ausstehenden Stand nicht verlieren.
  const onPageHide = () => autosave.flush();
  window.addEventListener("pagehide", onPageHide);
  return () => {
    window.removeEventListener("pagehide", onPageHide);
    stopEffects();
  };
}

/**
 * Aktuellen Stand sofort in den Autosave schreiben, unabhängig von Effekten und Wartezeit: nach Öffnen, Neu und
 * Speichern (die Desktop-App merkt die Datei sofort – beides muss nach einem Absturz zusammenpassen) und vor dem
 * Beenden.
 */
export function saveAutosaveNow(): void {
  const json = currentJson();
  autosave.saveNow(json, json !== fileState.savedJson);
}

/**
 * Führt einen Dateivorgang aus, sofern keiner läuft (auch während Rückfrage bzw. Dialog): Zwei gleichzeitige
 * Vorgänge (z. B. „Speichern unter …“ offen und ein Projekt aus dem Finder) vertauschten sonst Datei und Projekt.
 */
async function fileTask(fn: () => Promise<void>): Promise<void> {
  if (fileState.busy) return;
  fileState.busy = true;
  try {
    await fn();
  } finally {
    fileState.busy = false;
  }
}

/** Rückgängig (Cmd+Z, Knopf); während der Aufnahme gesperrt (würde Tonart und Folge zurücksetzen). */
export function undo(): void {
  if (!recordingBusy()) project.undo();
}

export function redo(): void {
  if (!recordingBusy()) project.redo();
}

export async function newProject(): Promise<void> {
  let loaded = false;
  await fileTask(async () => {
    if (exportBusy() || recordingBusy() || !(await confirmDiscard())) return;
    // Während der Rückfrage kann Aufnahme oder Export begonnen haben.
    if (exportBusy() || recordingBusy()) return;
    stopPlayback();
    project.reset();
    fileGen++;
    fileHandle = null;
    fileState.hash = "";
    markSaved();
    saveAutosaveNow();
    loaded = true;
  });
  // Klang außerhalb der Sperre laden: Samples können dauern, Speichern/Öffnen/Neu bleiben solange möglich.
  if (loaded) void restoreSound();
}

/** Öffnet eine Projektdatei (Standard: Öffnen-Dialog; Desktop-App auch aus „Zuletzt geöffnet“ bzw. dem Finder). */
export async function openProject(pick: () => Promise<OpenedFile | null> = () => openProjectFile(t("project.fileType"))): Promise<void> {
  let loaded = false;
  await fileTask(async () => {
    if (exportBusy() || recordingBusy() || !(await confirmDiscard())) return;
    if (exportBusy() || recordingBusy()) return;
    try {
      const file = await pick();
      if (!file) return;
      // Während des Öffnen-Dialogs kann Aufnahme oder Export begonnen haben (z. B. per Pad).
      if (exportBusy() || recordingBusy()) return;
      const r = parseProject(file.text);
      if (!r.ok) {
        showToast(projectErrorText(fmt(), r.error), "error");
        return;
      }
      applyLoaded(r.data);
      // Handle sofort setzen: Speichern während des Sound-Ladens soll in diese Datei gehen.
      fileHandle = file.handle;
      fileState.hash = contentHash(file.text);
      saveAutosaveNow();
      loaded = true;
    } catch (err) {
      console.error(err);
      showToast(t("toasts.openFailed"), "error");
    }
  });
  // Wie bei „Neu“: Klang außerhalb der Sperre laden.
  if (loaded) void restoreSound();
}

export function saveProject(asNew = false): Promise<void> {
  return fileTask(async () => {
    const json = currentJson();
    const gen = fileGen;
    try {
      const saved = await saveProjectFile(json, project.name, asNew ? null : fileHandle, t("project.fileType"), t("export.fallbackName"));
      if (!saved) return;
      showToast(t("toasts.saved", { name: saved.name }));
      // Inzwischen ein anderes Projekt geladen: Datei und ●-Stand gehören nicht zu ihm.
      if (gen !== fileGen) return;
      fileHandle = saved.handle;
      fileState.hash = contentHash(json);
      fileState.savedJson = json;
      fileState.dirty = currentJson() !== json;
      saveAutosaveNow();
    } catch (err) {
      console.error(err);
      showToast(t("toasts.saveFailed"), "error");
    }
  });
}
