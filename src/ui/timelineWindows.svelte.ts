import { untrack } from "svelte";

/**
 * Fenster an der Timeline (Fähnchen-Fenster, „Auswahl transponieren …“, Rechtsklick-Menü, Rufzeichen-Fenster) passen
 * nach einer Änderung der Folge (Controller, MIDI-Aufnahme, Rückgängig) nicht mehr zum Akkord: ändert sich `sequence`,
 * wird ein offenes Fenster geschlossen. Auch beim Einhängen (Wechsel der Breitenstufe hängt die Timeline neu ein, ein
 * noch gesetztes Fenster hätte keinen Anker mehr). In einer Komponente bzw. einem `$effect.root` aufrufen.
 */
export function closeOnSequenceChange(sequence: () => unknown, isOpen: () => boolean, close: () => void): void {
  $effect(() => {
    sequence();
    untrack(() => {
      if (isOpen()) close();
    });
  });
}
