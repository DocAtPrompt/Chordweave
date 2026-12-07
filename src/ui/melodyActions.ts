// Bearbeiten der Melodie in der Melodiespur: dünne Hülle um die Store-Aktionen mit Auswahl, Vorhören und den Sperren
// (während der Melodie-Aufnahme und des Exports nicht).
import { t } from "../i18n/locale.svelte";
import { inputState, setStepCursor, setStepEntry, stepBack, stepLengthBeats, stepRest } from "../inputService.svelte";
import { exportBusy } from "../services.svelte";
import { KnobGesture } from "../input/knobGesture";
import { DEFAULT_NOTE_VELOCITY, MAX_NOTES, type AbsNote, type NoteChange } from "../store/melody";
import { editMelodyNote } from "../store/progression";
import { project } from "../store/project.svelte";
import { DEFAULT_RANGE, beatOnGrid, noteAt, noteEditFor, ownsArrows, pitchAtY } from "./melodyLane";
import { melodySel } from "./melodySelection.svelte";
import { showToast } from "./toast.svelte";
import { previewMelodyPitch } from "./uiPreview";

/** Während der Melodie-Aufnahme bzw. des Exports gesperrt (mit Hinweis). */
function blocked(): boolean {
  if (inputState.recording && inputState.recKind === "melody") {
    showToast(t("common.notWhileRecording"), "error");
    return true;
  }
  return exportBusy();
}

/** Ausgewählte Note, wie sie klingt (Länge bis zur nächsten Note); fehlt sie (Rückgängig …), keine. */
export function selectedNote(): AbsNote | null {
  return noteAt(project.melody, melodySel.start);
}

/** Note auswählen und kurz vorhören; null hebt die Auswahl auf. */
export function selectNote(note: AbsNote | null): void {
  melodySel.start = note ? note.start : null;
  if (note) previewMelodyPitch(note.pitch);
}

/**
 * Doppelklick in die Spur: Note an der Rasterposition, Länge = Notenwert der Schritt-Eingabe, höchstens bis zum Ende
 * der Folge (keine N.C.-Plätze); wird ausgewählt. Hinter dem Ende der Folge nichts.
 */
export function addNoteAt(beat: number, pitch: number): void {
  if (blocked()) return;
  const note = { start: beatOnGrid(beat), beats: stepLengthBeats(), pitch, velocity: DEFAULT_NOTE_VELOCITY };
  if (note.start >= project.length) return;
  if (!project.addNote(note)) {
    showToast(t("melodyInput.tooManyNotes", { max: MAX_NOTES }), "error");
    return;
  }
  selectNote(note);
}

/**
 * Doppelklick in die leere Melodiespur (eine Zeile mit „+ Melodie“): wie in einer Spur mit Melodie eine Note –
 * Tonhöhe nach der Höhe y in der Zeile (height Pixel) über der Standardlage der leeren Spur.
 */
export function addNoteInEmptyLane(beat: number, y: number, height: number): void {
  addNoteAt(beat, pitchAtY(y, DEFAULT_RANGE, height));
}

/** Ende am Rand gezogen: neue Länge (aufs Raster, höchstens bis zur nächsten Note bzw. zum Ende der Folge), ein Verlaufsschritt. */
export function setNoteLength(start: number, beats: number): void {
  if (blocked()) return;
  project.editNote(start, { kind: "setLength", beats });
}

/** Klick auf eine freie Stelle der Spur: Auswahl aufheben; mit Schritt-Eingabe die Marke setzen. */
export function clickLane(beat: number): void {
  melodySel.start = null;
  if (inputState.stepOn) setStepCursor(beat);
}

/**
 * Fokus wechselt (App, `focusin`): auf ein Element mit eigener Pfeil-Bedienung (Zirkel, Reiterleiste, Menü, Regler …) –
 * die Notenauswahl gilt nicht mehr.
 */
export function melodyFocusIn(e: FocusEvent): void {
  if (melodySel.start !== null && ownsArrows(e.target as Element | null)) melodySel.start = null;
}

