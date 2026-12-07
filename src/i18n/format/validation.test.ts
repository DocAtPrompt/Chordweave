import { describe, expect, it } from "vitest";
import { WavExportError, wavDuration } from "../../export/wavDuration";
import { emptyControllerMap, exportControllerMap, parseControllerMap } from "../../input/controller";
import { loadController } from "../../input/liveSettings";
import { parseProject, type ProjectError } from "../../persistence/projectFile";
import type { Issue, ValidationError } from "../../validation";
import { makeFmt } from "../fmt";
import {
  controllerErrorText, issueText, projectErrorText, storedControllerErrorText, validationErrorText, wavErrorText,
} from "./validation";

const de = makeFmt("de");
const en = makeFmt("en");

function projectError(text: string): ProjectError {
  const r = parseProject(text);
  if (r.ok) throw new Error("gültig");
  return r.error;
}
function controllerError(input: unknown): ValidationError {
  const r = parseControllerMap(input);
  if (!r.error) throw new Error("gültig");
  return r.error;
}
function wavError(music: number, tail: number): WavExportError {
  try {
    wavDuration(music, tail);
  } catch (err) {
    if (err instanceof WavExportError) return err;
  }
  throw new Error("kein Fehler");
}

const DE_ISSUES: [Issue, string][] = [
  [{ code: "notObject" }, "kein Objekt"],
  [{ code: "notList" }, "keine Liste"],
  [{ code: "tooLong" }, "zu lang"],
  [{ code: "notText" }, "kein gültiger Text"],
  [{ code: "notBoolean" }, "kein Wahrheitswert"],
  [{ code: "notNumberBetween", min: 40, max: 240 }, "keine Zahl zwischen 40 und 240"],
  [{ code: "notIntegerBetween", min: 1, max: 16 }, "keine ganze Zahl zwischen 1 und 16"],
  [{ code: "unknownValue" }, "unbekannter Wert"],
  [{ code: "notNote" }, "kein gültiger Ton"],
  [{ code: "notRoman" }, "keine gültige Stufe"],
  [{ code: "duplicateEntries" }, "doppelte Einträge"],
  [{ code: "expectedSteps", n: 16 }, "erwartet 16 Schritte"],
  [{ code: "bars124" }, "nur 1, 2 oder 4"],
  [{ code: "expectedVoices", n: 6 }, "erwartet 6 Stimmen"],
  [{ code: "empty" }, "leer"],
  [{ code: "duplicateIds" }, "doppelte IDs"],
  [{ code: "patternMissing" }, "Pattern fehlt"],
  [{ code: "unknownVersion" }, "unbekannte Version"],
  [{ code: "newerVersion" }, "neuere Version"],
  [{ code: "fieldDuplicate" }, "Feld doppelt"],
  [{ code: "knobDuplicate" }, "Regler doppelt"],
  [{ code: "sourceDuplicate", source: { type: "note", number: 36, channel: 10 } }, "Note 36 · K10 doppelt belegt"],
  [{ code: "invalidJson" }, "kein gültiges JSON"],
  [{ code: "notHalfBetween", min: 0.5, max: 64 }, "keine Zahl zwischen 0,5 und 64 in Schritten von ½"],
  [{ code: "onlyValues", values: [2, 3, 4, 5, 6, 7] }, "nur 2, 3, 4, 5, 6 oder 7"],
];

describe("issueText", () => {
  it("jeder Code hat seinen deutschen Text", () => {
    for (const [issue, text] of DE_ISSUES) expect(issueText(de, issue)).toBe(text);
  });
  it("jeder Code hat einen englischen Text", () => {
    for (const [issue] of DE_ISSUES) expect(issueText(en, issue)).not.toMatch(/^validation\./);
    expect(issueText(en, { code: "expectedSteps", n: 16 })).toBe("expected 16 steps");
    expect(issueText(en, { code: "notNumberBetween", min: 40, max: 240 })).toBe("not a number between 40 and 240");
    expect(issueText(en, { code: "sourceDuplicate", source: { type: "cc", number: 7, channel: 1 } })).toBe("CC 7 · ch1 assigned twice");
    expect(issueText(en, { code: "notHalfBetween", min: 0.5, max: 64 })).toBe("not a number between 0.5 and 64 in steps of ½");
    expect(issueText(en, { code: "onlyValues", values: [4, 8] })).toBe("only 4 or 8");
    expect(issueText(de, { code: "onlyValues", values: [4] })).toBe("nur 4");
  });
  it("Pfad vorneweg, leerer Pfad ohne", () => {
    expect(validationErrorText(de, { path: "patterns[0].steps", issue: { code: "expectedSteps", n: 16 } })).toBe(
      "patterns[0].steps: erwartet 16 Schritte",
    );
    expect(validationErrorText(de, { path: "", issue: { code: "notObject" } })).toBe("kein Objekt");
  });
});

