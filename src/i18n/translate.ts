import type { Locale, MessageKey, Messages, Params, Plural } from "./types";

function isPlural(v: unknown): v is Plural {
  return typeof v === "object" && v !== null && typeof (v as Plural).one === "string" && typeof (v as Plural).other === "string";
}

/** Text bzw. Pluralobjekt zum Punkt-Pfad; undefined, wenn es keinen gibt. */
export function lookup(msgs: Messages, key: string): string | Plural | undefined {
  let cur: unknown = msgs;
  for (const part of key.split(".")) {
    if (typeof cur !== "object" || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === "string" || isPlural(cur) ? cur : undefined;
}

const rules = new Map<Locale, Intl.PluralRules>();

function pluralRules(locale: Locale): Intl.PluralRules {
  let r = rules.get(locale);
  if (!r) {
    r = new Intl.PluralRules(locale);
    rules.set(locale, r);
  }
  return r;
}

/** Text mit eingesetzten Platzhaltern; unbekannter Schlüssel → der Schlüssel selbst (Sicherheitsnetz). */
export function translate(msgs: Messages, locale: Locale, key: MessageKey, params: Params = {}): string {
  const entry = lookup(msgs, key);
  if (entry === undefined) return key;
  const text = typeof entry === "string" ? entry : pluralRules(locale).select(Number(params.count)) === "one" ? entry.one : entry.other;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
}

/** Namen aller Platzhalter eines Textes, sortiert (mit Wiederholungen). */
export function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}
