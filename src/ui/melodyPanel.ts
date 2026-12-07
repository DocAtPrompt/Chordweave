// Reiter „Melodie“, rein: welche Ansicht gilt.
import type { KeyHintScope } from "../store/harmonize";
import { barIndexAt, startBeats, type Bar, type TimelineItem } from "../store/progression";
import { slotSymbol } from "../theory";

/**
 * Ansicht des Reiters: Hinweis im alten Projekt bzw. ohne Melodie; „single“ = Ansicht B (ein einzelnes Element gewählt:
 * nur die Alternativen); „range“ = Ansicht A (Bereich gewählt oder nichts: Tonart-Hinweis und die fünf Varianten).
 */
export type MelodyPanelView = "legacy" | "noMelody" | "single" | "range";

export function melodyPanelView(s: { legacy: boolean; hasMelody: boolean; hasRange: boolean; selectionCount: number }): MelodyPanelView {
  if (s.legacy) return "legacy";
  if (!s.hasMelody) return "noMelody";
  if (s.selectionCount === 1) return "single";
  return s.hasRange ? "range" : "noMelody";
}

/**
 * Geltungsbereich beim Übernehmen des Tonart-Hinweises: die Wahl, solange sie zum selben Hinweis-Bereich gehört; sonst
 * die Vorgabe (deckt der Bereich nur einen Teil des Abschnitts ab → nur der Bereich, sonst der Abschnitt).
 */
export function keyHintScopeOf(
  hint: { from: number; to: number; partial: boolean }, chosen: { id: string; scope: KeyHintScope } | null,
): KeyHintScope {
  return chosen && chosen.id === keyHintScopeId(hint) ? chosen.scope : hint.partial ? "range" : "section";
}

/** Schlüssel der Wahl je Hinweis-Bereich. */
export const keyHintScopeId = (hint: { from: number; to: number }) => `${hint.from}-${hint.to}`;

/**
 * Akkordfolge einer Variante als Text: alle Elemente des Bereichs der Folge nach dem Ersetzen (`items[from..to]`), auch
 * festgenagelte Akkorde, die stehen bleiben, und N.C. – angezeigt wie in der Timeline, Taktstriche nach der
 * Takt-Abbildung (Längen sowie Tonart- und Taktartwechsel bleiben beim Harmonisieren an ihrer Stelle, also auch die
 * Takte).
 */
export function variantText(items: readonly TimelineItem[], from: number, to: number, bars: readonly Bar[]): string {
  const starts = startBeats(items as TimelineItem[]);
  let lastBar = -1;
  const parts: string[] = [];
  for (let i = from; i <= to; i++) {
    const b = barIndexAt(bars, starts[i]);
    parts.push(`${lastBar >= 0 && b !== lastBar ? "| " : ""}${slotSymbol(items[i].chord)}`);
    lastBar = b;
  }
  return parts.join(" ");
}
