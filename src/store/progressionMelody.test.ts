import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import type { Meter } from "../meter";
import { absoluteNotes, type AbsNote, type MelodyNote } from "./melody";
import {
  editMelodyNote, insertItems, previewMelodyWindow, itemsInRange, moveItemChanged, ncPlacesTo, normalizeChanges, referenceOf, removeItem,
  replaceItems, replaceMelodyRange, resizeItem, sameItems, sameSound, transposeItems, transposeSection, updateChord,
  type TimelineItem,
} from "./progression";

const M44: Meter = { num: 4, den: 4 };
const M34: Meter = { num: 3, den: 4 };
const M68: Meter = { num: 6, den: 8 };
const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const n = (start: number, beats: number, pitch: number, velocity = 100): AbsNote => ({ start, beats, pitch, velocity });
const m = (at: number, beats: number, pitch: number, velocity = 100): MelodyNote => ({ at, beats, pitch, velocity });

/** Folge aus [Grundton bzw. "nc", Länge, Noten (Abstand im Element)?]. */
function seq(spec: [string, number, MelodyNote[]?][]): TimelineItem[] {
  const items = insertItems([], 0, spec.map(([r]) => (r === "nc" ? null : makeChord(r, "maj"))), spec.map(([, b]) => b));
  return items.map((it, i) => (spec[i][2]?.length ? { ...it, melody: spec[i][2] } : it));
}
const names = (items: TimelineItem[]) => items.map((i) => `${i.chord ? i.chord.root : "N.C."}:${i.beats}`);
const abs = (items: TimelineItem[]) => absoluteNotes(items).map((x) => `${x.start}/${x.beats}/${x.pitch}`);
const own = (items: TimelineItem[]) => items.map((i) => (i.melody ?? []).map((x) => `${x.at}/${x.beats}/${x.pitch}`).join(" "));

describe("Melodie wandert mit den Elementen", () => {
  const base = () => seq([["C", 4, [m(0, 1, 60), m(3, 2, 64)]], ["F", 4, [m(1, 1, 65)]], ["G", 4, [m(0, 4, 67)]]]);
  it("Verschieben nimmt die Noten mit (Abstand im Element bleibt)", () => {
    const items = base();
    const moved = moveItemChanged(items, C, M44, items[0].id, 3).items;
    expect(names(moved)).toEqual(["F:4", "G:4", "C:4"]);
    expect(own(moved)).toEqual(["1/1/65", "0/4/67", "0/1/60 3/2/64"]);
  });
  it("Einfügen davor lässt die Noten nachrücken, neue Elemente ohne Melodie", () => {
    const items = base();
    const out = insertItems(items, 1, [makeChord("A", "m")], [2]);
    expect(abs(out)).toEqual(["0/1/60", "3/2/64", "7/1/65", "10/4/67"]);
    expect(out[1].melody).toBeUndefined();
  });
  it("Löschen löscht die Noten mit, die folgenden rücken nach", () => {
    const items = base();
    const out = removeItem(items, items[1].id);
    expect(abs(out)).toEqual(["0/1/60", "3/2/64", "4/4/67"]);
  });
  it("Länge ändern: Noten bleiben, nur solche mit Beginn hinter dem neuen Ende entfallen; die folgenden rücken nach", () => {
    const items = base();
    const shorter = resizeItem(items, items[0].id, 3);
    expect(own(shorter)[0]).toBe("0/1/60");
    expect(abs(shorter)).toEqual(["0/1/60", "4/1/65", "7/4/67"]);
    const held = resizeItem(items, items[0].id, 3.5);
    expect(own(held)[0]).toBe("0/1/60 3/2/64");
    const longer = resizeItem(items, items[1].id, 6);
    expect(abs(longer)).toEqual(["0/1/60", "3/2/64", "5/1/65", "10/4/67"]);
  });
  it("Akkord ändern bzw. N.C. setzen lässt die Noten", () => {
    const items = base();
    const nc = updateChord(items, items[1].id, null);
    expect(nc[1].chord).toBeNull();
    expect(nc[1].melody).toEqual(items[1].melody);
  });
  it("Aufräumregeln und Wechsel-Übergaben verlieren keine Noten", () => {
    const items = base().map((it, i) => (i === 0 ? { ...it, key: G, meter: M34 } : i === 2 ? { ...it, key: C } : it));
    const r = normalizeChanges(items, C, M44);
    expect(abs(r.items)).toEqual(abs(base()));
    const moved = moveItemChanged(r.items, r.startKey, r.startMeter, r.items[2].id, 0);
    expect(abs(moved.items).length).toBe(4);
  });
  it("Gleichheit: Melodie zählt für Klang und Verlauf", () => {
    const items = base();
    const changed = items.map((it, i) => (i === 1 ? { ...it, melody: [m(1, 1, 66)] } : it));
    expect(sameSound(items, changed)).toBe(false);
    expect(sameItems(items, changed)).toBe(false);
    expect(sameSound(items, items.map((it) => ({ ...it, melody: it.melody && [...it.melody] })))).toBe(true);
  });
});