describe("projectErrorText", () => {
  const valid = () => ({ version: 1 });
  it("Prüffehler der Projektdatei als Text", () => {
    expect(projectErrorText(de, projectError("{kaputt"))).toBe("Datei ist kein gültiges Projekt");
    expect(projectErrorText(de, projectError(JSON.stringify({ version: 6 })))).toBe("Datei stammt aus einer neueren Version");
    expect(projectErrorText(de, { code: "invalid", detail: { path: "patterns[0].steps", issue: { code: "expectedSteps", n: 16 } } })).toBe(
      "Datei ist kein gültiges Projekt (patterns[0].steps: erwartet 16 Schritte)",
    );
    expect(projectErrorText(de, projectError(JSON.stringify(valid())))).toBe("Datei ist kein gültiges Projekt (patterns: keine Liste)");
  });
  it("Englisch", () => {
    expect(projectErrorText(en, { code: "invalid", detail: { path: "patterns[0].steps", issue: { code: "expectedSteps", n: 16 } } })).toBe(
      "File isn’t a valid project (patterns[0].steps: expected 16 steps)",
    );
    expect(projectErrorText(en, { code: "newerVersion" })).toBe("File was created with a newer version");
    expect(projectErrorText(en, projectError("{kaputt"))).toBe("File isn’t a valid project");
  });
});

describe("controllerErrorText", () => {
  const map = () => JSON.parse(exportControllerMap(emptyControllerMap())) as Record<string, unknown>;
  it("Prüffehler der Controller-Belegung als Text", () => {
    expect(controllerErrorText(de, controllerError({ ...map(), zone: { enabled: "ja", start: 48, port: "" } }))).toBe(
      "Ungültige Controller-Belegung (zone.enabled: kein Wahrheitswert)",
    );
    expect(controllerErrorText(de, controllerError("{"))).toBe("Ungültige Controller-Belegung (kein gültiges JSON)");
    expect(controllerErrorText(de, controllerError({ ...map(), version: 3 }))).toBe("Ungültige Controller-Belegung (version: neuere Version)");
    expect(controllerErrorText(de, null)).toBe("Ungültige Controller-Belegung");
  });
  it("Doppelbelegung mit Pfad „fields“", () => {
    const src = { port: "", channel: 10, type: "note", number: 36 };
    const o = map() as { fields: { source: unknown }[] };
    o.fields[0].source = src;
    o.fields[1].source = src;
    expect(controllerErrorText(de, controllerError(o))).toBe("Ungültige Controller-Belegung (fields: Note 36 · K10 doppelt belegt)");
    expect(controllerErrorText(en, controllerError(o))).toBe("Invalid controller mapping (fields: Note 36 · ch10 assigned twice)");
  });
  it("gespeicherte Belegung: unlesbares JSON nur als Grund", () => {
    expect(storedControllerErrorText(de, loadController("{kaputt", null).error!)).toBe("kein gültiges JSON");
    expect(storedControllerErrorText(en, loadController("{kaputt", null).error!)).toBe("not valid JSON");
    const newer = loadController(JSON.stringify({ ...map(), version: 9 }), null).error!;
    expect(storedControllerErrorText(de, newer)).toBe("Ungültige Controller-Belegung (version: neuere Version)");
  });
});

describe("wavErrorText", () => {
  it("leer und zu lang", () => {
    expect(wavErrorText(de, wavError(0, 2))).toBe("Nichts zu exportieren");
    expect(wavErrorText(de, wavError(16 * 60, 0))).toBe("WAV-Export ist auf 15 Minuten begrenzt");
    expect(wavErrorText(en, wavError(0, 2))).toBe("Nothing to export");
    expect(wavErrorText(en, wavError(16 * 60, 0))).toBe("WAV export is limited to 15 minutes");
  });
});
