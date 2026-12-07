import type { Analysis } from "../../theory/analysis";
import { chordSymbol } from "../../theory/chords";
import { dynKey, type Fmt } from "../fmt";

/** Erklärung eines Akkords in der Tonart. Der Typ prüft, dass es zu jeder Art einen Text gibt. */
export function analysisText(f: Fmt, a: Analysis): string {
  return f.t(`analysis.${a.kind}`, {
    roman: a.roman,
    func: a.func ? f.t(`functions.${a.func}`) : "",
    target: a.target ? chordSymbol(a.target) : "",
    replaces: a.replaces ? chordSymbol(a.replaces) : "",
    source: a.source ? f.t(dynKey(`scalesInline.${a.source}`)) : "",
  });
}
