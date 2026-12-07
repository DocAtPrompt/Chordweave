import { MAX_WAV_SECONDS, type WavExportError } from "../../export/wavDuration";
import type { ProjectError } from "../../persistence/projectFile";
import type { Issue, ValidationError } from "../../validation";
import type { Fmt } from "../fmt";
import { sourceText } from "./controller";

/** Zahl in ½-Schritten: „0,5“ / „0.5“, ganze ohne Nachkommastelle. */
function halfText(f: Fmt, n: number): string {
  return f.num(n, Number.isInteger(n) ? 0 : 1);
}

/** „2, 3 oder 4“ / „4 or 8“; ein Wert allein. */
function valuesOrText(f: Fmt, values: readonly number[]): string {
  if (values.length < 2) return values.join("");
  return f.t("validation.valuesOr", { list: values.slice(0, -1).join(", "), last: values[values.length - 1] });
}

/** Prüffehler ohne Pfad: „erwartet 16 Schritte“ / „expected 16 steps“. */
export function issueText(f: Fmt, issue: Issue): string {
  switch (issue.code) {
    case "notNumberBetween":
    case "notIntegerBetween":
      return f.t(`validation.issues.${issue.code}`, { min: issue.min, max: issue.max });
    case "notHalfBetween":
      return f.t("validation.issues.notHalfBetween", { min: halfText(f, issue.min), max: halfText(f, issue.max) });
    case "onlyValues":
      return f.t("validation.issues.onlyValues", { values: valuesOrText(f, issue.values) });
    case "expectedSteps":
    case "expectedVoices":
      return f.t(`validation.issues.${issue.code}`, { n: issue.n });
    case "sourceDuplicate":
      return f.t("validation.issues.sourceDuplicate", { source: sourceText(f, issue.source) });
    default:
      return f.t(`validation.issues.${issue.code}`);
  }
}

/** Prüffehler mit technischem Pfad: „patterns[0].steps: erwartet 16 Schritte“; Pfad leer → nur der Fehler. */
export function validationErrorText(f: Fmt, e: ValidationError): string {
  const issue = issueText(f, e.issue);
  return e.path ? `${e.path}: ${issue}` : issue;
}

/** „Datei ist kein gültiges Projekt (patterns[0].steps: erwartet 16 Schritte)“, „Datei stammt aus einer neueren Version“. */
export function projectErrorText(f: Fmt, e: ProjectError): string {
  if (e.code === "newerVersion") return f.t("validation.projectNewerVersion");
  return e.detail
    ? f.t("validation.projectInvalidDetail", { detail: validationErrorText(f, e.detail) })
    : f.t("validation.projectInvalid");
}

/** „Ungültige Controller-Belegung (zone.enabled: kein Wahrheitswert)“; ohne Fehler nur der Vorspann. */
export function controllerErrorText(f: Fmt, e: ValidationError | null): string {
  return e ? f.t("validation.controllerInvalidDetail", { detail: validationErrorText(f, e) }) : f.t("validation.controllerInvalid");
}

/**
 * Fehler der gespeicherten Belegung (Start-Toast): unlesbares JSON nur als Grund („kein gültiges JSON“), sonst wie
 * beim Import („Ungültige Controller-Belegung (…)“).
 */
export function storedControllerErrorText(f: Fmt, e: ValidationError): string {
  return !e.path && e.issue.code === "invalidJson" ? issueText(f, e.issue) : controllerErrorText(f, e);
}

/** „Nichts zu exportieren“ / „WAV-Export ist auf 15 Minuten begrenzt“. */
export function wavErrorText(f: Fmt, e: WavExportError): string {
  return e.code === "nothing" ? f.t("export.nothing") : f.t("export.tooLong", { minutes: MAX_WAV_SECONDS / 60 });
}
