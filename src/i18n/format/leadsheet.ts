import type { Meter } from "../../meter";
import type { LeadsheetLabel } from "../../notation/leadsheet";
import type { Key } from "../../theory/scales";
import type { Fmt } from "../fmt";
import { keyText } from "./key";
import { meterText } from "./meter";

/**
 * Kopfzeile des Leadsheets: „C Dur · 96 BPM · 4/4“ / “C major · 96 BPM · 4/4”; mit Tonartwechseln „C Dur mit
 * Tonartwechseln · …“ (Tonart = Anfangstonart), mit Taktartwechseln „… · 4/4 mit Taktartwechseln“ (Anfangstaktart).
 */
export function leadsheetMeta(f: Fmt, key: Key, bpm: number, meter: Meter, changes = false, meterChanges = false): string {
  const k = changes ? f.t("leadsheet.keyWithChanges", { key: keyText(f, key) }) : keyText(f, key);
  const time = meterText(f, meter);
  return f.t("leadsheet.meta", {
    key: k, bpm: Math.round(bpm), time: meterChanges ? f.t("leadsheet.timeWithChanges", { time }) : time,
  });
}

/** Zeilen unter dem Akkord: Stufe und Kurzform (Funktion bzw. Art), z. B. ["V7/ii", "Zwischendom."]. */
export function leadsheetLabelText(f: Fmt, label: LeadsheetLabel): [string, string] {
  return [label.roman, label.tag ? f.t(`leadsheet.tags.${label.tag}`) : ""];
}
