import { pretty, spellPc, type Key, type MelodyFit, type MelodyTone } from "../../theory";
import type { Fmt } from "../fmt";

/** Intervall sprachneutral mit ♭/♯ („♭9“, „♯11“, „𝄫7“ als „♭♭7“). */
export function melodyToneText(tone: MelodyTone): string {
  return tone.replace(/b/g, "♭").replace(/#/g, "♯");
}

/** Melodienote mit Schreibweise der Tonart und Oktave (MIDI 60 = C4, international: B statt H). */
export function melodyNoteName(pitch: number, key: Key): string {
  return `${pretty(spellPc(((pitch % 12) + 12) % 12, key))}${Math.floor(pitch / 12) - 1}`;
}

/** Bewertung einer Melodienote als Satz („F5 über C: 11 reibt mit 3 (auf der Eins)“); `chord` = angezeigtes Symbol. */
export function melodyFitText(f: Fmt, fit: MelodyFit, pitch: number, chord: string, key: Key): string {
  const base = { note: melodyNoteName(pitch, key), chord, tone: melodyToneText(fit.tone) };
  switch (fit.kind) {
    case "chordTone":
      return f.t("melodyFit.chordTone", base);
    case "tension":
      return f.t("melodyFit.tension", base);
    case "passing":
      return f.t(`melodyFit.passing.${fit.motion}`, base);
    case "friction":
      return f.t(`melodyFit.friction.${fit.cause}`, {
        ...base,
        against: fit.against ? melodyToneText(fit.against) : "",
        weight: f.t(`melodyFit.weights.${fit.weight}`),
      });
  }
}

/**
 * Tooltip des Hinweises „≈“ am Akkord: Überschrift mit Anzahl und je Reibung eine Zeile. `chord` = angezeigtes Symbol
 * des Akkords (`shownSymbol`), `key` = Tonart am Akkord. Leer ohne Reibungen.
 */
export function melodyFrictionsText(
  f: Fmt, frictions: readonly (MelodyFit & { pitch: number })[], chord: string, key: Key,
): string {
  if (!frictions.length) return "";
  return [
    f.t("melodyFit.list", { count: frictions.length }),
    ...frictions.map((fr) => melodyFitText(f, fr, fr.pitch, chord, key)),
  ].join("\n");
}
