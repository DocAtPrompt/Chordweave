import { hasMajorThird, type Key } from "./scales";

export type HarmonicFunction = "T" | "S" | "D";

// Index = Halbtonabstand des Grundtons zur Tonika.
// Dur: ♭VI und ♭VII sind geborgte Subdominanten, ♭III bleibt Tonika-Ersatz.
const MAJOR_LIKE: HarmonicFunction[] = ["T", "S", "S", "T", "T", "S", "D", "D", "S", "T", "S", "D"];
// Moll: ♭VI ist Subdominante, ♭VII (subtonal) dominantisch. Die große Terz (Halbton 4, z. B. C♯ in a-Moll)
// kommt nur geborgt bzw. als V/iv vor und wirkt dominantisch. Die große Sexte (Halbton 9, z. B. F♯ in a,
// B° in D-Dorisch) steht der Subdominante nahe (vi° ≈ IV7 ohne Grundton).
const MINOR_LIKE: HarmonicFunction[] = ["T", "S", "S", "T", "D", "S", "D", "D", "S", "S", "D", "D"];

export function isMajorLike(key: Key): boolean {
  return hasMajorThird(key.scale);
}

/** Funktion einer Stufe relativ zur Tonika; die Tabelle hängt vom Modus der Tonart ab. */
export function functionOf(semisFromTonic: number, key: Key): HarmonicFunction {
  const table = isMajorLike(key) ? MAJOR_LIKE : MINOR_LIKE;
  return table[((semisFromTonic % 12) + 12) % 12];
}
