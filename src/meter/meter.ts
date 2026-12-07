/**
 * Taktarten – rein, ohne Importe aus anderen Modulen. Alle Längen in Vierteln (interne Einheit
 * der App); Achtel = ½.
 */

/** Nenner: Viertel- bzw. Achtel-Takte (2 und 16 bewusst nicht). */
export type MeterDen = 4 | 8;

/**
 * Taktart. `groups` = Achtel-Gruppierung (Summe = num), nur bei x/8 von Bedeutung; in der Normalform
 * (`normalizeMeter`) fehlt sie bei x/4 und wenn sie der Vorgabe entspricht.
 */
export interface Meter {
  num: number;
  den: MeterDen;
  groups?: number[];
}

/** Erlaubte Zähler je Nenner. */
export const METER_NUMS: Record<MeterDen, readonly number[]> = { 4: [2, 3, 4, 5, 6, 7], 8: [5, 6, 7, 9, 12] };

/** Alle erlaubten Taktarten (Normalform, Vorgabe-Gruppierung) in Anzeige-Reihenfolge. */
export const METERS: readonly Meter[] = ([4, 8] as const).flatMap((den) => METER_NUMS[den].map((num) => ({ num, den })));

export const DEFAULT_METER: Meter = { num: 4, den: 4 };

/** Wählbare Gruppierungen je Achtel-Takt (die erste ist die Vorgabe; 6/8, 9/8, 12/8 fest). */
const GROUPINGS: Record<number, readonly (readonly number[])[]> = {
  5: [[3, 2], [2, 3]],
  6: [[3, 3]],
  7: [[2, 2, 3], [2, 3, 2], [3, 2, 2]],
  9: [[3, 3, 3]],
  12: [[3, 3, 3, 3]],
};

/** Zähler und Nenner erlaubt (die Gruppierung prüft das nicht – sie wird normalisiert). */
export function isValidMeter(m: Meter): boolean {
  return (m.den === 4 || m.den === 8) && METER_NUMS[m.den].includes(m.num);
}

/** Wählbare Gruppierungen (Kopien); x/4 → keine. */
export function groupingsFor(m: Meter): number[][] {
  return m.den === 8 ? (GROUPINGS[m.num] ?? []).map((g) => [...g]) : [];
}

/** Vorgabe-Gruppierung; x/4 → null. */
export function defaultGroups(m: Meter): number[] | null {
  return m.den === 8 && GROUPINGS[m.num] ? [...GROUPINGS[m.num][0]] : null;
}

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Wirksame Gruppierung (ungültige → Vorgabe); x/4 → null. */
export function groupsOf(m: Meter): number[] | null {
  const options = groupingsFor(m);
  if (!options.length) return null;
  return (m.groups && options.find((g) => sameList(g, m.groups!))) ?? options[0];
}

/**
 * Normalform (neues Objekt): Gruppierung nur, wenn wählbar und von der Vorgabe verschieden; ungültige Gruppierung →
 * Vorgabe; x/4 ohne Gruppierung. Unerlaubte Taktart → 4/4 (Sicherheitsnetz; Datei und Store lassen keine zu).
 */
export function normalizeMeter(m: Meter): Meter {
  if (!isValidMeter(m)) return { ...DEFAULT_METER };
  const groups = groupsOf(m);
  const def = defaultGroups(m);
  return groups && def && !sameList(groups, def) ? { num: m.num, den: m.den, groups } : { num: m.num, den: m.den };
}

/** true, wenn m schon in Normalform ist (dann gibt `normalizeMeter` ein gleiches Objekt zurück). */
export function isNormalMeter(m: Meter): boolean {
  const n = normalizeMeter(m);
  return n.num === m.num && n.den === m.den && (n.groups ? !!m.groups && sameList(n.groups, m.groups) : m.groups === undefined);
}

