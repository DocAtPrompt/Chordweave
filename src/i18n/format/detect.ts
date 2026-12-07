import type { DetectionLabel } from "../../theory/detect";
import { dynKey, type Fmt } from "../fmt";

/** Anzeige der Erkennung: Akkordsymbol („C/E“), Tonname („C“) oder Intervall über dem Bass („C (große Terz)“). */
export function detectionText(f: Fmt, l: DetectionLabel): string {
  switch (l.kind) {
    case "chord":
      return l.symbol;
    case "note":
      return l.note;
    case "interval":
      return `${l.note} (${intervalText(f, l.interval)})`;
  }
}

/** Name eines Intervalls 1–11 Halbtöne („große Terz“ / „major third“). */
export function intervalText(f: Fmt, semitones: number): string {
  return f.t(dynKey(`intervals.${semitones}`));
}
