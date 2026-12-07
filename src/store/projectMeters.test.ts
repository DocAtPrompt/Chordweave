import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import { barShares, type Meter } from "../meter";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { ProjectStore, defaultProjectData } from "./project.svelte";

const M44: Meter = { num: 4, den: 4 };
const M34: Meter = { num: 3, den: 4 };
const M68: Meter = { num: 6, den: 8 };
const M78: Meter = { num: 7, den: 8 };
const G: Key = { tonic: "G", scale: "major" };

/** C F | D G, ab D 3/4 (per Wechsel). */
function store(): ProjectStore {
  const p = new ProjectStore();
  p.voiceLeading = "off";
  for (const r of ["C", "F", "D", "G"]) p.append(makeChord(r, "maj"));
  p.setMeterChange(p.items[2].id, M34);
  p.select(null);
  return p;
}
const roots = (p: ProjectStore) => p.items.map((i) => i.chord!.root);
const meters = (p: ProjectStore) => p.items.map((i) => (i.meter ? `${i.meter.num}/${i.meter.den}` : null));

describe("ProjectStore – Taktarten", () => {
  it("Anfangstaktart 4/4; Projektdaten mit meter statt beatsPerBar", () => {
    const p = new ProjectStore();
    expect(p.meter).toEqual(M44);
    expect(defaultProjectData().meter).toEqual(M44);
    const data = p.toData();
    expect(data.meter).toEqual(M44);
    expect("beatsPerBar" in data).toBe(false);
  });

  it("Wechsel setzen/ändern/entfernen je ein Verlaufsschritt", () => {
    const p = store();
    expect(meters(p)).toEqual([null, null, "3/4", null]);
    expect(p.setMeterChange(2, M68)).toBe(true);
    expect(meters(p)).toEqual([null, null, "6/8", null]);
    expect(p.removeMeterChange(p.items[2].id)).toBe(true);
    expect(meters(p)).toEqual([null, null, null, null]);
    expect(p.removeMeterChange(p.items[2].id)).toBe(false);
    p.undo();
    expect(meters(p)).toEqual([null, null, "6/8", null]);
    p.undo();
    expect(meters(p)).toEqual([null, null, "3/4", null]);
    p.undo();
    expect(meters(p)).toEqual([null, null, null, null]);
    p.redo();
    expect(meters(p)).toEqual([null, null, "3/4", null]);
  });

  it("Wechsel am ersten Akkord wird zur Anfangstaktart; redundante Wechsel entfallen; Undo stellt die Anfangstaktart her", () => {
    const p = store();
    expect(p.setMeterChange(p.items[0].id, M78)).toBe(true);
    expect(p.meter).toEqual(M78);
    expect(meters(p)).toEqual([null, null, "3/4", null]);
    // G liegt mitten im 3/4-Takt (D ist 4 Viertel lang): der gleiche Wechsel bleibt als „Taktanfang hier“
    expect(p.setMeterChange(3, M34)).toBe(true);
    expect(meters(p)).toEqual([null, null, "3/4", "3/4"]);
    p.undo();
    // G auf einem Taktanfang: der Wechsel auf die geltende Taktart entfällt
    p.resize(p.items[2].id, 3);
    expect(p.setMeterChange(3, M34)).toBe(true);
    expect(meters(p)).toEqual([null, null, "3/4", null]);
    p.undo();
    p.undo();
    expect(p.meter).toEqual(M44);
    expect(p.setMeterChange(99, M34)).toBe(false);
    expect(p.setMeterChange("fehlt", M34)).toBe(false);
  });

  it("Taktart an der Bezugsstelle und je Index", () => {
    const p = store();
    expect(p.meterAtReference).toEqual(M34); // ohne Auswahl: letzter Akkord
    p.select(p.items[1].id);
    expect(p.meterAtReference).toEqual(M44);
    expect(p.meterAtIndex(-1)).toEqual(M44);
    expect(p.meterAtIndex(3)).toEqual(M34);
    expect(new ProjectStore().meterAtReference).toEqual(M44);
  });

  it("Taktart des Abschnitts an der Bezugsstelle ändern (erster Abschnitt: Anfangstaktart), ein Verlaufsschritt", () => {
    const p = store();
    p.select(p.items[3].id);
    expect(p.setSectionMeter(M68)).toBe(true);
    expect(meters(p)).toEqual([null, null, "6/8", null]);
    expect(p.meter).toEqual(M44);
    p.select(p.items[1].id);
    expect(p.setSectionMeter(M34)).toBe(true);
    // erster Abschnitt 3/4, Wechsel bei D bleibt (6/8)
    expect(p.meter).toEqual(M34);
    expect(meters(p)).toEqual([null, null, "6/8", null]);
    p.select(p.items[3].id);
    // gleich dem vorigen Abschnitt, aber D läge ohne Wechsel mitten im Takt (8 Viertel in 3/4) → bleibt als Taktanfang
    p.setSectionMeter(M34);
    expect(meters(p)).toEqual([null, null, "3/4", null]);
    p.undo();
    p.undo();
    expect(p.meter).toEqual(M44);
    expect(meters(p)).toEqual([null, null, "6/8", null]);
    const empty = new ProjectStore();
    expect(empty.setSectionMeter(M78)).toBe(true);
    expect(empty.meter).toEqual(M78);
  });

  it("Gruppierung wird normalisiert", () => {
    const p = store();
    p.setMeterChange(2, { num: 7, den: 8, groups: [2, 2, 3] });
    expect(p.items[2].meter).toEqual(M78);
    p.setMeterChange(2, { num: 7, den: 8, groups: [3, 2, 2] });
    expect(p.items[2].meter).toEqual({ num: 7, den: 8, groups: [3, 2, 2] });
    p.select(p.items[0].id);
    p.setSectionMeter({ num: 6, den: 8, groups: [2, 2, 2] });
    expect(p.meter).toEqual(M68);
  });

  it("Takt-Abbildung (barMap) folgt Längen, Wechseln und Anfangstaktart", () => {
    const p = store();
    expect(p.barMap.map((b) => [b.start, b.length, b.short])).toEqual([[0, 4, false], [4, 4, false], [8, 3, false], [11, 3, false], [14, 3, false]]);
    p.resize(p.items[1].id, 2);
    expect(p.barMap.map((b) => [b.start, b.length, b.short])).toEqual([[0, 4, false], [4, 2, true], [6, 3, false], [9, 3, false], [12, 3, false]]);
    expect(new ProjectStore().barMap).toEqual([{ start: 0, length: 4, meter: M44, short: false, pulses: [0, 1, 2, 3] }]);
  });

  it("Standardlänge neuer Akkorde: ein Takt der dort geltenden Taktart", () => {
    const p = store();
    expect(p.items.map((i) => i.beats)).toEqual([4, 4, 4, 4]);
    p.append(makeChord("A", "m"));
    expect(p.items[4].beats).toBe(3);
    p.select(p.items[0].id);
    p.insertAfterReference(makeChord("E", "m"));
    expect(p.items[1].beats).toBe(4);
    p.insertAt(0, makeChord("B", "dim"));
    expect(p.items[0].beats).toBe(4);
    p.select(p.items[4].id); // D (3/4)
    p.insertAfterReference(makeChord("Bb", "maj"));
    expect(p.items[5]).toMatchObject({ beats: 3 });
    expect(p.items[5].meter).toBeUndefined();
    p.select(p.items[0].id);
    p.setSectionMeter(M78);
    p.insertAt(0, makeChord("C", "7"));
    expect(p.items[0].beats).toBe(3.5);
    // ausdrückliche Länge bleibt
    p.insertAt(0, makeChord("C", "7"), 2.5);
    expect(p.items[0].beats).toBe(2.5);
  });

  it("Verschieben deutet die Taktart nicht um (Rückkehr-Wechsel), ein Verlaufsschritt", () => {
    const p = store();
    p.move(p.items[2].id, 4);
    expect(roots(p)).toEqual(["C", "F", "G", "D"]);
    // D behält seinen Wechsel: er läge sonst mitten im 3/4-Takt (G ist 4 Viertel lang)
    expect(meters(p)).toEqual([null, null, "3/4", "3/4"]);
    p.move(p.items[2].id, 0);
    expect(roots(p)).toEqual(["G", "C", "F", "D"]);
    expect(p.meter).toEqual(M34);
    expect(meters(p)).toEqual([null, "4/4", null, "3/4"]);
    expect(p.items.map((_, i) => p.meterAtIndex(i))).toEqual([M34, M44, M44, M34]);
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "G", "D"]);
    expect(p.meter).toEqual(M44);
  });

  it("Löschen übergibt den Wechsel an den nächsten Akkord", () => {
    const p = store();
    p.remove(p.items[2].id);
    expect(meters(p)).toEqual([null, null, "3/4"]);
  });

  it("Tonart- und Taktartwechsel am selben Akkord sind unabhängig", () => {
    const p = store();
    p.setKeyChange(2, G, "reinterpret");
    expect(p.items[2]).toMatchObject({ key: G, meter: M34 });
    p.removeMeterChange(p.items[2].id);
    expect(p.items[2].key).toEqual(G);
    expect(p.items[2].meter).toBeUndefined();
  });

  it("Sperre während der Aufnahme gilt für alle Taktart-Aktionen; Arbeitstaktart am Anfügeort festgehalten", () => {
    const p = store();
    p.select(p.items[0].id);
    expect(p.workMeter).toEqual(M44);
    p.keyLocked = true;
    expect(p.workMeter).toEqual(M34);
    expect(p.setSectionMeter(M68)).toBe(false);
    expect(p.setMeterChange(1, M68)).toBe(false);
    expect(p.removeMeterChange(p.items[2].id)).toBe(false);
    expect(meters(p)).toEqual([null, null, "3/4", null]);
    expect(p.meter).toEqual(M44);
    p.remove(p.items[3].id);
    p.remove(p.items[2].id);
    expect(p.workMeter).toEqual(M34);
    p.keyLocked = false;
    expect(p.workMeter).toEqual(M44);
  });

  it("Speichern und Laden: Anfangstaktart und Wechsel; Laden bereinigt", () => {
    const p = store();
    p.select(p.items[0].id);
    p.setSectionMeter({ num: 5, den: 8, groups: [2, 3] });
    const parsed = parseProject(serializeProject(p.toData()));
    if (!parsed.ok) throw new Error("Datei");
    const q = new ProjectStore(parsed.data);
    expect(q.meter).toEqual({ num: 5, den: 8, groups: [2, 3] });
    expect(meters(q)).toEqual([null, null, "3/4", null]);
    const data = p.toData();
    data.items[0] = { ...data.items[0], meter: M68 };
    data.items[2] = { ...data.items[2], beats: 3 };
    data.items[3] = { ...data.items[3], meter: M34 };
    const r = new ProjectStore(data);
    expect(r.meter).toEqual(M68);
    expect(meters(r)).toEqual([null, null, "3/4", null]);
  });

  it("Klangsicht (soundItems) ändert sich mit einem Taktartwechsel", () => {
    const p = store();
    const before = p.soundItems;
    p.setMeterChange(1, M68);
    expect(p.soundItems).not.toBe(before);
  });
});

