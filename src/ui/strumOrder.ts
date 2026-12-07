import type { Grip, Instrument } from "../fretboard";

/**
 * Klingende Töne eines Griffs in Saitenreihenfolge – so wird er geschlagen (Griffbild ▶): Gitarre tief → hoch,
 * Ukulele G C E A von oben nach unten (hohes G zuerst, also nicht nach Tonhöhe).
 */
export function strumOrder(grip: Pick<Grip, "frets">, instrument: Instrument): number[] {
  return grip.frets.flatMap((f, s) => (f === null ? [] : [instrument.strings[s] + f]));
}