/**
 * Tastenfolgen: gleiche Bearbeitungen an derselben Note kurz hintereinander bzw. per Tastenwiederholung sind **ein**
 * Verlaufsschritt (wie die Pattern-Regler, `KnobGesture`); ein fremder Verlaufsschritt oder eine andere Bearbeitung
 * beginnt einen neuen.
 */
let editGesture = new KnobGesture(600);
let gestureId = "";
/** Vorhören bei Tastenwiederholung erst, wenn die Folge ruht: nur der letzte Ton. */
const PREVIEW_SETTLE_MS = 120;
let previewTimer: ReturnType<typeof setTimeout> | null = null;

function previewSoon(pitch: number, repeat: boolean): void {
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = null;
  if (!repeat) {
    previewMelodyPitch(pitch);
    return;
  }
  previewTimer = setTimeout(() => {
    previewTimer = null;
    previewMelodyPitch(pitch);
  }, PREVIEW_SETTLE_MS);
}

const changeId = (c: NoteChange, start: number) =>
  `${c.kind}:${c.kind === "pitch" ? c.semis : c.kind === "setLength" ? c.beats : Math.sign(c.steps)}@${start}`;

/** Bearbeitung der Note bei start als Teil einer Tastenfolge; die geänderte Note bzw. null ohne Änderung. */
function editInGesture(start: number, change: NoteChange): AbsNote | null {
  const id = changeId(change, start);
  if (id !== gestureId) editGesture = new KnobGesture(600); // neue Folge
  // ändert sich etwas? (sonst würde die Folge als aufgezeichnet gelten, ohne dass ein Schritt entstand)
  const changes = editMelodyNote(project.items, start, change) !== null;
  const record = editGesture.move(performance.now(), changes, project.historyRevision);
  if (!changes) return null;
  const next = project.editNote(start, change, record);
  if (record) editGesture.recorded(project.historyRevision);
  gestureId = next ? changeId(change, next.start) : "";
  return next;
}

/**
 * Tasten der Melodie (App, vor den übrigen Kürzeln): mit ausgewählter Note ↑/↓ (⇧ Oktave), ←/→ Länge, ⌥←/⌥→ Lage,
 * Entf/Backspace, Escape; mit Schritt-Eingabe ohne Auswahl Backspace = Rückschritt, 0 = Pause, Escape = Fertig.
 * true = verbraucht. Nicht, wenn ein Element die Taste schon behandelt hat bzw. der Fokus in einem Element mit eigener
 * Pfeil-Bedienung liegt (Zirkel, Reiterleiste, Menüs, Auswahllisten, Regler).
 */
export function handleMelodyKey(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || ownsArrows(e.target as Element | null)) return false;
  const sel = selectedNote();
  // Note nicht mehr da (Rückgängig, überschrieben): die Auswahl gilt nicht mehr.
  if (!sel && melodySel.start !== null) melodySel.start = null;
  if (sel) {
    const edit = noteEditFor({ key: e.key, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey, ctrl: e.ctrlKey });
    if (!edit) return false;
    if (edit.kind === "deselect") {
      melodySel.start = null;
      return true;
    }
    if (blocked()) return true;
    if (edit.kind === "delete") {
      if (e.repeat) return true;
      project.removeNote(sel.start);
      melodySel.start = null;
      return true;
    }
    // Bearbeiten ändert nur diese Note (Länge/Lage stoppen an den Nachbarn und am Ende der Folge)
    const next = editInGesture(sel.start, edit);
    if (next) {
      melodySel.start = next.start;
      if (edit.kind === "pitch") previewSoon(next.pitch, e.repeat);
    }
    return true;
  }
  if (!inputState.stepOn || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  // Esc = „Fertig“ der Leiste der Schritt-Eingabe.
  if (e.key === "Escape") {
    setStepEntry(false);
    return true;
  }
  if (e.key === "Backspace") {
    stepBack();
    return true;
  }
  if (e.code === "Digit0" || e.code === "Numpad0") {
    stepRest();
    return true;
  }
  return false;
}
