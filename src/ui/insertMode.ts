// Einfügeart im Dialog „Vorlagen“/„Generator“, rein: Vorgabe nach Lage, Beschriftung.
import type { InsertMode } from "../store/project.svelte";

/** Die drei Arten in der Reihenfolge des Umschalters. */
export const INSERT_MODES: readonly InsertMode[] = ["append", "afterSelection", "replace"];

/** Lage beim Einfügen: gibt es eine Auswahl, beginnt sie mit einem N.C.? */
export interface InsertSituation {
  hasSelection: boolean;
  selectionStartsNc: boolean;
}

/** Vorgabe: mit Auswahl „nach der Auswahl“ (bzw. „N.C. füllen“), sonst „ans Ende“. */
export function defaultInsertMode(s: InsertSituation): InsertMode {
  return s.hasSelection ? "afterSelection" : "append";
}

/** „nach der Auswahl“ braucht eine Auswahl; die anderen gehen immer. */
export function insertModePossible(mode: InsertMode, s: InsertSituation): boolean {
  return mode !== "afterSelection" || s.hasSelection;
}

/**
 * Geltende Art: die gewählte, solange sie möglich ist; sonst (bzw. ohne Wahl) die Vorgabe. Die Wahl gilt, solange der
 * Dialog offen ist; wird sie unmöglich (Auswahl weg), folgt die Vorgabe.
 */
export function resolveInsertMode(chosen: InsertMode | null, s: InsertSituation): InsertMode {
  return chosen && insertModePossible(chosen, s) ? chosen : defaultInsertMode(s);
}

/** Beschriftung: „nach der Auswahl“ heißt „N.C. füllen“, wenn die Auswahl mit einem N.C. beginnt (gleiche Art). */
export function insertModeLabel(mode: InsertMode, s: InsertSituation): "append" | "afterSelection" | "fillNc" | "replace" {
  return mode === "afterSelection" && s.hasSelection && s.selectionStartsNc ? "fillNc" : mode;
}
