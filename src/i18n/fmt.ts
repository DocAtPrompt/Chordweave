import { de } from "./de";
import { en } from "./en";
import { translate } from "./translate";
import type { Locale, MessageKey, Messages, Params } from "./types";

export const MESSAGES: Record<Locale, Messages> = { de, en };

/** Alles, was ein Formatierer braucht: Sprache, Texte, Zahlen. */
export interface Fmt {
  locale: Locale;
  t(key: MessageKey, params?: Params): string;
  /** Dezimalzahl mit fester Nachkommazahl in der Schreibweise der Sprache (44,1 / 44.1). */
  num(n: number, digits?: number): string;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

export function makeFmt(locale: Locale): Fmt {
  const msgs = MESSAGES[locale];
  return {
    locale,
    t: (key, params) => translate(msgs, locale, key, params),
    num(n, digits = 0) {
      const id = `${locale}|${digits}`;
      let nf = numberFormats.get(id);
      if (!nf) {
        nf = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
        numberFormats.set(id, nf);
      }
      return nf.format(n);
    },
  };
}

/**
 * Schlüssel aus einer ID (z. B. `scales.${id}`). Der Typ kann das nicht prüfen – jede Tabelle mit dynamischen
 * Schlüsseln braucht deshalb einen Vollständigkeitstest (alle IDs haben in beiden Sprachen einen Text).
 */
export function dynKey(key: string): MessageKey {
  return key as MessageKey;
}
