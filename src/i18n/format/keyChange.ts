import type { Analysis } from "../../theory/analysis";
import type { Key } from "../../theory/scales";
import type { Fmt } from "../fmt";
import { keyText } from "./key";

/** Fähnchen bzw. Hinweis an einem Tonartwechsel: „→ G Dur“ / „→ G major“ (Tonart wie `keyText`). */
export function keyChangeMark(f: Fmt, key: Key): string {
  return f.t("keyChanges.mark", { key: keyText(f, key) });
}

/** Tonart-Zeile des Inspektors: geltende Tonart bzw. bei einem Wechsel am Akkord „vorige → neue“. */
export function keyLineText(f: Fmt, key: Key, changedFrom: Key | null): string {
  return changedFrom
    ? f.t("keyChanges.changeLine", { from: keyText(f, changedFrom), to: keyText(f, key) })
    : f.t("keyChanges.keyLine", { key: keyText(f, key) });
}

/** Doppeldeutung eines Wechselakkords (`pivotAnalysis`): „vi in C Dur = ii in G Dur“. */
export function pivotText(f: Fmt, pivot: { before: Analysis; after: Analysis }, prevKey: Key, key: Key): string {
  return f.t("keyChanges.pivot", {
    before: pivot.before.roman, from: keyText(f, prevKey), after: pivot.after.roman, to: keyText(f, key),
  });
}
