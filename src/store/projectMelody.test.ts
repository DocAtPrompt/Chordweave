import { describe, expect, it } from "vitest";
import { leadSequence, makeChord, voiceChord, type Chord, type Key, type Quality } from "../theory";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { ProjectStore } from "./project.svelte";
import { leadInserted } from "./leading";
import { absoluteNotes, type AbsNote } from "./melody";
import type { TimelineItem } from "./progression";

const ch = (t: string, extra: Partial<Chord> = {}): Chord => {
  const [r, q] = t.split(":");
  return makeChord(r, (q ?? "maj") as Quality, extra);
};
const seq = (s: string) => s.split(" ").map((t) => ch(t));
const n = (start: number, beats: number, pitch: number, velocity = 100): AbsNote => ({ start, beats, pitch, velocity });
const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };

/** Projekt mit Elementen ("nc" = N.C.), je 4 Schläge, ohne Verlaufsschritte. */
function store(s: string, style: "classical" | "jazzPop" | "off" = "jazzPop", auto = false): ProjectStore {
  const p = new ProjectStore();
  p.voiceLeading = style;
  p.autoRevoice = auto;
  s.split(" ").forEach((t, i) => (t === "nc" ? p.insertNc(i, 4) : p.insertAt(i, ch(t), 4)));
  p.select(null);
  return p;
}
const names = (p: ProjectStore | TimelineItem[]) => (Array.isArray(p) ? p : p.items).map((i) => `${i.chord ? i.chord.root : "N.C."}:${i.beats}`);
const abs = (p: ProjectStore) => absoluteNotes(p.items).map((x) => `${x.start}/${x.beats}/${x.pitch}`);
const sounds = (cs: readonly (Chord | null)[]) => cs.map((c) => (c ? voiceChord(c).join(",") : "–"));

describe("N.C. anlegen und füllen", () => {
  it("N.C. einfügen: ein Takt der dort geltenden Taktart, gewählt, ein Verlaufsschritt", () => {
    const p = store("C F");
    p.setMeterChange(1, { num: 3, den: 4 });
    expect(p.insertNc(2)).toBe(true);
    expect(names(p)).toEqual(["C:4", "F:4", "N.C.:3"]);
    expect(p.selectedIsNc).toBe(true);
    p.undo();
    expect(names(p)).toEqual(["C:4", "F:4"]);
  });
  it("„Akkord entfernen, Melodie behalten“: Länge, Wechsel und Melodie bleiben, eigenes Pattern entfällt", () => {
    const p = store("C F G");
    p.setKeyChange(1, G, "reinterpret");
    p.select(p.items[1].id);
    p.giveSelectedOwnPattern();
    p.replaceMelody(4, 8, [n(4, 1, 65), n(6, 2, 67)]);
    const id = p.items[1].id;
    expect(p.clearChord(id)).toBe(true);
    expect(p.items[1]).toMatchObject({ chord: null, beats: 4, key: G });
    expect(p.items[1].patternId).toBeUndefined();
    expect(abs(p)).toEqual(["4/1/65", "6/2/67"]);
    expect(p.clearChord(id)).toBe(false);
    p.undo();
    expect(p.items[1].chord?.root).toBe("F");
  });
  it("Vorschlag bzw. Übernehmen bei gewähltem N.C. ersetzt es; geführt vom Akkord davor", () => {
    for (const style of ["jazzPop", "classical", "off"] as const) {
      const p = store("C nc G", style);
      p.replaceMelody(4, 8, [n(4, 2, 72)]);
      const prev = p.items[0].chord!;
      p.select(p.items[1].id);
      expect(p.insertAfterReference(ch("A:m"))).toBe(true);
      expect(names(p)).toEqual(["C:4", "A:4", "G:4"]);
      expect(p.items[1].melody).toEqual([{ at: 0, beats: 2, pitch: 72, velocity: 100 }]);
      expect(p.selectedId).toBe(p.items[1].id);
      expect(sounds([p.items[1].chord])).toEqual(sounds(leadInserted(prev, [ch("A:m")], null, p.leadStyle, C)));
    }
  });
  it("Bezugsakkord der Vorschläge ist der letzte Akkord vor dem N.C.; Inspektor-Änderung am N.C. wirkt nicht", () => {
    const p = store("C F nc");
    p.select(p.items[2].id);
    expect(p.reference.ref?.root).toBe("F");
    expect(p.reference.prev?.root).toBe("C");
    p.setCurrent(ch("D"));
    expect(p.items[2].chord).toBeNull();
  });
});

