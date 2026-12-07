import type { Fmt } from "../fmt";

/** Tempo in punktierten Vierteln: „♩. = 80“, nicht ganzzahlig mit einer Nachkommastelle („♩. = 66,7“). */
export function dottedTempoText(f: Fmt, bpm: number): string {
  const v = Math.round(bpm * 10) / 10;
  return f.t("meterSound.dottedTempo", { bpm: f.num(v, Number.isInteger(v) ? 0 : 1) });
}
