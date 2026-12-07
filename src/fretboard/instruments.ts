/** Saiteninstrument in Standardstimmung. */
export interface Instrument {
  id: "guitar" | "ukulele";
  /** Leersaiten als MIDI-Töne, in Saitenreihenfolge von der tiefsten (bzw. bei der Ukulele der obersten) Saite. */
  strings: readonly number[];
  /** Höchster greifbarer Bund. */
  maxFret: number;
  /** Tiefster klingender Ton muss Grundton bzw. Slash-Bass sein (Gitarre). */
  requireBass: boolean;
}

/** Gitarre: E2 A2 D3 G3 B3 E4, Bünde 0–15. */
export const GUITAR: Instrument = { id: "guitar", strings: [40, 45, 50, 55, 59, 64], maxFret: 15, requireBass: true };

/** Ukulele mit hohem G: G4 C4 E4 A4, Bünde 0–12. */
export const UKULELE: Instrument = { id: "ukulele", strings: [67, 60, 64, 69], maxFret: 12, requireBass: false };

export type InstrumentId = Instrument["id"];

/** Alle Instrumente nach ID (Projektdatei, Einstellungen). */
export const INSTRUMENTS: Readonly<Record<InstrumentId, Instrument>> = { guitar: GUITAR, ukulele: UKULELE };
