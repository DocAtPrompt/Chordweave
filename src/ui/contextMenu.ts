// Rechte Maustaste: das Browser-Kontextmenü nur dort, wo man Text bearbeitet.

/** input-Arten mit Texteingabe (auch Zahlenfelder): dort bleiben Kopieren/Einfügen im Browser-Menü erreichbar. */
const TEXT_INPUTS = new Set(["text", "number", "search", "email", "url", "password", "tel"]);

/**
 * Darf der Browser hier sein Kontextmenü zeigen? Nur in Text-/Zahlenfeldern, Textbereichen und bearbeitbaren
 * Inhalten (isContentEditable gilt auch für Kind-Elemente); sonst unterdrückt es der globale Handler. Eigene Menüs
 * (Quintenzirkel, „Auf Pad legen …“) öffnen ihre Komponenten selbst.
 */
export function allowsNativeContextMenu(el: { tagName: string; type?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") return TEXT_INPUTS.has((el.type || "text").toLowerCase());
  return false;
}
