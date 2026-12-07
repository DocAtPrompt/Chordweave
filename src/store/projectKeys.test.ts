import { describe, expect, it } from "vitest";
import { makeChord, voiceChord, type Key } from "../theory";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { ProjectStore } from "./project.svelte";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const D: Key = { tonic: "D", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };

/** C F | D G (ab D: G-Dur, gesetzt per Wechsel) */
function store(): ProjectStore {
  const p = new ProjectStore();
  p.voiceLeading = "off";
  for (const r of ["C", "F", "D", "G"]) p.append(makeChord(r, "maj"));
  p.select(p.items[2].id);
  p.setKeyChange(p.items[2].id, G, "reinterpret");
  p.select(null);
  return p;
}
const roots = (p: ProjectStore) => p.items.map((i) => i.chord!.root);
const keys = (p: ProjectStore) => p.items.map((i) => (i.key ? `${i.key.tonic} ${i.key.scale}` : null));

describe("ProjectStore – Tonartwechsel", () => {
  it("Wechsel setzen/ändern/entfernen je ein Verlaufsschritt", () => {
    const p = store();
    expect(keys(p)).toEqual([null, null, "G major", null]);
    expect(p.setKeyChange(2, D, "reinterpret")).toBe(true);
    expect(keys(p)).toEqual([null, null, "D major", null]);
    expect(p.removeKeyChange(p.items[2].id)).toBe(true);
    expect(keys(p)).toEqual([null, null, null, null]);
    p.undo();
    expect(keys(p)).toEqual([null, null, "D major", null]);
    p.undo();
    expect(keys(p)).toEqual([null, null, "G major", null]);
    p.undo();
    expect(keys(p)).toEqual([null, null, null, null]);
    expect(roots(p)).toEqual(["C", "F", "D", "G"]);
    p.redo();
    expect(keys(p)).toEqual([null, null, "G major", null]);
  });

  it("Wechsel am ersten Akkord wird zur Anfangstonart; redundante Wechsel entfallen ohne zusätzlichen Schritt", () => {
    const p = store();
    p.setKeyChange(p.items[0].id, Am, "reinterpret");
    expect(p.key).toEqual(Am);
    expect(keys(p)).toEqual([null, null, "G major", null]);
    p.setKeyChange(3, G, "reinterpret");
    expect(keys(p)).toEqual([null, null, "G major", null]);
    p.undo();
    expect(p.key).toEqual(C);
    expect(p.removeKeyChange(p.items[0].id)).toBe(false);
  });

  it("Tonart an der Bezugsstelle", () => {
    const p = store();
    expect(p.keyAtReference).toEqual(G); // ohne Auswahl: letzter Akkord
    p.select(p.items[1].id);
    expect(p.keyAtReference).toEqual(C);
    p.select(p.items[3].id);
    expect(p.keyAtReference).toEqual(G);
    expect(p.keyAtIndex(0)).toEqual(C);
    const empty = new ProjectStore();
    expect(empty.keyAtReference).toEqual(empty.key);
  });

  it("Klangsicht (soundItems): neu deuten lässt sie unverändert, Transponieren nicht", () => {
    const p = store();
    const before = p.soundItems;
    p.select(p.items[3].id);
    p.setSectionKey(D);
    expect(p.items[2].key).toEqual(D);
    expect(p.soundItems).toBe(before);
    p.setKeyChange(p.items[1].id, Am, "reinterpret");
    expect(p.soundItems).toBe(before);
    p.removeKeyChange(p.items[1].id);
    p.removeKeyChange(p.items[2].id);
    expect(keys(p)).toEqual([null, null, null, null]);
    expect(p.soundItems).toBe(before);
    p.select(p.items[0].id);
    p.transposeSelection(2);
    expect(p.soundItems).not.toBe(before);
    expect(p.soundItems).toBe(p.items);
  });

  it("geltende Tonart je Akkord (chordKeys) folgt Wechseln und Anfangstonart", () => {
    const p = store();
    expect(p.chordKeys).toEqual([C, C, G, G]);
    p.removeKeyChange(p.items[2].id);
    expect(p.chordKeys).toEqual([C, C, C, C]);
    p.select(p.items[0].id);
    p.setSectionKey(D);
    expect(p.chordKeys).toEqual([D, D, D, D]);
  });

  it("Kopfleiste ändert den Abschnitt an der Bezugsstelle (nur neu deuten)", () => {
    const p = store();
    p.select(p.items[3].id);
    p.setSectionKey({ tonic: "D#", scale: "major" });
    expect(keys(p)).toEqual([null, null, "Eb major", null]);
    expect(p.key).toEqual(C);
    expect(roots(p)).toEqual(["C", "F", "D", "G"]);
    p.select(p.items[1].id);
    p.setSectionKey(D);
    expect(p.key).toEqual(D);
    // gleich dem vorigen Abschnitt → Wechsel entfällt
    p.select(p.items[2].id);
    p.setSectionKey(D);
    expect(keys(p)).toEqual([null, null, null, null]);
    p.undo();
    expect(keys(p)).toEqual([null, null, "Eb major", null]);
  });

  it("ohne Wechsel ändert die Tonartwahl die Anfangstonart", () => {
    const p = new ProjectStore();
    p.setSectionKey({ tonic: "G#", scale: "lydian" });
    expect(p.key).toEqual({ tonic: "Ab", scale: "lydian" });
    p.append(makeChord("C", "maj"));
    p.setSectionKey(G);
    expect(p.key).toEqual(G);
  });

  it("„Tonart ab hier … transponieren“ verschiebt den Abschnitt in einem Schritt", () => {
    const p = store();
    p.append(makeChord("E", "m"));
    p.setKeyChange(4, Am, "reinterpret");
    // C F | D G (G-Dur) | Em (A-Moll)
    const before = voiceChord(p.items[2].chord!);
    expect(p.setKeyChange(p.items[2].id, { tonic: "A", scale: "major" }, "transpose")).toBe(true);
    expect(roots(p)).toEqual(["C", "F", "E", "A", "E"]);
    expect(keys(p)).toEqual([null, null, "A major", null, "A minor"]);
    expect(voiceChord(p.items[2].chord!)).toEqual(before.map((n) => n + 2));
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "D", "G", "E"]);
    expect(keys(p)).toEqual([null, null, "G major", null, "A minor"]);
  });

  it("Auswahl transponieren: eigener Abschnitt in der transponierten Tonart, Wechsel darin mit, danach alte Tonart", () => {
    const p = store();
    p.select(p.items[1].id);
    p.extendSelection(p.items[2].id);
    expect(p.transposeSelection(2)).toBe(true);
    expect(roots(p)).toEqual(["C", "G", "E", "G"]);
    expect(keys(p)).toEqual([null, "D major", "A major", "G major"]);
    expect(p.selectionRange).toEqual({ from: 1, to: 2 });
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "D", "G"]);
    p.select(null);
    expect(p.transposeSelection(2)).toBe(false);
  });

  it("Verschieben, Löschen und Bereich löschen übergeben Wechsel", () => {
    const p = store();
    p.move(p.items[2].id, 4);
    // G behält G-Dur (Übergabe an der Quelle), D behält seinen Wechsel (danach redundant)
    expect(roots(p)).toEqual(["C", "F", "G", "D"]);
    expect(keys(p)).toEqual([null, null, "G major", null]);
    p.undo();
    // an Position 0: Anfangstonart G-Dur, C wechselt zurück nach C-Dur – ein Verlaufsschritt
    p.move(p.items[2].id, 0);
    expect(roots(p)).toEqual(["D", "C", "F", "G"]);
    expect(p.key).toEqual(G);
    expect(keys(p)).toEqual([null, "C major", null, "G major"]);
    p.undo();
    expect(p.key).toEqual(C);
    expect(keys(p)).toEqual([null, null, "G major", null]);
    p.remove(p.items[2].id);
    expect(roots(p)).toEqual(["C", "F", "G"]);
    expect(keys(p)).toEqual([null, null, "G major"]);
    p.undo();
    p.select(p.items[1].id);
    p.extendSelection(p.items[2].id);
    p.removeRange();
    expect(keys(p)).toEqual([null, "G major"]);
    p.undo();
    expect(keys(p)).toEqual([null, null, "G major", null]);
  });

  it("Ersetzen (Reharmonisierung) übergibt Wechsel nach Startzeit", () => {
    const p = store();
    expect(p.replaceRange(1, 3, [makeChord("A", "m"), makeChord("B", "maj")], [2, 10])).toBe(true);
    expect(keys(p)).toEqual([null, null, "G major"]);
  });

  it("Modulation: Wechsel am ersten Routen-Akkord, Rückkehr-Wechsel am Folgeakkord, Projekttonart bleibt", () => {
    const p = new ProjectStore();
    p.voiceLeading = "off";
    for (const r of ["C", "F", "G"]) p.append(makeChord(r, "maj"));
    p.select(p.items[0].id);
    expect(p.insertRoute([makeChord("A", "m"), makeChord("D", "7"), makeChord("G", "maj")], [2, 2, 4], G)).toBe(true);
    expect(roots(p)).toEqual(["C", "A", "D", "G", "F", "G"]);
    expect(keys(p)).toEqual([null, "G major", null, null, "C major", null]);
    expect(p.key).toEqual(C);
    expect(p.selectionRange).toEqual({ from: 3, to: 3 });
    expect(p.keyAtReference).toEqual(G);
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "G"]);
    expect(keys(p)).toEqual([null, null, null]);
    // am Ende: kein Rückkehr-Wechsel; ohne Tonart: keine Wechsel
    p.select(p.items[2].id);
    p.insertRoute([makeChord("D", "7"), makeChord("G", "maj")], [4, 4], G);
    expect(keys(p)).toEqual([null, null, null, "G major", null]);
    p.insertRoute([makeChord("A", "7")], [4], null);
    expect(keys(p)).toEqual([null, null, null, "G major", null, null]);
    // Folgeakkord mit eigenem Wechsel bleibt
    p.select(p.items[2].id);
    p.insertRoute([makeChord("E", "7"), makeChord("A", "m")], [4, 4], Am);
    expect(keys(p)).toEqual([null, null, null, "A minor", null, "G major", null, null]);
  });

  it("Modulation in ein leeres Projekt setzt die Anfangstonart", () => {
    const p = new ProjectStore();
    p.insertRoute([makeChord("D", "7"), makeChord("G", "maj")], [4, 4], G);
    expect(p.key).toEqual(G);
    expect(p.items.some((i) => i.key)).toBe(false);
  });

  it("Arbeitstonart der Eingabe: sonst Tonart an der Bezugsstelle, während der Sperre fest die Tonart am Anfügeort", () => {
    const p = store();
    p.select(p.items[1].id);
    expect(p.workKey).toEqual(C);
    // Aufnahme hängt am Ende an (Abschnitt G-Dur) – unabhängig von der Auswahl
    p.keyLocked = true;
    expect(p.workKey).toEqual(G);
    p.select(p.items[0].id);
    expect(p.workKey).toEqual(G);
    p.remove(p.items[3].id);
    p.remove(p.items[2].id);
    expect(p.workKey).toEqual(G);
    p.keyLocked = false;
    expect(p.workKey).toEqual(C);
    const empty = new ProjectStore();
    empty.keyLocked = true;
    expect(empty.workKey).toEqual(empty.key);
  });

  it("Aufnahme nach gelöschtem letztem Abschnitt: mit der festgehaltenen Arbeitstonart angehängt bekommt sie einen Wechsel", () => {
    // stopRecording (inputService) merkt workKey vor dem Entsperren und übergibt sie an insertMany.
    const p = store();
    p.keyLocked = true;
    p.remove(p.items[3].id);
    p.remove(p.items[2].id);
    expect(p.keyAtIndex(p.items.length - 1)).toEqual(C);
    const key = p.workKey;
    p.keyLocked = false;
    expect(p.insertMany([makeChord("E", "m"), makeChord("D", "maj")], [4, 4], "append", false, key)).toBe(true);
    expect(roots(p)).toEqual(["C", "F", "E", "D"]);
    expect(keys(p)).toEqual([null, null, "G major", null]);
    expect(p.keyAtIndex(3)).toEqual(G);
  });

  it("Pattern hin und zurück an einem Wechselakkord: gespeicherter Text wieder gleich (kein falsches „ungesichert“)", () => {
    const p = store();
    p.select(p.items[2].id);
    expect(p.giveSelectedOwnPattern()).toBe(true);
    const own = p.items[2].patternId!;
    const parsed = parseProject(serializeProject(p.toData()));
    if (!parsed.ok) throw new Error("Datei");
    // wie services: Stand der Datei = normalisierter Text des geladenen Projekts
    const q = new ProjectStore(parsed.data);
    const savedJson = serializeProject(new ProjectStore(parsed.data).toData());
    expect(serializeProject(q.toData())).toBe(savedJson);
    q.assignPattern(q.items[2].id, q.defaultPatternId);
    expect(serializeProject(q.toData())).not.toBe(savedJson);
    q.assignPattern(q.items[2].id, own);
    expect(serializeProject(q.toData())).toBe(savedJson);
  });

  it("Sperre während der Aufnahme gilt für alle Tonart- und Wechsel-Aktionen", () => {
    const p = store();
    p.keyLocked = true;
    p.select(p.items[3].id);
    p.setSectionKey(D);
    expect(p.setKeyChange(1, D, "reinterpret")).toBe(false);
    expect(p.setKeyChange(2, D, "transpose")).toBe(false);
    expect(p.removeKeyChange(p.items[2].id)).toBe(false);
    expect(p.transposeSelection(2)).toBe(false);
    expect(p.insertRoute([makeChord("A", "maj")], [4], D)).toBe(false);
    expect(keys(p)).toEqual([null, null, "G major", null]);
    expect(roots(p)).toEqual(["C", "F", "D", "G"]);
    expect(p.insertRoute([makeChord("A", "maj")], [4], null)).toBe(true);
  });

  it("Projektdatei: Wechsel überstehen Speichern und Laden; v1-Autosave wird gelesen", () => {
    const p = store();
    const r = parseProject(serializeProject(p.toData()));
    expect(r.ok).toBe(true);
    const q = new ProjectStore();
    if (r.ok) q.load(r.data);
    expect(keys(q)).toEqual([null, null, "G major", null]);
    const v1 = JSON.parse(serializeProject(new ProjectStore().toData()));
    v1.version = 1;
    // v1–v3 hatten `autoVoiceLead` statt `voiceLeading`
    v1.autoVoiceLead = true;
    // v1/v2 hatten `beatsPerBar` statt `meter`
    v1.beatsPerBar = 4;
    delete v1.meter;
    const r1 = parseProject(JSON.stringify(v1));
    expect(r1.ok).toBe(true);
  });

  it("load bereinigt Wechsel", () => {
    const p = store();
    const data = p.toData();
    data.items[0] = { ...data.items[0], key: Am };
    data.items[3] = { ...data.items[3], key: G };
    p.load(data);
    expect(p.key).toEqual(Am);
    expect(keys(p)).toEqual([null, null, "G major", null]);
  });

  it("Vorlagen/Generator: eingefügt in der Tonart der Bezugsstelle – Wechsel, wo die Einfügestelle anders gilt", () => {
    // Auswahl im C-Abschnitt, Anhängen ans Ende (G-Abschnitt): Wechsel nach C am ersten neuen Akkord
    const p = store();
    p.select(p.items[1].id);
    expect(p.insertMany([makeChord("A", "m"), makeChord("F", "maj")], [4, 4], "append", false, p.keyAtReference)).toBe(true);
    expect(keys(p)).toEqual([null, null, "G major", null, "C major", null]);
    // nach der Auswahl im selben Abschnitt: keine zusätzlichen Wechsel, Folgeakkord behält seine Deutung
    const q = store();
    q.select(q.items[1].id);
    q.insertMany([makeChord("A", "m")], [4], "afterSelection", false, q.keyAtReference);
    expect(keys(q)).toEqual([null, null, null, "G major", null]);
    // Timeline ersetzen mit Bezug im G-Abschnitt: Anfangstonart G, keine Wechsel
    const r = store();
    r.select(r.items[3].id);
    r.insertMany([makeChord("G", "maj"), makeChord("D", "maj")], [4, 4], "replace", false, r.keyAtReference);
    expect(r.key).toEqual(G);
    expect(keys(r)).toEqual([null, null]);
    // ein Verlaufsschritt: Rückgängig stellt Folge und Anfangstonart wieder her
    r.undo();
    expect(roots(r)).toEqual(["C", "F", "D", "G"]);
    expect(r.key).toEqual(C);
  });

  it("insertMany mit Tonart setzt während der Sperre keine Wechsel", () => {
    const p = store();
    p.keyLocked = true;
    p.select(p.items[1].id);
    expect(p.insertMany([makeChord("A", "m")], [4], "append", false, C)).toBe(true);
    expect(keys(p)).toEqual([null, null, "G major", null, null]);
  });
});

