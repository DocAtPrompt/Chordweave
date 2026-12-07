import { MESSAGES, makeFmt, type Fmt } from "./fmt";
import { translate } from "./translate";
import type { Locale, MessageKey, Params } from "./types";

/** Aktuelle Sprache (Runes-Zustand: Templates, die t() aufrufen, aktualisieren sich beim Umschalten). */
export const i18n = $state({ locale: "de" as Locale });

export function t(key: MessageKey, params?: Params): string {
  return translate(MESSAGES[i18n.locale], i18n.locale, key, params);
}

/** Formatierer-Zugang für die aktuelle Sprache. */
export function fmt(): Fmt {
  return makeFmt(i18n.locale);
}

export function setLocale(locale: Locale): void {
  i18n.locale = locale;
  if (typeof document !== "undefined") document.documentElement.lang = locale;
}