describe("Mehrfach-Einfügen auf N.C. (Vorlagen, Generator, Route)", () => {
  it("die eingefügten Akkorde reichen nicht: der Rest bleibt N.C. (verkürzt), Noten nach Startzeit", () => {
    const p = store("C nc nc G");
    p.replaceMelody(4, 12, [n(4, 1, 60), n(9, 1, 62), n(11, 1, 64)]);
    p.select(p.items[1].id);
    expect(p.insertMany(seq("D:m E:m"), [2, 4], "afterSelection")).toBe(true);
    expect(names(p)).toEqual(["C:4", "D:2", "E:4", "N.C.:2", "G:4"]);
    expect(abs(p)).toEqual(["4/1/60", "9/1/62", "11/1/64"]);
    expect(p.items[1].melody?.length).toBe(1);
    expect(p.items[3].melody?.length).toBe(1);
  });
  it("die eingefügten Akkorde reichen weiter: die folgenden Elemente rücken nach", () => {
    const p = store("C nc nc G");
    p.replaceMelody(12, 13, [n(12, 1, 67)]);
    p.select(p.items[1].id);
    expect(p.insertMany(seq("D:m E:m F"), [4, 4, 4], "afterSelection")).toBe(true);
    expect(names(p)).toEqual(["C:4", "D:4", "E:4", "F:4", "G:4"]);
    expect(abs(p)).toEqual(["16/1/67"]);
  });
  it("„Timeline ersetzen“ behält die Melodie: Noten nach Startzeit auf die neuen Elemente, Rest als N.C.", () => {
    const p = store("C F G");
    p.replaceMelody(0, 12, [n(0, 1, 72), n(5, 1, 74), n(9, 2, 76)]);
    expect(p.insertMany(seq("A:m D:m"), [4, 2], "replace")).toBe(true);
    expect(names(p)).toEqual(["A:4", "D:2", "N.C.:6"]);
    expect(abs(p)).toEqual(["0/1/72", "5/1/74", "9/2/76"]);
    expect(p.items[1].melody).toEqual([{ at: 1, beats: 1, pitch: 74, velocity: 100 }]);
    p.undo();
    expect(names(p)).toEqual(["C:4", "F:4", "G:4"]);
    // reichen die neuen Akkorde, kein N.C. (wie ohne Melodie)
    const q = store("C F");
    q.replaceMelody(0, 8, [n(1, 1, 60)]);
    q.insertMany(seq("A:m"), [8], "replace");
    expect(names(q)).toEqual(["A:8"]);
    expect(abs(q)).toEqual(["1/1/60"]);
  });
  it("Route auf einem N.C. ersetzt ebenso; mit Tonartwechsel", () => {
    const p = store("C nc G");
    p.select(p.items[1].id);
    expect(p.insertRoute(seq("D:m"), [2], G)).toBe(true);
    expect(names(p)).toEqual(["C:4", "D:2", "N.C.:2", "G:4"]);
    expect(p.items[1].key).toEqual(G);
  });
  it("Vorschau = Ergebnis (Einfügestelle über insertPlace), mit und ohne Nachführen", () => {
    for (const style of ["jazzPop", "classical"] as const) {
      for (const auto of [false, true]) {
        const tpl = seq("D:m G C");
        const p = store("C F nc nc A:m", style, auto);
        p.select(p.items[2].id);
        const place = p.insertPlace("afterSelection", [2, 2, 4]);
        expect(place).toMatchObject({ at: 2, remove: 2 });
        const preview = p.voicedPreview(tpl, undefined, 0, place, [2, 2, 4]);
        p.insertMany(tpl, [2, 2, 4], "afterSelection");
        expect(sounds(p.items.slice(2, 5).map((i) => i.chord)), `${style} ${auto}`).toEqual(sounds(preview));
      }
    }
  });
});

