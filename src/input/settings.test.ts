import { describe, expect, it } from "vitest";
import { DEFAULT_INPUT_SETTINGS, legacyLearned, parseInputSettings } from "./settings";

describe("parseInputSettings", () => {
  it("liest gültige Einstellungen", () => {
    const s = { portId: "p1", thru: true, grid: "bar", hidden: true, monitor: false };
    expect(parseInputSettings(JSON.stringify(s))).toEqual(s);
  });

  it("Mithören der Melodie-Eingabe: Vorgabe an, fehlt in älteren Einstellungen", () => {
    expect(DEFAULT_INPUT_SETTINGS.monitor).toBe(true);
    expect(parseInputSettings(JSON.stringify({ portId: "p1", thru: true, grid: "bar", hidden: true })).monitor).toBe(true);
    expect(parseInputSettings(JSON.stringify({ monitor: "nein" })).monitor).toBe(true);
  });

  it("übergeht den alten Übernehmen-Schalter (wandert in die Controller-Belegung)", () => {
    const s = { portId: "p1", thru: true, learned: { port: "p1", channel: 2, type: "cc", number: 64 }, grid: "bar", hidden: true };
    expect(parseInputSettings(JSON.stringify(s))).toEqual({ portId: "p1", thru: true, grid: "bar", hidden: true, monitor: true });
  });

  it("liest das Raster älterer Einstellungen (Schläge 1/2/4)", () => {
    expect([1, 2, 4].map((grid) => parseInputSettings(JSON.stringify({ grid })).grid)).toEqual(["beat", "half", "bar"]);
  });

  it("fällt bei Fehlendem oder Ungültigem auf den Standard zurück", () => {
    expect(parseInputSettings(null)).toEqual(DEFAULT_INPUT_SETTINGS);
    expect(parseInputSettings("{kaputt")).toEqual(DEFAULT_INPUT_SETTINGS);
    expect(parseInputSettings("[1]")).toEqual(DEFAULT_INPUT_SETTINGS);
    expect(parseInputSettings(JSON.stringify({ grid: 3, thru: "ja", portId: 5 }))).toEqual(DEFAULT_INPUT_SETTINGS);
  });
});

describe("legacyLearned", () => {
  it("liest den alten Übernehmen-Schalter für die Migration", () => {
    const learned = { port: "p1", channel: 2, type: "cc", number: 64 };
    expect(legacyLearned(JSON.stringify({ learned }))).toEqual(learned);
    expect(legacyLearned(JSON.stringify({ learned: { port: 1 } }))).toBeNull();
    expect(legacyLearned(null)).toBeNull();
    expect(legacyLearned("{kaputt")).toBeNull();
  });
});
