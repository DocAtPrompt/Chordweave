// N.C. in der Bedienung: Palette und Zirkel füllen ein gewähltes N.C., statt anzuhängen; Eintrag „N.C.“ der Palette
// fügt einen leeren Platz ein.
import { t } from "../i18n/locale.svelte";
import { MAX_ITEMS } from "../persistence/projectFile";
import { project } from "../store/project.svelte";
import type { Chord } from "../theory";
import { melodySel } from "./melodySelection.svelte";
import { showToast } from "./toast.svelte";
import { previewChord, resumeAfterPlace } from "./uiPreview";

/** Index des gewählten N.C.; -1 ohne (bzw. Akkord gewählt). */
function selectedNcIndex(): number {
  return project.selectedIsNc ? project.items.findIndex((i) => i.id === project.selectedId) : -1;
}

/**
 * Klick auf einen Akkord der Palette bzw. des Zirkels: Entwurf setzen und vorhören (Klang wie beim Einfügen). Ist ein
 * N.C. gewählt, bleibt es gewählt (Doppelklick füllt es) und der Klang ist der an dieser Stelle; sonst endet die
 * Auswahl. detail = Klickzahl (beim Doppelklick nicht ein zweites Mal vorhören).
 */
export function pickChord(chord: Chord, detail: number): void {
  melodySel.start = null;
  const nc = selectedNcIndex();
  if (nc < 0) project.select(null);
  project.draft = chord;
  if (detail > 1) return;
  void previewChord(nc >= 0 ? project.voicedAt(chord, nc, true) : project.draftVoiced);
}

/**
 * Doppelklick bzw. Enter auf einen Akkord: füllt das gewählte N.C. (Länge, Wechsel, Melodie bleiben), sonst anhängen.
 * Hat der erste Klick die Wiedergabe pausiert, läuft sie danach weiter (bewusst so: der Doppelklick soll anhängen,
 * nicht anhalten – die Pause kam nur vom Vorhören des ersten Klicks).
 */
export function placeChord(chord: Chord): void {
  const nc = selectedNcIndex();
  const placed = nc >= 0 ? project.fillNc(project.items[nc].id, chord) : project.append(chord);
  if (placed) void resumeAfterPlace();
}

/** Eintrag „N.C.“ der Palette (Doppelklick, Enter): ein leerer Platz am Ende, ein Takt lang. */
export function appendNc(): void {
  if (!project.insertNc(project.items.length)) showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
}