describe("Vorschau = Ergebnis mit N.C. (Route, Reharmonisierung)", () => {
  it("Route auf einem N.C.: Bezugsakkord vorn wie im ModulatePanel", () => {
    for (const style of ["jazzPop", "classical"] as const) {
      for (const auto of [false, true]) {
        const p = store("C F nc A:m", style, auto);
        p.select(p.items[2].id);
        const route = seq("D:7 G");
        const place = p.insertPlace("route", [2, 2], G);
        const ref = p.items[place.at - 1];
        const preview = p.voicedPreview([ref.chord, ...route], null, 0, place, [ref.beats, 2, 2]).slice(1);
        p.insertRoute(route, [2, 2], G);
        expect(sounds(p.items.slice(2, 4).map((i) => i.chord)), `${style} ${auto}`).toEqual(sounds(preview));
      }
    }
  });
  it("Reharmonisierung mit N.C. vor dem Bereich: geführt vom Akkord vor dem N.C.", () => {
    for (const style of ["jazzPop", "classical"] as const) {
      for (const auto of [false, true]) {
        const p = store("C nc G A:m", style, auto);
        const variant = [ch("D:m7"), ch("G:7")];
        const preview = p.voicedPreview([null, ...variant, p.items[3].chord], null, 1, { at: 2, remove: 1 }, [p.items[1].beats, 2, 2, p.items[3].beats]).slice(1, 3);
        p.replaceRange(2, 2, variant, [2, 2]);
        expect(sounds(p.items.slice(2, 4).map((i) => i.chord)), `${style} ${auto}`).toEqual(sounds(preview));
      }
    }
  });
});

describe("Vorschauen spielen die Melodie mit (Vorschau = Ergebnis)", () => {
  /** Klingende Melodie im Fenster [from, from + len) relativ, wie `previewMelody` sie liefert. */
  const window = (p: ProjectStore, from: number, len: number) =>
    p.melody.flatMap((x) => {
      const s0 = Math.max(x.start, from);
      const e0 = Math.min(x.start + x.beats, from + len);
      return e0 > s0 ? [n(s0 - from, e0 - s0, x.pitch, x.velocity)] : [];
    });
  it("Reharmonisierung: Akkord davor, Variante, Akkord danach mit der Melodie des Ergebnisses", () => {
    const p = store("C F G A:m");
    p.replaceMelody(0, 16, [n(3, 2, 60), n(5, 1, 62), n(9, 1, 64), n(12, 1, 65)]);
    const cs = [ch("D:m"), ch("G")];
    const preview = p.previewMelody([4, 2, 2, 4], null, 1, { at: 1, remove: 2 });
    expect(p.replaceRange(1, 2, cs, [4, 4])).toBe(true);
    expect(preview).toEqual(window(p, 0, 12));
    expect(preview.length).toBe(3);
  });
  it("Vorlage auf N.C.-Plätzen und Route: Noten nach Startzeit; Anhängen ohne Melodie", () => {
    const p = store("C nc nc");
    p.replaceMelody(0, 12, [n(4, 1, 60), n(9, 2, 62)]);
    p.select(p.items[1].id);
    const place = p.insertPlace("afterSelection", [2, 2, 2]);
    const preview = p.previewMelody([2, 2, 2], undefined, 0, place);
    p.insertMany(seq("D:m G C"), [2, 2, 2], "afterSelection");
    expect(preview).toEqual(window(p, 4, 6));
    expect(preview).toEqual([n(0, 1, 60), n(5, 1, 62)]);
    expect(p.previewMelody([4], undefined, 0, p.insertPlace("append", [4]))).toEqual([]);
    // Route nach dem Bezug: Bezugsakkord vorn (from = null), die Melodie des Bezugs klingt mit
    const q = store("C F");
    q.replaceMelody(0, 8, [n(1, 1, 60), n(5, 1, 62)]);
    q.select(q.items[0].id);
    const rp = q.insertPlace("route", [2, 2]);
    expect(q.previewMelody([4, 2, 2], null, 0, rp)).toEqual([n(1, 1, 60)]);
  });
});

