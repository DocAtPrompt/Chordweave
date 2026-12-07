// Spalten des Inspektors, rein: aus der gemessenen Inhaltsbreite (nicht der Fensterbreite – der Inspektor sitzt in
// „breit“ unter der Timeline, in „mittel“/„schmal“ im Reiterbereich).

/** Ab dieser Inhaltsbreite drei Spalten: „Was ist das?“ · „Ändern“ · „Anschauen“. */
export const INSPECTOR_THREE = 980;
/** Ab dieser Inhaltsbreite zwei Spalten: links „Was ist das?“ über „Ändern“, rechts „Anschauen“. */
export const INSPECTOR_TWO = 640;
/** Klaviatur mit 10 px je weißer Taste (36 weiße Tasten, `keyboardRange`). */
export const KEYS_MIN = 360;
/** Größte Breite der zweiten Darstellung (Noten | Gitarre | Ukulele, `InspectorDisplay`). */
export const DISPLAY_MAX = 220;
/** Abstand zwischen Klaviatur und zweiter Darstellung, wenn sie nebeneinander stehen. */
export const VIEWS_GAP = 12;

export type InspectorColumns = 1 | 2 | 3;

export function inspectorColumns(width: number): InspectorColumns {
  if (!(width >= INSPECTOR_TWO)) return 1;
  return width >= INSPECTOR_THREE ? 3 : 2;
}

/**
 * Anordnung: Spaltenzahl und ob Klaviatur und zweite Darstellung nebeneinander stehen – nur einspaltig, wenn beide in
 * voller Breite passen (Klaviatur mit ≥ 10 px je weißer Taste: 36 × 10 + 220 + 12 = 592 px); in zwei und drei Spalten
 * untereinander.
 */
export function inspectorArrangement(width: number): { columns: InspectorColumns; sideBySide: boolean } {
  const columns = inspectorColumns(width);
  return { columns, sideBySide: columns === 1 && width >= KEYS_MIN + DISPLAY_MAX + VIEWS_GAP };
}
