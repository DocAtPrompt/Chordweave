/** Standardbereich der Inspektor-Klaviatur: C2–C7 (36 weiße Tasten, Layout-Test `inspectorLayout`). */
export const KEYBOARD_LOW = 36;
export const KEYBOARD_HIGH = 96;
/** Tiefste Taste (A0, wie der tiefste Basston). */
const FLOOR = 21;
const BLACK = new Set([1, 3, 6, 8, 10]);

/**
 * Bereich der Inspektor-Klaviatur für die Töne notes: Standard C2–C7; liegt ein Ton tiefer (Jazz/Pop legt den Bass bis
 * G1), rückt der Bereich bei gleicher Breite (36 weiße Tasten, 5 Oktaven) an das C unter dem tiefsten Ton (bzw. A0);
 * reichen die Töne dann oben darüber hinaus, wird oben erweitert (bis zur nächsten weißen Taste).
 */
export function keyboardRange(notes: readonly number[]): { low: number; high: number } {
  if (!notes.length) return { low: KEYBOARD_LOW, high: KEYBOARD_HIGH };
  const lowest = Math.min(...notes);
  if (lowest >= KEYBOARD_LOW) return { low: KEYBOARD_LOW, high: KEYBOARD_HIGH };
  const c = lowest - (((lowest % 12) + 12) % 12);
  const low = Math.max(FLOOR, c);
  // gleiche Breite: von C aus fünf Oktaven, von A0 aus bis A5 (je 36 weiße Tasten)
  let high = low === c ? low + 60 : 81;
  const highest = Math.max(...notes);
  if (highest > high) high = BLACK.has(highest % 12) ? highest + 1 : highest;
  return { low, high };
}