describe("Ersetzen eines Bereichs mit N.C. und Melodie (Reharmonisierung)", () => {
  it("N.C. bleibt N.C., Melodie nach Startzeit, Führung über das N.C. hinweg", () => {
    const p = store("C nc G F");
    p.replaceMelody(0, 12, [n(1, 1, 60), n(5, 1, 62), n(9, 1, 64)]);
    expect(p.replaceRange(0, 2, [ch("A:m"), null, ch("D:7"), ch("G")], [4, 4, 2, 2])).toBe(true);
    expect(names(p)).toEqual(["A:4", "N.C.:4", "D:2", "G:2", "F:4"]);
    expect(abs(p)).toEqual(["1/1/60", "5/1/62", "9/1/64"]);
  });
  it("kürzerer Ersatz: Noten dahinter bekommen einen N.C.-Platz (keine Melodie geht verloren)", () => {
    const p = store("C F G");
    p.replaceMelody(0, 8, [n(6, 1, 65)]);
    expect(p.replaceRange(0, 1, [ch("D:m")], [4])).toBe(true);
    expect(names(p)).toEqual(["D:4", "N.C.:4", "G:4"]);
    expect(abs(p)).toEqual(["6/1/65"]);
  });
  it("Löschen eines Bereichs löscht die Melodie mit, Verschieben nimmt sie mit", () => {
    const p = store("C F G A:m");
    p.replaceMelody(0, 16, [n(0, 1, 60), n(4, 1, 65), n(8, 1, 67), n(12, 1, 69)]);
    p.move(p.items[0].id, 4);
    expect(abs(p)).toEqual(["0/1/65", "4/1/67", "8/1/69", "12/1/60"]);
    p.select(p.items[0].id);
    p.extendSelection(p.items[1].id);
    p.removeRange();
    expect(abs(p)).toEqual(["0/1/69", "4/1/60"]);
    p.remove(p.items[0].id);
    expect(abs(p)).toEqual(["0/1/60"]);
  });
});

describe("Stimmführung überspringt N.C.", () => {
  it("Neu führen: wie die Folge ohne N.C.; N.C. bleiben", () => {
    for (const style of ["jazzPop", "classical"] as const) {
      const p = store("C nc A:m nc nc F G", style);
      const plan = p.revoicePlan()!;
      const real = plan.before.filter((c): c is Chord => !!c);
      const expected = leadSequence(real, style, { keys: real.map(() => C) });
      expect(sounds(plan.after.filter((c) => c)), style).toEqual(sounds(expected));
      expect(plan.after.map((c) => c === null)).toEqual([false, true, false, true, true, false, false]);
      expect(plan.total).toBe(4);
      p.applyRevoice(plan);
      expect(sounds(p.items.map((i) => i.chord))).toEqual(sounds(plan.after));
    }
  });
  it("Neu führen mit einer Auswahl aus N.C. bzw. nur einem Akkord: die ganze Folge (Bereich ab zwei Akkorden)", () => {
    const p = store("C G nc nc A:m F");
    p.select(p.items[2].id);
    p.extendSelection(p.items[3].id);
    const plan = p.revoicePlan()!;
    expect([plan.from, plan.to, plan.total]).toEqual([0, 5, 4]);
    p.extendSelection(p.items[4].id);
    expect([p.revoicePlan()!.from, p.revoicePlan()!.to]).toEqual([0, 5]);
    p.select(p.items[1].id);
    p.extendSelection(p.items[4].id);
    expect([p.revoicePlan()!.from, p.revoicePlan()!.to, p.revoicePlan()!.total]).toEqual([1, 4, 2]);
  });
  it("automatisch nachführen mit N.C.: N.C. bleibt, Akkorde wie ohne N.C.", () => {
    const p = store("C G A:m F", "jazzPop", true);
    const without = sounds(p.items.map((i) => i.chord));
    p.insertNc(2, 4);
    expect(sounds(p.items.map((i) => i.chord).filter((c) => c))).toEqual(without);
  });
  it("Bass-Vorschläge nur mit Akkorden als direkten Nachbarn; Index = Platz in der Timeline", () => {
    const base = store("C G A:m F");
    expect(base.bassSuggestions.map((s) => s.index)).toEqual([1]);
    const p = store("C nc G A:m F");
    expect(p.bassSuggestions.map((s) => s.index)).toEqual([]);
    const q = store("nc C G A:m F");
    expect(q.bassSuggestions.map((s) => s.index)).toEqual([2]);
    expect(q.acceptBassSuggestion(2)).toBe(true);
    expect(q.items[2].chord?.inversion).toBe(1);
    expect(q.items[0].chord).toBeNull();
  });
  it("Inspektor-Bass am Akkord nach einem N.C.: Nachbarn sind die Akkorde davor und danach", () => {
    const p = store("C nc G A:m");
    expect(p.setInversion(p.items[2].id, 1)).toBe(true);
    expect(p.items[2].chord).toMatchObject({ inversion: 1, pinned: true });
    expect(p.setInversion(p.items[1].id, 1)).toBe(false);
  });
});