describe("Vorlagen/Generator einfügen in der Taktart, in der die Längen gerechnet sind (wie bei der Tonart)", () => {
  const TPL_BEATS = [4, 2, 2, 4, 4];
  const tpl = () => ["D", "G", "E", "A", "C"].map((r) => makeChord(r, "maj"));
  /** C F | G (3/4): C, F in 4/4 (je 4), G ab 3/4 (3). */
  function setup(): ProjectStore {
    const p = new ProjectStore();
    p.voiceLeading = "off";
    for (const r of ["C", "F", "G"]) p.append(makeChord(r, "maj"));
    p.setMeterChange(2, M34);
    p.resize(p.items[2].id, 3);
    return p;
  }
  /** Jeder Vorlagen-Akkord auf einem Vorlagen-Taktanfang beginnt in der Timeline einen Takt. */
  function aligned(p: ProjectStore, first: number): boolean {
    const starts = new Set(p.barMap.map((b) => b.start));
    let t = 0;
    for (let i = 0; i < first; i++) t += p.items[i].beats;
    let tplAt = 0;
    return TPL_BEATS.every((b, k) => {
      const ok = tplAt % 4 !== 0 || starts.has(t);
      tplAt += b;
      t += p.items[first + k].beats;
      return ok;
    });
  }
  const cases: [string, "append" | "afterSelection" | "replace", number][] = [
    ["Anhängen mit Bezug im 4/4-Abschnitt (Ende in 3/4)", "append", 0],
    ["Anhängen mit Bezug im 3/4-Abschnitt", "append", 2],
    ["nach der Auswahl im 4/4-Abschnitt", "afterSelection", 0],
    ["nach der Auswahl vor dem 3/4-Abschnitt", "afterSelection", 1],
    ["nach der Auswahl im 3/4-Abschnitt", "afterSelection", 2],
    ["Timeline ersetzen mit Bezug im 3/4-Abschnitt", "replace", 2],
    ["Timeline ersetzen mit Bezug im 4/4-Abschnitt", "replace", 0],
  ];
  for (const [name, mode, sel] of cases) {
    it(name, () => {
      const p = setup();
      p.select(p.items[sel].id);
      const meter = p.meterAtReference;
      const beats = barShares(TPL_BEATS, meter);
      const index = mode === "replace" ? 0 : mode === "afterSelection" ? sel + 1 : p.items.length;
      const tail = mode === "replace" ? [] : p.items.slice(index).map((i) => ({ id: i.id, meter: p.meterAtIndex(p.items.indexOf(i)) }));
      expect(p.insertMany(tpl(), beats, mode, undefined, null, meter)).toBe(true);
      // Vorschau-Taktart = Ergebnis
      for (let k = 0; k < TPL_BEATS.length; k++) expect(p.meterAtIndex(index + k)).toEqual(meter);
      expect(aligned(p, index)).toBe(true);
      // die Akkorde dahinter behalten ihre Taktart
      for (const x of tail) expect(p.meterAtIndex(p.items.findIndex((i) => i.id === x.id))).toEqual(x.meter);
      if (mode === "replace") expect(p.meter).toEqual(meter);
      // ein Verlaufsschritt
      p.undo();
      expect(p.items.map((i) => i.chord!.root)).toEqual(["C", "F", "G"]);
    });
  }
  it("Aufnahme: in der festgehaltenen Taktart angehängt – letzter Abschnitt während der Aufnahme gelöscht bzw. Ende mitten im Takt", () => {
    // stopRecording (inputService) merkt die Taktart des Rasters vor dem Entsperren und übergibt sie an insertMany.
    const p = setup();
    p.keyLocked = true;
    expect(p.workMeter).toEqual(M34);
    p.remove(p.items[2].id);
    const meter = p.workMeter;
    p.keyLocked = false;
    expect(p.insertMany([makeChord("E", "m"), makeChord("D", "maj")], [3, 3], "append", false, null, meter)).toBe(true);
    expect(p.meterAtIndex(2)).toEqual(M34);
    expect(p.barMap.map((b) => b.start)).toEqual([0, 4, 8, 11]);
    // Ende mitten im Takt (F auf 2 Viertel gekürzt): die Aufnahme beginnt trotzdem einen Takt
    const q = setup();
    q.remove(q.items[2].id);
    q.resize(q.items[1].id, 2);
    expect(q.insertMany([makeChord("E", "m")], [4], "append", false, null, M44)).toBe(true);
    expect(q.items[2].meter).toEqual(M44);
    expect(q.barMap.map((b) => [b.start, b.short])).toEqual([[0, false], [4, true], [6, false]]);
  });

  it("während der Sperre (Aufnahme) ohne Taktartwechsel", () => {
    const p = setup();
    p.select(p.items[0].id);
    p.keyLocked = true;
    p.insertMany(tpl(), barShares(TPL_BEATS, M44), "append", false, null, M44);
    expect(p.items.slice(3).some((i) => i.meter)).toBe(false);
    p.keyLocked = false;
  });
});
