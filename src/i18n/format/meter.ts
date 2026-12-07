import { countUnit, meterLabel, type Meter } from "../../meter";
import type { Fmt } from "../fmt";

/** Taktart: „7/8“, mit wählbarer Gruppierung „7/8 (2+2+3)“ (Kopfleiste, Fähnchen, Dialog). */
export function meterText(f: Fmt, meter: Meter): string {
  const l = meterLabel(meter);
  return l.groups
    ? f.t("meters.labelGrouped", { num: l.num, den: l.den, groups: l.groups.join("+") })
    : f.t("meters.label", { num: l.num, den: l.den });
}

/** Taktart ohne Gruppierung: „7/8“ (Auswahl der Taktart im Dialog, Gruppierung getrennt). */
export function meterBaseText(f: Fmt, meter: Meter): string {
  return f.t("meters.label", { num: meter.num, den: meter.den });
}

/** Hinweis am Fähnchen eines Taktartwechsels. */
export function meterMarkHint(f: Fmt, meter: Meter): string {
  return f.t("meters.markHint", { meter: meterText(f, meter) });
}

/** Länge als Zahl der Zählzeit-Einheiten (x/4 Viertel, x/8 Achtel); Bruchteile mit einer Nachkommastelle. */
export function lengthNumber(f: Fmt, beats: number, meter: Meter): string {
  const n = beats / countUnit(meter);
  return f.num(n, Number.isInteger(n) ? 0 : 1);
}

/** Länge mit Einheit: „6 Achtel“ / „3 quarters“. */
export function lengthText(f: Fmt, beats: number, meter: Meter): string {
  const count = beats / countUnit(meter);
  return f.t(meter.den === 8 ? "meters.units.eighth" : "meters.units.quarter", { count, n: lengthNumber(f, beats, meter) });
}

/** Hinweis an einem verkürzten Takt des Lineals (Taktnummer ab 1). */
export function shortBarText(f: Fmt, barNumber: number, bar: { length: number; meter: Meter }): string {
  return f.t("meters.shortBar", { bar: barNumber, meter: meterText(f, bar.meter), length: lengthText(f, bar.length, bar.meter) });
}

/**
 * Titel der Timeline mit der Länge in Vierteln („Timeline · 3,5 Beats“): auch halbe Viertel, daher als formatierte Zahl
 * (Plural wählt bei Bruchteilen ohnehin „other“).
 */
export function timelineTitle(f: Fmt, beats: number): string {
  return f.t("timeline.title", { count: f.num(beats, Number.isInteger(beats) ? 0 : 1) });
}
