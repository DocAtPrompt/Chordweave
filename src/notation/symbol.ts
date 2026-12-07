/** SMuFL-Zeichen für Akkordsymbole (Bravura, „csym…“), wie sie VexFlows ChordSymbol verwendet. */
const SMUFL: Readonly<Record<string, string>> = {
  "♭": "", // csymAccidentalFlat
  "♯": "", // csymAccidentalSharp
  "𝄪": "", // csymAccidentalDoubleSharp
  "𝄫": "", // csymAccidentalDoubleFlat
  "°": "", // csymDiminished
  "ø": "", // csymHalfDiminished
};

/** Akkordsymbol für VexFlow: ♭ ♯ 𝄪 𝄫 ° ø als SMuFL-Akkordzeichen, alles andere unverändert (Text-Schrift). */
export function smuflChordText(symbol: string): string {
  return [...symbol].map((c) => SMUFL[c] ?? c).join("");
}