describe("Ersetzen nach Startzeit", () => {
  it("Noten des Bereichs gehen nach absoluter Startzeit auf die neuen Elemente über", () => {
    const items = seq([["C", 4, [m(0, 1, 60), m(3, 2, 62)]], ["F", 4, [m(0.5, 1, 65)]], ["G", 4, [m(0, 1, 67)]]]);
    const out = replaceItems(items, 0, 1, [makeChord("D", "m"), makeChord("E", "m"), makeChord("A", "m")], [2, 2, 4]);
    expect(names(out)).toEqual(["D:2", "E:2", "A:4", "G:4"]);
    expect(own(out)).toEqual(["0/1/60", "1/2/62", "0.5/1/65", "0/1/67"]);
  });
  it("Noten hinter dem Ende der neuen Elemente bekommen einen N.C.-Platz bis zum alten Ende", () => {
    const items = seq([["C", 4, [m(0, 1, 60)]], ["F", 4, [m(2, 1, 65)]], ["G", 4]]);
    const out = replaceItems(items, 0, 1, [makeChord("D", "m")], [4]);
    expect(names(out)).toEqual(["D:4", "N.C.:4", "G:4"]);
    expect(abs(out)).toEqual(abs(items));
  });
  it("ohne Noten dahinter kein N.C. (wie ohne Melodie); Löschen verwirft die Melodie", () => {
    const items = seq([["C", 4, [m(0, 1, 60)]], ["F", 4], ["G", 4]]);
    expect(names(replaceItems(items, 0, 1, [makeChord("D", "m")], [4]))).toEqual(["D:4", "G:4"]);
    expect(abs(replaceItems(items, 0, 1, [], [], { melody: "drop" }))).toEqual([]);
  });
  it("fill: der Rest bis zum alten Ende bleibt N.C. (verkürzt)", () => {
    const items = seq([["nc", 4], ["nc", 4, [m(1, 1, 62)]], ["G", 4]]);
    const out = replaceItems(items, 0, 1, [makeChord("C", "maj")], [6], { fill: true });
    expect(names(out)).toEqual(["C:6", "N.C.:2", "G:4"]);
    expect(abs(out)).toEqual(["5/1/62"]);
  });
  it("N.C. in den neuen Elementen bekommt kein Pattern", () => {
    const items = seq([["C", 4]]).map((it) => ({ ...it, patternId: "p" }));
    const out = replaceItems(items, 0, 0, [null], [4]);
    expect(out[0].patternId).toBeUndefined();
  });
});

describe("N.C.-Plätze hinter dem Ende", () => {
  it("je Takt der geltenden Taktart, der erste füllt den angefangenen Takt, der letzte bis zum Taktende", () => {
    expect(names(ncPlacesTo(seq([["C", 6]]), M44, 13))).toEqual(["C:6", "N.C.:2", "N.C.:4", "N.C.:4"]);
    expect(names(ncPlacesTo(seq([["C", 4]]), M44, 4.25))).toEqual(["C:4", "N.C.:4"]);
    expect(names(ncPlacesTo([], M68, 4))).toEqual(["N.C.:3", "N.C.:3"]);
    const metered = seq([["C", 4], ["F", 3]]).map((it, i) => (i === 1 ? { ...it, meter: M34 } : it));
    expect(names(ncPlacesTo(metered, M44, 9))).toEqual(["C:4", "F:3", "N.C.:3"]);
  });
  it("ohne Bedarf dasselbe Array", () => {
    const items = seq([["C", 4]]);
    expect(ncPlacesTo(items, M44, 4)).toBe(items);
  });
});

