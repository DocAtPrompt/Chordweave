import { describe, expect, it } from "vitest";
import { emptyControllerMap, parseControllerMap, setFieldTarget, setSource } from "./controller";
import { DEFAULT_LIVE_SETTINGS, brokenBackup, loadController, serializeController } from "./liveSettings";

const learned = { port: "kb", channel: 1, type: "cc" as const, number: 64 };

describe("loadController", () => {
  it("ohne Speicher: leere Belegung (Zone an) und Standard-Einstellungen", () => {
    const r = loadController(null, null);
    expect(r.map).toEqual(emptyControllerMap());
    expect(r.live).toEqual(DEFAULT_LIVE_SETTINGS);
    expect(r.migrated).toBe(false);
    expect(r.error).toBeNull();
  });

  it("liest Belegung und Einstellungen zurück", () => {
    let map = setSource(emptyControllerMap(), { kind: "field", bank: "B", index: 2 }, { port: "p", channel: 10, type: "note", number: 40 }).map;
    map = setFieldTarget(map, { bank: "B", index: 2 }, { kind: "degree", roman: "IV" });
    const live = { pattern: true, clock: { mode: "follow" as const, source: "daw" } };
    const r = loadController(serializeController(map, live), null);
    expect(r.map).toEqual(map);
    expect(r.live).toEqual(live);
    // Der Speicherinhalt ist zugleich eine gültige Belegungsdatei.
    expect(parseControllerMap(serializeController(map, live)).map).toEqual(map);
  });

  it("übernimmt den alten Übernehmen-Schalter einmalig als Aktion „Übernehmen“ (Port-ID → Name)", () => {
    const r = loadController(null, learned, (id) => (id === "kb" ? "Fußschalter" : undefined));
    expect(r.migrated).toBe(true);
    expect(r.needsPorts).toBe(false);
    expect(r.map.fields[0]).toMatchObject({ source: { ...learned, port: "Fußschalter" }, target: { kind: "action", action: "take" } });
    // Schon belegte Quelle: unverändert
    const again = loadController(serializeController(r.map, DEFAULT_LIVE_SETTINGS), learned, (id) => (id === "kb" ? "Fußschalter" : undefined));
    expect(again.map.fields.filter((f) => f.target?.kind === "action")).toHaveLength(1);
  });

  it("Version 1 und alter Übernehmen-Schalter brauchen Portnamen: ohne sie vorläufig „beliebiger Eingang“", () => {
    const v1 = { version: 1, fields: [{ bank: "A", index: 0, source: { port: "id-1", channel: 10, type: "note", number: 36 }, target: null }], knobs: [], zone: { enabled: true, start: 48, port: "id-1" }, pattern: true, clock: { mode: "follow", source: "id-2" } };
    const json = JSON.stringify(v1);
    const early = loadController(json, learned);
    expect(early.needsPorts).toBe(true);
    expect(early.map.fields[0].source?.port).toBe("");
    expect(early.map.fields[1]).toMatchObject({ source: { ...learned, port: "" }, target: { kind: "action", action: "take" } });
    expect(early.live.clock.source).toBe("");
    const names = (id: string) => ({ "id-1": "MPK mini 3", "id-2": "IAC-Treiber Bus 1", kb: "Fußschalter" })[id];
    const later = loadController(json, learned, names);
    expect(later.needsPorts).toBe(false);
    expect(later.map.version).toBe(2);
    expect(later.map.fields[0].source?.port).toBe("MPK mini 3");
    expect(later.map.zone.port).toBe("MPK mini 3");
    expect(later.map.fields[1].source?.port).toBe("Fußschalter");
    expect(later.live).toEqual({ pattern: true, clock: { mode: "follow", source: "IAC-Treiber Bus 1" } });
    // Version 2 braucht keine Namen
    expect(loadController(serializeController(later.map, later.live), null).needsPorts).toBe(false);
  });

  it("sichert eine unlesbare Belegung vor dem Überschreiben (nur dann)", () => {
    const broken = JSON.stringify({ ...emptyControllerMap(), version: 9 });
    expect(brokenBackup(broken, loadController(broken, null))).toBe(broken);
    expect(brokenBackup("{kaputt", loadController("{kaputt", null))).toBe("{kaputt");
    const ok = serializeController(emptyControllerMap(), DEFAULT_LIVE_SETTINGS);
    expect(brokenBackup(ok, loadController(ok, null))).toBeNull();
    expect(brokenBackup(null, loadController(null, null))).toBeNull();
  });

  it("unlesbarer Speicher mit altem Übernehmen-Schalter: Basis leer, Schalter trotzdem mit Namen übernommen", () => {
    // finishPortMigration speichert dieses Ergebnis auch bei Fehler (die unlesbare Belegung ist beim Start gesichert),
    // sonst ginge `learned` beim nächsten Speichern der Eingabe-Einstellungen verloren.
    const r = loadController("{kaputt", learned, (id) => (id === "kb" ? "Fußschalter" : undefined));
    expect(r.error).not.toBeNull();
    expect(r.migrated).toBe(true);
    expect(r.map.fields[0]).toMatchObject({ source: { ...learned, port: "Fußschalter" }, target: { kind: "action", action: "take" } });
    expect(loadController(serializeController(r.map, r.live), null)).toMatchObject({ map: r.map, error: null });
  });

  it("unlesbarer Speicher → leere Belegung mit Fehlergrund, ungültige Einstellungen → Standard", () => {
    expect(loadController("{kaputt", null)).toMatchObject({ map: emptyControllerMap(), error: { path: "", issue: { code: "invalidJson" } } });
    const r = loadController(JSON.stringify({ ...emptyControllerMap(), version: 9, pattern: "ja", clock: { mode: "lead" } }), null);
    expect(r.map).toEqual(emptyControllerMap());
    expect(r.error).toEqual({ path: "version", issue: { code: "newerVersion" } });
    expect(r.live).toEqual(DEFAULT_LIVE_SETTINGS);
  });
});