describe("ProjectStore – Tonart- und Taktartwechsel zusammen", () => {
  it("setChangesAt setzt beide in einem Verlaufsschritt; Rückgängig stellt beide her", () => {
    const p = store();
    const id = p.items[1].id;
    expect(p.setChangesAt(id, { key: { key: D, mode: "reinterpret" }, meter: { num: 3, den: 4 } })).toBe(true);
    expect(keys(p)).toEqual([null, "D major", "G major", null]);
    expect(p.items[1].meter).toEqual({ num: 3, den: 4 });
    p.undo();
    expect(keys(p)).toEqual([null, null, "G major", null]);
    expect(p.items[1].meter).toBeUndefined();
  });
  it("nur eine Art: wie setKeyChange bzw. setMeterChange; ohne Angabe bzw. gesperrt nichts", () => {
    const p = store();
    expect(p.setChangesAt(p.items[1].id, { key: { key: Am, mode: "transpose" } })).toBe(true);
    const q = store();
    q.setKeyChange(q.items[1].id, Am, "transpose");
    const state = (x: ProjectStore) => JSON.stringify([x.key, x.meter, x.items.map(({ id: _id, ...rest }) => rest)]);
    expect(state(p)).toBe(state(q));
    expect(p.setChangesAt(p.items[1].id, {})).toBe(false);
    expect(p.setChangesAt("fehlt", { meter: { num: 3, den: 4 } })).toBe(false);
  });
});

