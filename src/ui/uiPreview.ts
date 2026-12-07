// Vorhören aus der Oberfläche: der einzige Weg, über den Komponenten und UI-Aktionen vorhören (Palette, Zirkel,
// Vorschläge, Inspektor, Klaviatur-Klick, Griffbild ♪, Melodienote in der Spur, Timeline-Klick). Vorher wird eine
// laufende Wiedergabe pausiert wie ❚❚ (Position bleibt, ▶ setzt dort fort) bzw. eine Player-Vorschau beendet – die
// Timeline nicht bei Clock-Folge (die DAW bestimmt den Lauf; eine Player-Vorschau endet auch dann), beides nicht
// während Aufnahme und Export (dort sperren die Dienste das Vorhören; die Begleitung der Melodie-Aufnahme läuft
// weiter). Live-Wege – Pad „Vorschlag spielen“, Schritt-Eingabe per MIDI-Keyboard, Tastatur-Spiel – rufen die Dienste
// direkt und pausieren nicht. Hängt ein Doppelklick den gerade vorgehörten Akkord an, spielt die Folge danach an der
// Pause-Position weiter (`resumeAfterPlace`; bewusst so: der Doppelklick soll anhängen, nicht anhalten – die Pause kam
// nur vom Vorhören des ersten Klicks).
import { tick } from "svelte";
import { clockFollowing } from "../clockService.svelte";
import {
  exportBusy,
  pausePlayback,
  preview,
  previewMelodyNote,
  previewNotes,
  recordingBusy,
  stopTemplatePreview,
  templatePreview,
  timelinePlaying,
  togglePlay,
  transportState,
} from "../services.svelte";
import type { Chord } from "../theory";

/**
 * Vor dem Vorhören: laufende Timeline pausieren (nicht bei Clock-Folge – die DAW bestimmt den Lauf) bzw. eine
 * Player-Vorschau beenden (auch bei Clock-Folge).
 */
export function pauseForPreview(): void {
  if (exportBusy(false) || recordingBusy(false)) return;
  if (timelinePlaying()) {
    if (clockFollowing()) return;
    pausePlayback();
    previewPause = { paused: transportState.paused, at: performance.now() };
  } else if (templatePreview.id !== null) stopTemplatePreview();
}

/** Längster Abstand zwischen dem pausierenden Vorhören und dem Anhängen (zweiter Klick eines Doppelklicks). */
const RESUME_WINDOW_MS = 1000;

/** Zuletzt durch ein Vorhören ausgelöste Pause (Position, Zeitpunkt); null ohne. */
let previewPause: { paused: number | null; at: number } | null = null;

/**
 * Nach dem Anhängen bzw. Füllen per Doppelklick (Palette, Zirkel, Vorschläge): hat der erste Klick die Wiedergabe
 * pausiert, spielt die Folge an der Pause-Position weiter – nur kurz danach, nur einmal und nur, wenn seither weder
 * ■ noch ▶ gedrückt wurde. Erst nach dem Aktualisieren (`tick`), damit der Neustart-Effekt der App (Änderung der Folge
 * während der Wiedergabe → Neustart am Bereichsanfang) die Fortsetzung nicht überschreibt.
 */
export async function resumeAfterPlace(): Promise<void> {
  const p = previewPause;
  previewPause = null;
  if (!p || p.paused === null || performance.now() - p.at > RESUME_WINDOW_MS) return;
  await tick();
  if (transportState.paused === p.paused && !timelinePlaying()) togglePlay();
}

/** Akkord vorhören (Palette, Zirkel, Vorschläge, Inspektor). */
export function previewChord(chord: Chord): Promise<void> {
  pauseForPreview();
  return preview(chord);
}

/** Töne des Griffbilds vorhören (♪, ggf. in Saitenreihenfolge). */
export function previewGripNotes(notes: number[], inOrder = false): Promise<void> {
  pauseForPreview();
  return previewNotes(notes, inOrder);
}

/** Melodienote vorhören (Auswahl, Doppelklick, Bearbeiten in der Spur). */
export function previewMelodyPitch(pitch: number): void {
  pauseForPreview();
  previewMelodyNote(pitch);
}

/**
 * Timeline-Klick bzw. Enter auf einen Akkord: während der Wiedergabe (auch bei Clock-Folge) wählt er still – kein
 * Vorhören, keine Pause; sonst wählen und vorhören.
 */
export function previewOnSelect(chord: Chord): void {
  if (timelinePlaying()) return;
  void previewChord(chord);
}