/** Gleiche Taktart inkl. wirksamer Gruppierung. */
export function metersEqual(a: Meter, b: Meter): boolean {
  if (a === b) return true;
  if (a.num !== b.num || a.den !== b.den) return false;
  const ga = groupsOf(a);
  const gb = groupsOf(b);
  return ga === null || gb === null ? ga === gb : sameList(ga, gb);
}

/** Taktlänge in Vierteln: num × 4 / den (7/8 = 3½). */
export function barBeats(m: Meter): number {
  return (m.num * 4) / m.den;
}

/** Zählzeit-Einheit in Vierteln (Längen-Anzeige, Raster): x/4 = 1, x/8 = ½. */
export function countUnit(m: Meter): number {
  return 4 / m.den;
}

/**
 * Zählzeiten in Vierteln ab Taktanfang: x/4 jede Viertel; x/8 die Gruppenanfänge (6/8, 9/8, 12/8 also die
 * punktierten Viertel).
 */
export function pulses(m: Meter): number[] {
  const groups = groupsOf(m);
  if (!groups) return Array.from({ length: m.num }, (_, i) => (i * 4) / m.den);
  const out: number[] = [];
  let t = 0;
  for (const g of groups) {
    out.push(t / 2);
    t += g;
  }
  return out;
}

/**
 * Takt in 1 bzw. 2 Teile (Vorlagen, Generator, Aufnahme-Raster ½ Takt): 2 Teile teilen an der Zählzeit, die der
 * Taktmitte am nächsten liegt, bei Gleichstand an der späteren (6/8 → 1½ + 1½, 3/4 → 2 + 1, 7/8 2+2+3 → 2 + 1½,
 * 5/8 3+2 → 1½ + 1).
 */
export function splitBar(m: Meter, parts: 1 | 2): number[] {
  const bar = barBeats(m);
  if (parts === 1) return [bar];
  const half = bar / 2;
  let at = bar;
  for (const p of pulses(m)) {
    if (p > 0 && (at === bar || Math.abs(p - half) <= Math.abs(at - half))) at = p;
  }
  return [at, bar - at];
}

/**
 * Schwere Zählzeit (Nebenschwerpunkt nach der Eins) in Vierteln ab Taktanfang, null = keine. Regel (Taktlehre):
 * zusammengesetzte Taktarten haben einen Nebenschwerpunkt an der Teilung des Takts nach `splitBar` – 4/4 Zählzeit 3,
 * 6/4 Zählzeit 4, 6/8 die zweite, 12/8 die dritte Gruppe; ungerade an der Teilung, die der Taktmitte am nächsten liegt
 * (5/4 = 3 + 2 → Zählzeit 4, 7/4 → 5, 5/8 und 7/8 nach Gruppierung). Keine schwere Zählzeit haben einfache Taktarten
 * mit weniger als vier Zählzeit-Einheiten (2/4, 3/4) und dreiteilige aus drei gleichen Zählzeiten (3/4, 9/8).
 */
export function strongPulse(m: Meter): number | null {
  const ps = pulses(m);
  if (barBeats(m) / countUnit(m) < 4) return null;
  if (ps.length === 3 && ps[1] - ps[0] === ps[2] - ps[1] && barBeats(m) - ps[2] === ps[1]) return null;
  const [at] = splitBar(m, 2);
  return at < barBeats(m) ? at : null;
}

/** Länge auf die Zählzeit-Einheit gerundet, mindestens eine Einheit (Ungültiges → eine Einheit; ohne Obergrenze). */
export function snapBeats(beats: number, m: Meter): number {
  const unit = countUnit(m);
  if (!Number.isFinite(beats)) return unit;
  return Math.max(unit, Math.round(beats / unit) * unit);
}

/** Strukturierte Beschriftung (Text in i18n): Gruppierung nur bei Taktarten mit wählbarer Gruppierung (5/8, 7/8). */
export interface MeterLabel {
  num: number;
  den: MeterDen;
  groups: number[] | null;
}

export function meterLabel(m: Meter): MeterLabel {
  return { num: m.num, den: m.den, groups: groupingsFor(m).length > 1 ? groupsOf(m) : null };
}
