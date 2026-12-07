import type { Extension } from "../../theory/chords";
import type { Fmt } from "../fmt";

const ordinalRules = new Map<string, Intl.PluralRules>();
/** Ordinal-Kategorie → Textform (nicht one/other: solche Objekte gelten in i18n als Plural). */
const ORDINAL_FORM: Partial<Record<Intl.LDMLPluralRule, "st" | "nd" | "rd" | "th">> = { one: "st", two: "nd", few: "rd" };

/** Bundangabe im Griffbild: „5. Bund“ / “5th fret” (englische Ordnungszahl über Intl.PluralRules). */
export function fretText(f: Fmt, n: number): string {
  let rules = ordinalRules.get(f.locale);
  if (!rules) {
    rules = new Intl.PluralRules(f.locale, { type: "ordinal" });
    ordinalRules.set(f.locale, rules);
  }
  const form = ORDINAL_FORM[rules.select(n)] ?? "th";
  return f.t(`display.fret.${form}`, { n });
}

/** Weggelassene Optionen beim Rückfall: „vereinfacht: ohne 11, 13“ / “simplified: without ♭9”. */
export function simplifiedText(f: Fmt, omitted: readonly Extension[]): string {
  const options = omitted.map((e) => e.replace("b", "♭").replace("#", "♯")).join(", ");
  return f.t("display.simplified", { options });
}
