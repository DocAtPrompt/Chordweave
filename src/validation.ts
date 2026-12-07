/** Gemeinsame Prüffehler für Projektdatei und Controller-Belegung (rein, ohne Text – formuliert in i18n/format/validation.ts). */
export type Issue =
  | { code: "notObject" } | { code: "notList" } | { code: "tooLong" } | { code: "notText" } | { code: "notBoolean" }
  | { code: "notNumberBetween"; min: number; max: number }
  | { code: "notIntegerBetween"; min: number; max: number }
  /** Zahl zwischen min und max in Schritten von ½ (Akkordlängen, Loop). */
  | { code: "notHalfBetween"; min: number; max: number }
  /** Nur einer der genannten Werte (Taktart: Zähler, Nenner). */
  | { code: "onlyValues"; values: number[] }
  | { code: "unknownValue" } | { code: "notNote" } | { code: "notRoman" } | { code: "duplicateEntries" }
  | { code: "expectedSteps"; n: number } | { code: "bars124" } | { code: "expectedVoices"; n: number }
  | { code: "empty" } | { code: "duplicateIds" } | { code: "patternMissing" }
  | { code: "unknownVersion" } | { code: "newerVersion" }
  | { code: "fieldDuplicate" } | { code: "knobDuplicate" }
  | { code: "sourceDuplicate"; source: { type: "note" | "cc" | "program"; number: number; channel: number } }
  | { code: "invalidJson" };

export interface ValidationError {
  /** Technischer JSON-Pfad (unübersetzt), z. B. "patterns[0].steps"; "" = ganze Datei. */
  path: string;
  issue: Issue;
}

export class Invalid extends Error {
  constructor(readonly error: ValidationError) {
    super(`${error.path}: ${error.issue.code}`);
  }
}

export function fail(path: string, issue: Issue): never {
  throw new Invalid({ path, issue });
}