describe("Melodie eines Zeitraums ersetzen (Aufnahme, Schritt-Eingabe)", () => {
  it("Punch-in/-out über Elementgrenzen; Besitz nach Startzeit", () => {
    const items = seq([["C", 4, [m(0, 1, 60), m(2, 3, 62)]], ["F", 4, [m(1, 1, 65), m(3, 1, 64)]]]);
    const out = replaceMelodyRange(items, M44, 3, 6, [n(3, 1, 70), n(4.5, 3, 72)])!;
    expect(abs(out)).toEqual(["0/1/60", "2/1/62", "3/1/70", "4.5/1.5/72", "7/1/64"]);
    expect(own(out)).toEqual(["0/1/60 2/1/62 3/1/70", "0.5/1.5/72 3/1/64"]);
  });
  it("hinter dem Ende entstehen N.C.-Plätze bis zum Taktende; leere Timeline ab 0", () => {
    const out = replaceMelodyRange([], M34, 0, 4, [n(0, 1, 60), n(3.5, 0.5, 62)])!;
    expect(names(out)).toEqual(["N.C.:3", "N.C.:3"]);
    expect(own(out)).toEqual(["0/1/60", "0.5/0.5/62"]);
  });
  it("über 4096 Noten: null", () => {
    const many = Array.from({ length: 4097 }, (_, i) => n(i * 0.25, 0.25, 60));
    expect(replaceMelodyRange([], M44, 0, 4097 * 0.25, many)).toBeNull();
  });
  it("Note bearbeiten bzw. löschen: identifiziert über den Beginn; keine andere Note ändert sich", () => {
    const items = seq([["C", 4, [m(0, 1, 60), m(1, 1, 62), m(2, 1, 64)]]]);
    expect(editMelodyNote(items, 0.5, null)).toBeNull();
    expect(abs(editMelodyNote(items, 1, null)!.items)).toEqual(["0/1/60", "2/1/64"]);
    // Verlängern stößt an die nächste Note (legato): nichts ändert sich
    expect(editMelodyNote(items, 0, { kind: "length", steps: 1 })).toBeNull();
    expect(abs(editMelodyNote(items, 2, { kind: "length", steps: 2 })!.items)).toEqual(["0/1/60", "1/1/62", "2/1.5/64"]);
    const up = editMelodyNote(items, 2, { kind: "pitch", semis: 12 })!;
    expect(abs(up.items)).toEqual(["0/1/60", "1/1/62", "2/1/76"]);
    expect(up.note).toEqual(n(2, 1, 76));
  });
  it("gehaltene Note nach Kürzen des Elements: ↑ ändert nur die Tonhöhe, die Folgenote bleibt", () => {
    // C 3,5 mit gehaltener Note 3+1, F mit Note am Anfang (3,5)
    const items = seq([["C", 3.5, [m(3, 1, 72)]], ["F", 4, [m(0, 1, 74)]]]);
    const r = editMelodyNote(items, 3, { kind: "pitch", semis: 1 })!;
    expect(abs(r.items)).toEqual(["3/1/73", "3.5/1/74"]);
    expect(own(r.items)).toEqual(["3/1/73", "0/1/74"]);
  });
  it("Verschieben wechselt den Besitzer nach Startzeit, legt keine N.C.-Plätze an", () => {
    const items = seq([["C", 4, [m(3, 0.5, 60)]], ["F", 4, []]]);
    const r = editMelodyNote(items, 3, { kind: "move", steps: 4 })!;
    expect(own(r.items)).toEqual(["", "0/0.5/60"]);
    const last = editMelodyNote(seq([["C", 4, [m(3, 1, 60)]]]), 3, { kind: "length", steps: 1 });
    expect(last).toBeNull();
    expect(names(editMelodyNote(seq([["C", 4, [m(3, 0.5, 60)]]]), 3, { kind: "move", steps: 4 })!.items)).toEqual(["C:4"]);
  });
});

describe("Transponieren mit Melodie", () => {
  it("Abschnitt und Auswahl: Melodie um dieselben Halbtöne, außerhalb 0–127 oktaviert; N.C. bleibt", () => {
    const items = seq([["C", 4, [m(0, 1, 60)]], ["nc", 4, [m(0, 1, 127)]], ["G", 4, [m(0, 1, 67)]]]);
    const sec = transposeSection(items, C, 0, { tonic: "D", scale: "major" });
    expect(abs(sec.items)).toEqual(["0/1/62", "4/1/117", "8/1/69"]);
    expect(sec.items[1].chord).toBeNull();
    const sel = transposeItems(items, C, 1, 1, -2);
    expect(abs(sel.items)).toEqual(["0/1/60", "4/1/125", "8/1/67"]);
  });
});