describe("Melodie bearbeiten im Store", () => {
  it("Aufnahme ersetzt den Zeitraum in einem Verlaufsschritt, hinter dem Ende N.C.-Plätze", () => {
    const p = store("C F");
    expect(p.replaceMelody(4, 14, [n(4, 1, 60), n(9, 1, 62), n(13, 0.5, 64)])).toBe(true);
    expect(names(p)).toEqual(["C:4", "F:4", "N.C.:4", "N.C.:4"]);
    expect(p.melody).toEqual([n(4, 1, 60), n(9, 1, 62), n(13, 0.5, 64)]);
    p.undo();
    expect(names(p)).toEqual(["C:4", "F:4"]);
    expect(p.melody).toEqual([]);
    p.redo();
    expect(p.melodyNoteCount).toBe(3);
  });
  it("Schritt-Eingabe: je Note bzw. Pause ein Verlaufsschritt, überschreibt", () => {
    const p = store("C");
    p.writeStep(0, 1, { pitch: 60, velocity: 90 });
    p.writeStep(1, 0.5, { pitch: 62, velocity: 90 });
    p.writeStep(1.5, 4, { pitch: 64, velocity: 90 });
    expect(names(p)).toEqual(["C:4", "N.C.:4"]);
    p.writeStep(0.5, 1, null);
    expect(abs(p)).toEqual(["0/0.5/60", "1.5/4/64"]);
    p.undo();
    expect(abs(p)).toEqual(["0/1/60", "1/0.5/62", "1.5/4/64"]);
    p.undo();
    expect(names(p)).toEqual(["C:4"]);
  });
  it("Note setzen, ändern, löschen; Grenze bzw. fehlende Note → null/false", () => {
    const p = store("C F");
    p.addNote(n(1, 1, 60));
    expect(p.editNote(1, { kind: "pitch", semis: 12 })).toEqual(n(1, 1, 72));
    expect(p.editNote(1, { kind: "pitch", semis: 56 })).toBeNull();
    expect(p.editNote(3, { kind: "pitch", semis: 1 })).toBeNull();
    expect(p.editNote(1, { kind: "move", steps: 16 })).toEqual(n(5, 1, 72));
    expect(p.items[1].melody).toEqual([{ at: 1, beats: 1, pitch: 72, velocity: 100 }]);
    expect(p.removeNote(5)).toBe(true);
    expect(p.removeNote(5)).toBe(false);
    expect(p.melody).toEqual([]);
  });
  it("Bearbeiten löscht nie eine andere Note und legt keine N.C.-Plätze an", () => {
    // ↑ an einer gehaltenen Note nach Kürzen des Elements
    const p = store("C F");
    p.replaceMelody(0, 8, [n(3, 1, 72), n(4, 1, 74)]);
    p.resize(p.items[0].id, 3.5, true);
    expect(p.editNote(3, { kind: "pitch", semis: 1 })).not.toBeNull();
    expect(abs(p)).toEqual(["3/1/73", "3.5/1/74"]);
    // → an legato folgender Note verlängert nicht
    const q = store("C F");
    q.replaceMelody(0, 8, [n(0, 1, 72), n(1, 1, 74)]);
    expect(q.editNote(0, { kind: "length", steps: 1 })).toBeNull();
    expect(q.editNote(0, { kind: "move", steps: 1 })).toBeNull();
    expect(abs(q)).toEqual(["0/1/72", "1/1/74"]);
    // → an der letzten Note stößt an das Ende der Folge, kein N.C.-Takt
    const r = store("C F");
    r.replaceMelody(0, 8, [n(7, 1, 72)]);
    expect(r.editNote(7, { kind: "length", steps: 1 })).toBeNull();
    expect(names(r)).toEqual(["C:4", "F:4"]);
    // Doppelklick-Setzen: höchstens bis zum Ende der Folge, ohne N.C.; dahinter nichts
    expect(r.addNote(n(6, 4, 60))).toBe(true);
    expect(abs(r)).toEqual(["6/2/60"]);
    expect(names(r)).toEqual(["C:4", "F:4"]);
    expect(r.addNote(n(8, 1, 60))).toBe(false);
  });
  it("Tastenfolge an derselben Note: ohne eigenen Schritt (record = false) – ein Rückgängig für alle", () => {
    const p = store("C");
    p.replaceMelody(0, 4, [n(0, 1, 60)]);
    p.editNote(0, { kind: "pitch", semis: 1 });
    p.editNote(0, { kind: "pitch", semis: 1 }, false);
    p.editNote(0, { kind: "pitch", semis: 1 }, false);
    expect(abs(p)).toEqual(["0/1/63"]);
    p.undo();
    expect(abs(p)).toEqual(["0/1/60"]);
    expect(p.redo()).toBe(true);
    expect(abs(p)).toEqual(["0/1/63"]);
  });
  it("Grenze 4096 Noten", () => {
    const p = store("C");
    const many = Array.from({ length: 4096 }, (_, i) => n(i * 0.25, 0.25, 60));
    expect(p.replaceMelody(0, 1024, many)).toBe(true);
    expect(p.melodyNoteCount).toBe(4096);
    expect(p.addNote(n(1024, 1, 60))).toBe(false);
    expect(p.writeStep(0, 0.25, { pitch: 61, velocity: 90 })).toBe(true);
  });
  it("Transponieren der Auswahl verschiebt die Melodie mit; neu deuten nicht", () => {
    const p = store("C F G");
    p.replaceMelody(0, 12, [n(0, 1, 60), n(4, 1, 65), n(8, 1, 67)]);
    p.select(p.items[1].id);
    p.transposeSelection(2);
    expect(abs(p)).toEqual(["0/1/60", "4/1/67", "8/1/67"]);
    p.setKeyChange(2, G, "reinterpret");
    expect(abs(p)).toEqual(["0/1/60", "4/1/67", "8/1/67"]);
    p.setKeyChange(2, { tonic: "A", scale: "major" }, "transpose");
    expect(abs(p)).toEqual(["0/1/60", "4/1/67", "8/1/69"]);
  });
  it("Länge ändern (Ziehen) und Undo", () => {
    const p = store("C F");
    p.replaceMelody(0, 8, [n(0, 1, 60), n(3, 1, 62), n(4, 1, 65)]);
    p.resize(p.items[0].id, 3, true);
    expect(abs(p)).toEqual(["0/1/60", "3/1/65"]);
    p.resize(p.items[0].id, 3.5);
    expect(abs(p)).toEqual(["0/1/60", "3.5/1/65"]);
    p.undo();
    expect(abs(p)).toEqual(["0/1/60", "3/1/62", "4/1/65"]);
  });
  it("„Melodie als Spitzenton“: Verlaufsschritt", () => {
    const p = store("C");
    p.setMelodyAsTop(true);
    expect(p.melodyAsTop).toBe(true);
    p.undo();
    expect(p.melodyAsTop).toBe(false);
  });
});

