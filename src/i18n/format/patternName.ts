import { MESSAGES, dynKey, type Fmt } from "../fmt";
import { LOCALES } from "../types";

/**
 * Anzeigename eines Patterns: Gespeichert wird der Name wörtlich. Entspricht er exakt dem Namen einer Pattern-Vorlage
 * in irgendeiner Sprache, erscheint der Vorlagenname der aktuellen Sprache; sonst der gespeicherte Name.
 */
export function displayPatternName(f: Fmt, name: string): string {
  for (const locale of LOCALES) {
    const presets: Record<string, string> = MESSAGES[locale].presets;
    const id = Object.keys(presets).find((k) => presets[k] === name);
    if (id) return f.t(dynKey(`presets.${id}`));
  }
  return name;
}