describe("Loop-Bereich (Export) schneidet die Melodie mit", () => {
  it("vorn gekürzte Elemente: Abstände verschoben, hineinklingende Note beginnt am Anfang", () => {
    const items = seq([["C", 4, [m(0, 3, 60), m(3, 1, 62)]], ["F", 4, [m(0, 1, 65)]]]);
    const cut = itemsInRange(items, 2, 6);
    expect(names(cut)).toEqual(["C:2", "F:2"]);
    expect(own(cut)).toEqual(["0/1/60 1/1/62", "0/1/65"]);
  });

  it("über den Akkordwechsel gehaltene Note eines Elements vor dem Bereich erscheint ab dem Bereichsanfang", () => {
    const items = seq([["C", 4, [m(2, 4, 60)]], ["F", 4, [m(3, 1, 65)]]]);
    // Bereich ab dem Elementanfang: das F-Element bleibt ungekürzt, bekommt aber die hineinklingende Note
    expect(own(itemsInRange(items, 4, 8))).toEqual(["0/2/60 3/1/65"]);
    // Bereich mitten im F-Element: Restlänge ab dem Bereichsanfang
    expect(own(itemsInRange(items, 5, 8))).toEqual(["0/1/60 2/1/65"]);
  });

  it("hineinklingende Note mit ihrer klingenden Länge (gespeichert länger, die nächste Note beendet sie)", () => {
    // gespeichert 0–10, klingt bis zur F-Note bei 7
    const items = seq([["C", 4, [m(0, 10, 60)]], ["F", 4, [m(3, 1, 65)]]]);
    expect(own(itemsInRange(items, 5, 8))).toEqual(["0/2/60 2/1/65"]);
    // vor dem Bereich verklungen (die F-Note beendet sie bei 7): nichts hinein
    expect(own(itemsInRange(seq([["C", 4, [m(0, 10, 60)]], ["F", 2, [m(1, 1, 65)]], ["G", 4]]), 6, 10))).toEqual([""]);
  });

  it("ganzer Bereich bzw. Bereich ohne hineinklingende Note: dieselben Einträge", () => {
    const items = seq([["C", 4, [m(0, 2, 60)]], ["F", 4, [m(0, 1, 65)]]]);
    expect(itemsInRange(items, 0, 8)).toEqual(items);
    expect(itemsInRange(items, 4, 8)[0]).toBe(items[1]);
  });
});

describe("Bezugsakkord überspringt N.C.", () => {
  it("ref = letzter Akkord an bzw. vor der Stelle, prev der davor; index bleibt die Stelle", () => {
    const items = seq([["C", 4], ["F", 4], ["nc", 4], ["nc", 4]]);
    const r = referenceOf(items, items[3].id, null);
    expect(r.index).toBe(3);
    expect(r.ref?.root).toBe("F");
    expect(r.prev?.root).toBe("C");
    expect(referenceOf(seq([["nc", 4]]), null, null)).toMatchObject({ index: 0, ref: null, prev: null });
  });
});

describe("Melodie der Vorschauen (Vorschau = Ergebnis)", () => {
  it("Ersetzen eines Bereichs: Akkord davor, neue Akkorde, Akkord danach – die Melodie des Ergebnisses ab dem Akkord davor", () => {
    const items = seq([["C", 4, [m(3, 2, 60)]], ["F", 4, [m(1, 1, 62)]], ["G", 4, [m(0, 1, 64)]]]);
    // Bereich [1, 1] durch zwei Akkorde à 2 ersetzen, Vorschau mit Akkord davor (lead 1) und danach: 4 + 2 + 2 + 4
    expect(previewMelodyWindow(items, 1, 1, [2, 2], 1, 12)).toEqual([n(3, 2, 60), n(5, 1, 62), n(8, 1, 64)]);
    // ohne Akkord davor: die gehaltene Note des Elements davor klingt ab dem Anfang der Vorschau herein
    expect(previewMelodyWindow(items, 1, 1, [2, 2], 0, 8)).toEqual([n(0, 1, 60), n(1, 1, 62), n(4, 1, 64)]);
  });
  it("Einfügen (ohne Ersetzen): die neuen Akkorde sind ohne Melodie; dahinter rückt sie nach", () => {
    const items = seq([["C", 4, [m(0, 1, 60)]], ["F", 4, [m(0, 1, 62)]]]);
    expect(previewMelodyWindow(items, 1, 0, [2], 1, 6)).toEqual([n(0, 1, 60)]);
    expect(previewMelodyWindow(items, 2, 0, [4], 0, 4)).toEqual([]);
  });
  it("N.C.-Plätze ersetzen: Noten nach Startzeit", () => {
    const items = seq([["C", 4], ["nc", 4, [m(0, 1, 60), m(2, 2, 62)]], ["nc", 4, [m(1, 1, 64)]]]);
    expect(previewMelodyWindow(items, 1, 2, [2, 2, 4], 0, 8)).toEqual([n(0, 1, 60), n(2, 2, 62), n(5, 1, 64)]);
  });
});