describe("Projektfelder und Datei", () => {
  it("Melodieklang, Lautstärke, Stumm-Schalter, Spitzenton und Melodie überstehen Speichern/Laden", () => {
    const p = store("C nc G");
    p.replaceMelody(0, 12, [n(0, 1, 60), n(4.25, 2, 62, 80)]);
    Object.assign(p, { melodySoundId: "piano", melodyVolume: 0.7, melodyMuted: true, chordsMuted: true });
    p.setMelodyAsTop(true);
    const text = serializeProject(p.toData());
    const r = parseProject(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const q = new ProjectStore(r.data);
    expect([q.melodySoundId, q.melodyVolume, q.melodyMuted, q.chordsMuted, q.melodyAsTop]).toEqual(["piano", 0.7, true, true, true]);
    expect(q.items[1].chord).toBeNull();
    expect(q.melody).toEqual(p.melody);
    expect(serializeProject(q.toData())).toBe(text);
  });
  it("Vorgaben werden nicht geschrieben (Projekte ohne Melodie bleiben bis auf die Version gleich)", () => {
    const raw = JSON.parse(serializeProject(store("C F").toData()));
    for (const k of ["melodySoundId", "melodyVolume", "melodyMuted", "chordsMuted", "melodyAsTop"]) expect(k in raw).toBe(false);
    expect(raw.items.every((i: object) => !("melody" in i))).toBe(true);
  });
  it("alte Darstellung: N.C. funktioniert, die alte Kette überspringt es", () => {
    const data = new ProjectStore().toData();
    const items = seq("C F").map((chord, i) => ({ id: `i${i}`, chord, beats: 4 }));
    const raw = JSON.parse(serializeProject({ ...data, items }));
    const { voiceLeading: _v, autoRevoice: _a, ...rest } = raw;
    const r = parseProject(JSON.stringify({ ...rest, version: 3, autoVoiceLead: true }));
    if (!r.ok) throw new Error("ungültig");
    const p = new ProjectStore(r.data);
    expect(p.legacyVoicing).toBe(true);
    p.insertNc(1, 4);
    p.revoice();
    expect(names(p)).toEqual(["C:4", "N.C.:4", "F:4"]);
    expect(p.items[1].chord).toBeNull();
  });
});
