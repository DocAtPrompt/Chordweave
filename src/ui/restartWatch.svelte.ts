import type { ProjectStore } from "../store/project.svelte";

/**
 * Abhängigkeiten des Neustarts der laufenden Wiedergabe (`App.svelte`): nur, was Klang oder Abspielbereich ändert –
 * die Klangsicht `soundItems` statt `items`, damit neu deuten (Tonartwechsel) nicht neu startet (Taktartwechsel
 * dagegen schon). Bereichsgrenzen,
 * Loop-Schalter und Patterns als primitive Ableitungen: die Getter `playRange`/`loopRange` lesen `items` (Länge), ein
 * direkt gelesener Getter machte den Effekt also wieder von jedem neuen items-Array abhängig; eine Ableitung gibt
 * nur bei geändertem Wert weiter. Im Komponenten- bzw. Effekt-Kontext anlegen; die zurückgegebene Funktion liest
 * alle Abhängigkeiten (im `$effect` aufrufen).
 */
export function restartDependencies(project: ProjectStore): () => void {
  const start = $derived(project.playRange.start);
  const end = $derived(project.playRange.end);
  const loop = $derived(project.loop.enabled);
  const patterns = $derived(JSON.stringify(project.patterns));
  const defaultPatternId = $derived(project.defaultPatternId);
  // Anfangstaktart: verschiebt Takte und damit die Pattern-Ausrichtung; Wechsel am Akkord stecken in soundItems.
  const meter = $derived(JSON.stringify(project.meter));
  return () => void [project.soundItems, start, end, loop, patterns, defaultPatternId, meter];
}
