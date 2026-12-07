import { releaseForExit, saveAutosaveNow, saveProject } from "../services.svelte";

/** Offene Eingabe übernehmen: Projektname, BPM usw. übernehmen erst beim Verlassen des Feldes (change). */
async function commitPendingInput(): Promise<void> {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.closest("input, select, textarea")) {
    active.blur();
    await Promise.resolve();
  }
}

/** Offene Eingaben übernehmen, dann speichern (Cmd+S, Menü). */
export async function saveWithPendingInput(asNew: boolean): Promise<void> {
  await commitPendingInput();
  await saveProject(asNew);
}

/**
 * Vor dem Beenden der Desktop-App (⌘Q, Fenster schließen): offene Eingabe übernehmen, den Stand sofort in den
 * Autosave schreiben (der Neustart stellt ihn wieder her) und die Töne lösen.
 */
export async function prepareExit(): Promise<void> {
  try {
    await commitPendingInput();
  } catch (err) {
    console.error("Eingabe vor dem Beenden nicht übernommen", err);
  }
  saveAutosaveNow();
  releaseForExit();
}

/** Fokus in einem Textfeld (dort gelten Widerrufen/Wiederholen der Texteingabe). */
export function textFieldFocused(): boolean {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !["checkbox", "radio", "range", "button", "submit", "color", "file"].includes(el.type);
}
