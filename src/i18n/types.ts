import type { de } from "./de";

export type Locale = "de" | "en";
export const LOCALES: readonly Locale[] = ["de", "en"];

/** Pluralform: `count` wählt über Intl.PluralRules zwischen `one` und `other`. */
export interface Plural {
  one: string;
  other: string;
}

type Widen<T> = T extends string ? string : T extends Plural ? Plural : { [K in keyof T]: Widen<T[K]> };

/** Form aller Texte; Englisch muss genau diese Schlüssel haben. */
export type Messages = Widen<typeof de>;

/** Punkt-Pfad zu einem Text, z. B. "header.saveAs". */
export type MessageKey<T = Messages> = {
  [K in keyof T & string]: T[K] extends string | Plural ? K : `${K}.${MessageKey<T[K]>}`;
}[keyof T & string];

export type Params = Record<string, string | number>;
