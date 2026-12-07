// Taktart-Bedienung: Auswahlliste, Hinweis im Dialog „Taktart ab hier …“, Längen-Anzeige, Lineal – reine Hilfen.
import { METERS, barBeats, countUnit, groupingsFor, groupsOf, isValidMeter, metersEqual, normalizeMeter, pulses, type Meter } from "../meter";
import { barIndexAt, barMap, meterAt, setMeterAt, startBeats, type Bar, type TimelineItem } from "../store/progression";

/** Alle wählbaren Taktarten in Normalform; bei 5/8 und 7/8 jede Gruppierung einzeln (Vorgabe zuerst). */
export function meterChoices(): Meter[] {
  return METERS.flatMap((m) => {
    const groupings = groupingsFor(m);
    return groupings.length > 1 ? groupings.map((groups) => normalizeMeter({ ...m, groups })) : [normalizeMeter(m)];
  });
}

/** Wert für `<option>`: „7/8“, mit abweichender Gruppierung „7/8:3+2+2“ (Normalform). */
export function meterValue(m: Meter): string {
  const n = normalizeMeter(m);
  const base = `${n.num}/${n.den}`;
  return n.groups ? `${base}:${n.groups.join("+")}` : base;
}

/** Wert ohne Gruppierung („7/8“) – Auswahl der Taktart im Dialog (Gruppierung getrennt). */
export function meterBaseValue(m: Meter): string {
  return meterValue({ num: m.num, den: m.den });
}

/** Gruppierung als Wert („3+2+2“); x/4 → "". */
export function groupsValue(m: Meter): string {
  return groupsOf(m)?.join("+") ?? "";
}

/** Andere Gruppierung (Wert aus `groupsValue`) für dieselbe Taktart; Ungültiges → Vorgabe. */
export function withGroups(m: Meter, value: string): Meter {
  return normalizeMeter({ num: m.num, den: m.den, groups: value.split("+").map(Number) });
}

/** Gegenstück zu `meterValue` (Normalform); unerlaubte Taktart → null, ungültige Gruppierung → Vorgabe. */
export function parseMeterValue(value: string): Meter | null {
  const match = /^(\d+)\/(\d+)(?::([\d+]+))?$/.exec(value);
  if (!match) return null;
  const meter = { num: Number(match[1]), den: Number(match[2]) } as Meter;
  if (!isValidMeter(meter)) return null;
  return normalizeMeter(match[3] ? { ...meter, groups: match[3].split("+").map(Number) } : meter);
}

/**
 * Wirkung von „Taktart ab hier …“ am Akkord index (berechnet am Ergebnis von `setMeterAt`, also mit den
 * Aufräumregeln): nichts ändert sich → „unchanged“; erster Akkord → Anfangstaktart („start“); der eigene Wechsel
 * entfällt (gleich der Taktart davor, Akkord ohnehin auf einem Taktanfang) → „merge“; Akkord bisher mitten in einem
 * Takt → mit ihm beginnt ein Takt, der davor wird verkürzt (auch bei gleicher Taktart: „Taktanfang hier“) →
 * „shortens“ (shortBeats Viertel, before = seine Taktart); sonst beginnt ein neuer Abschnitt.
 */
export type MeterChangeHint =
  | { kind: "unchanged" | "start" | "merge" | "newSection" }
  | { kind: "shortens"; shortBeats: number; before: Meter };

export function meterChangeHint(items: TimelineItem[], startMeter: Meter, index: number, meter: Meter): MeterChangeHint {
  if (index <= 0) return metersEqual(meterAt(items, startMeter, index), meter) ? { kind: "unchanged" } : { kind: "start" };
  const own = items[index]?.meter;
  const after = setMeterAt(items, startMeter, index, meter);
  const set = after.items[index]?.meter;
  if (!set) return { kind: own ? "merge" : "unchanged" };
  if (own && metersEqual(own, set)) return { kind: "unchanged" };
  const start = startBeats(items)[index];
  // Begann der Akkord schon einen Takt, verkürzt der Wechsel nichts (ein verkürzter Takt davor bleibt, wie er ist).
  if (barMap(items, startMeter).some((b) => b.start === start)) return { kind: "newSection" };
  const bars = barMap(after.items, after.startMeter);
  const prev = bars[barIndexAt(bars, start) - 1];
  return prev?.short ? { kind: "shortens", shortBeats: prev.length, before: prev.meter } : { kind: "newSection" };
}

/** Länge in Zählzeit-Einheiten der Taktart (x/4 Viertel, x/8 Achtel). */
export function lengthUnits(beats: number, meter: Meter): number {
  return beats / countUnit(meter);
}

/** Ein weiterer, voller Takt der Taktart ab start. */
function fullBar(start: number, meter: Meter): Bar {
  return { start, length: barBeats(meter), meter, short: false, pulses: pulses(meter).map((p) => start + p) };
}

/**
 * Takte des Lineals: die Takt-Abbildung, mit Takten der letzten Taktart auf mindestens minBars aufgefüllt, plus ein
 * leerer Takt dahinter (Platz zum Anfügen).
 */
export function rulerBars(bars: readonly Bar[], minBars: number): Bar[] {
  const out = [...bars];
  const last = () => out[out.length - 1];
  while (out.length < minBars + 1 || out.length < bars.length + 1) out.push(fullBar(last().start + last().length, last().meter));
  return out;
}

/**
 * Loop-Zelle im Lineal (Ziehen setzt den Loop zellenweise): die Zählzeit-Einheit des Takts ab seinem Anfang, höchstens
 * bis zum Taktende; vor dem Anfang die erste Zelle, hinter dem Lineal Zellen der letzten Taktart.
 */
export function loopCell(bars: readonly Bar[], beat: number): { start: number; end: number } {
  const b = Math.max(0, beat);
  if (!bars.length) return { start: 0, end: 1 };
  let bar = bars[barIndexAt(bars, b)];
  const end = bar.start + bar.length;
  if (b >= end) {
    const len = barBeats(bar.meter);
    bar = fullBar(end + Math.floor((b - end) / len) * len, bar.meter);
  }
  const unit = countUnit(bar.meter);
  const start = bar.start + Math.floor((b - bar.start) / unit) * unit;
  return { start, end: Math.min(start + unit, bar.start + bar.length) };
}
