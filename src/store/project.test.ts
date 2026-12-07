import { afterEach, describe, expect, it } from "vitest";
import { makeChord, voiceChord, voiceLead } from "../theory";
import { PRESETS } from "../pattern/presets";
import { MAX_GRIPS_PER_INSTRUMENT, MAX_ITEMS, MAX_PATTERNS, MAX_PROJECT_NAME } from "../persistence/projectFile";
import { MAX_PATTERN_NAME } from "../pattern/model";
import { ProjectStore, defaultProjectData } from "./project.svelte";
import { GUITAR, findGrips, gripId } from "../fretboard";
import { setLocale } from "../i18n/locale.svelte";

const C = makeChord("C", "maj");
const F = makeChord("F", "maj");
const G = makeChord("G", "maj");

function store(): ProjectStore {
  const p = new ProjectStore();
  p.voiceLeading = "off";
  p.append(C);
  p.append(F);
  p.append(G);
  return p;
}
const roots = (p: ProjectStore) => p.items.map((i) => i.chord!.root);

/** Projekt in der alten Darstellung (altes Verhalten bis zur Umstellung) mit C F G, Stil = alter Schalter an. */
function legacyStore(): ProjectStore {
  const p = new ProjectStore({ ...defaultProjectData(), voiceLeading: "off", legacyVoicing: true });
  p.append(C);
  p.append(F);
  p.append(G);
  p.voiceLeading = "jazzPop";
  return p;
}

describe("ProjectStore", () => {
  it("hebt die Auswahl auf, wenn Rückgängig das Element entfernt", () => {
    const p = store();
    expect(p.selectedId).toBe(p.items[2].id);
    p.undo();
    expect(p.selectedId).toBeNull();
    p.redo();
    expect(p.items).toHaveLength(3);
    p.select(p.items[0].id);
    p.undo();
    expect(p.selectedId).toBe(p.items[0].id);
  });

  it("hebt die Auswahl nach Wiederholen auf, wenn das Element fehlt", () => {
    const p = store();
    const id = p.items[1].id;
    p.remove(id);
    p.undo();
    p.select(id);
    p.redo();
    expect(p.selectedId).toBeNull();
  });

  it("legt keinen Verlaufsschritt an, wenn sich nichts ändert", () => {
    const p = store();
    p.move(p.items[1].id, 1);
    p.move(p.items[1].id, 2);
    p.remove("gibt-es-nicht");
    expect(roots(p)).toEqual(["C", "F", "G"]);
    p.undo();
    expect(roots(p)).toEqual(["C", "F"]);
  });

  it("legt keinen Verlaufsschritt an, wenn der Akkord gleich bleibt", () => {
    const p = store();
    p.select(p.items[0].id);
    p.setCurrent({ ...C });
    p.undo();
    expect(roots(p)).toEqual(["C", "F"]);
  });

  it("ignoriert das Entfernen einer unbekannten ID", () => {
    const p = store();
    const before = p.items;
    p.remove("gibt-es-nicht");
    expect(p.items).toBe(before);
  });

  it("ändert die Länge mit Verlaufsschritt nur bei echter Änderung", () => {
    const p = store();
    const id = p.items[0].id;
    expect(p.resize(id, 4.2, true)).toBe(false);
    expect(p.resize(id, 6, true)).toBe(true);
    expect(p.resize(id, 7, false)).toBe(true);
    expect(p.items[0].beats).toBe(7);
    p.undo();
    expect(p.items[0].beats).toBe(4);
  });

  it("begrenzt BPM auf 40..240 und behält bei ungültiger Eingabe den Wert", () => {
    const p = new ProjectStore();
    p.setBpm(300);
    expect(p.bpm).toBe(240);
    p.setBpm(10);
    expect(p.bpm).toBe(40);
    p.setBpm(99.6);
    expect(p.bpm).toBe(100);
    p.setBpm(Number.NaN);
    expect(p.bpm).toBe(100);
  });

  it("kürzt das Loop-Ende auf die Projektlänge", () => {
    const p = store();
    p.loop = { enabled: true, start: 8, end: 20 };
    expect(p.loopRange).toEqual({ start: 8, end: 12 });
    p.loop = { enabled: true, start: 12, end: 20 };
    expect(p.loopRange).toEqual({ start: 0, end: 12 });
  });

  it("spielt ohne Loop den ganzen Song", () => {
    const p = store();
    p.loop = { enabled: false, start: 4, end: 8 };
    expect(p.playRange).toEqual({ start: 0, end: 12 });
    p.loop.enabled = true;
    expect(p.playRange).toEqual({ start: 4, end: 8 });
  });

  it("setzt den Loop auf den ganzen Song zurück und loopt weiter", () => {
    const p = store();
    p.loop = { enabled: true, start: 4, end: 8 };
    p.clearLoop();
    expect(p.loop).toEqual({ enabled: true, start: 0, end: 0 });
    expect(p.playRange).toEqual({ start: 0, end: 12 });
  });
});

describe("ProjectStore – Patterns", () => {
  it("startet mit „Liegend“ als Standard", () => {
    const p = new ProjectStore();
    expect(p.patterns).toHaveLength(1);
    expect(p.defaultPattern.name).toBe("Liegend");
    expect(p.editingPattern.id).toBe(p.defaultPatternId);
  });

  it("macht Pattern-Änderungen rückgängig", () => {
    const p = new ProjectStore();
    const id = p.defaultPatternId;
    p.updatePattern(id, (x) => ({ ...x, swing: 0.3 }));
    expect(p.defaultPattern.swing).toBe(0.3);
    p.undo();
    expect(p.defaultPattern.swing).toBe(0);
    p.redo();
    expect(p.defaultPattern.swing).toBe(0.3);
  });

  it("legt ohne Änderung keinen Verlaufsschritt an", () => {
    const p = store();
    p.updatePattern(p.defaultPatternId, (x) => x);
    p.undo();
    expect(p.items).toHaveLength(2);
  });

  it("gibt dem ausgewählten Akkord ein eigenes Pattern", () => {
    const p = store();
    p.select(p.items[1].id);
    expect(p.editingOverride).toBe(false);
    p.giveSelectedOwnPattern(PRESETS.find((x) => x.id === "preset-bossa")!);
    expect(p.editingOverride).toBe(true);
    expect(p.editingPattern.name).toBe("Bossa (F)");
    expect(p.items[1].patternId).toBe(p.editingPattern.id);
    p.undo();
    expect(p.items[1].patternId).toBeUndefined();
    expect(p.patterns).toHaveLength(1);
  });

  it("löscht Patterns außer dem Standard und löst Verweise", () => {
    const p = store();
    p.select(p.items[0].id);
    p.giveSelectedOwnPattern();
    const own = p.items[0].patternId!;
    p.deletePattern(p.defaultPatternId);
    expect(p.patterns).toHaveLength(2);
    p.deletePattern(own);
    expect(p.patterns).toHaveLength(1);
    expect(p.items[0].patternId).toBeUndefined();
  });

  it("lädt Vorlagen in ein Pattern und behält die ID", () => {
    const p = new ProjectStore();
    const id = p.defaultPatternId;
    p.loadIntoPattern(id, PRESETS.find((x) => x.id === "preset-eighths")!);
    expect(p.defaultPattern.id).toBe(id);
    expect(p.defaultPattern.name).toBe("Achtel");
    expect(p.defaultPattern.steps.filter((s) => s.on)).toHaveLength(8);
  });

  it("serialisiert und lädt Projektdaten mit leerem Verlauf", () => {
    const p = store();
    p.name = "Idee";
    p.setBpm(120);
    const data = p.toData();
    const q = new ProjectStore(data);
    expect(q.toData()).toEqual(data);
    q.undo();
    expect(q.items).toHaveLength(3);
    p.reset();
    expect(p.items).toHaveLength(0);
    expect(p.name).toBe("Neue Akkordfolge");
  });

  it("verweigert mehr als die erlaubte Zahl an Patterns", () => {
    const p = store();
    const first = p.patterns[0].id;
    while (p.patterns.length < MAX_PATTERNS) expect(p.duplicatePattern(first)).not.toBeNull();
    expect(p.duplicatePattern(first)).toBeNull();
    p.select(p.items[0].id);
    expect(p.giveSelectedOwnPattern()).toBe(false);
    expect(p.patterns).toHaveLength(MAX_PATTERNS);
    expect(p.items[0].patternId).toBeUndefined();
  });

  it("gibt dem Akkord ein eigenes Pattern und meldet Erfolg", () => {
    const p = store();
    expect(p.giveSelectedOwnPattern()).toBe(true);
    expect(p.selected?.patternId).toBe(p.patterns[1].id);
  });

  it("fügt über die Höchstzahl hinaus keine Akkorde ein", () => {
    const p = store();
    while (p.items.length < MAX_ITEMS) p.append(C);
    const before = p.items;
    expect(p.insertAt(0, F)).toBe(false);
    expect(p.items).toBe(before);
  });

  it("lässt Kopie-Namen nicht anwachsen und kürzt sie", () => {
    const p = store();
    const id = p.duplicatePattern(p.patterns[0].id)!;
    const id2 = p.duplicatePattern(id)!;
    expect(p.pattern(id2)!.name).toBe(p.pattern(id)!.name);
    p.updatePattern(id2, (x) => ({ ...x, name: "y".repeat(500) }));
    expect(p.pattern(id2)!.name).toHaveLength(MAX_PATTERN_NAME);
    expect(p.pattern(p.duplicatePattern(id2)!)!.name.length).toBeLessThanOrEqual(MAX_PATTERN_NAME);
  });

  it("setzt den Projektnamen getrimmt, gekürzt und nie leer", () => {
    const p = store();
    p.setName("  Idee  ");
    expect(p.name).toBe("Idee");
    p.setName("   ");
    expect(p.name).toBe("Idee");
    p.setName("z".repeat(500));
    expect(p.name).toHaveLength(MAX_PROJECT_NAME);
  });
});

describe("ProjectStore – angezeigtes Pattern", () => {
  it("zeigt ohne Auswahl ein gewähltes, auch unbenutztes Pattern", () => {
    const p = store();
    p.select(null);
    const copy = p.duplicatePattern(p.defaultPatternId)!;
    expect(p.isPatternUsed(copy)).toBe(false);
    expect(p.isPatternUsed(p.defaultPatternId)).toBe(true);
    p.choosePattern(copy);
    expect(p.viewPatternId).toBe(copy);
    expect(p.editingPattern.id).toBe(copy);
    // Anzeige ist kein Verlaufsschritt.
    p.undo();
    expect(p.patterns).toHaveLength(1);
    expect(p.editingPattern.id).toBe(p.defaultPatternId);
  });

  it("mit Auswahl gilt das Pattern des Akkords und die Wahl weist zu", () => {
    const p = store();
    p.select(null);
    const copy = p.duplicatePattern(p.defaultPatternId)!;
    p.choosePattern(copy);
    p.select(p.items[1].id);
    expect(p.editingPattern.id).toBe(p.defaultPatternId);
    p.choosePattern(copy);
    expect(p.items[1].patternId).toBe(copy);
    expect(p.editingPattern.id).toBe(copy);
    p.choosePattern(p.defaultPatternId);
    expect(p.items[1].patternId).toBeUndefined();
  });

  it("zeigt nach dem Duplizieren die Kopie", () => {
    const p = store();
    p.select(null);
    const copy = p.duplicateEditing()!;
    expect(p.viewPatternId).toBe(copy);
    expect(p.editingPattern.id).toBe(copy);
    p.select(p.items[0].id);
    const second = p.duplicateEditing()!;
    expect(p.items[0].patternId).toBe(second);
    expect(p.editingPattern.id).toBe(second);
    p.undo();
    expect(p.items[0].patternId).toBeUndefined();
    expect(p.patterns).toHaveLength(2);
  });

  it("fällt nach dem Löschen des angezeigten Patterns auf den Standard zurück", () => {
    const p = store();
    p.select(null);
    const copy = p.duplicateEditing()!;
    p.deletePattern(copy);
    expect(p.viewPatternId).toBeNull();
    expect(p.editingPattern.id).toBe(p.defaultPatternId);
    p.select(p.items[2].id);
    const own = p.duplicateEditing()!;
    p.deletePattern(own);
    expect(p.items[2].patternId).toBeUndefined();
    expect(p.editingPattern.id).toBe(p.defaultPatternId);
  });

  it("„Als Standard“ entfernt die eigene Zuweisung des ausgewählten Akkords", () => {
    const p = store();
    p.select(null);
    p.select(p.items[1].id);
    p.giveSelectedOwnPattern();
    const own = p.items[1].patternId!;
    p.setDefaultPattern(own);
    expect(p.defaultPatternId).toBe(own);
    expect(p.items[1].patternId).toBeUndefined();
    expect(p.editingPattern.id).toBe(own);
    p.undo();
    expect(p.items[1].patternId).toBe(own);
    expect(p.defaultPatternId).not.toBe(own);
  });

  it("setzt das angezeigte Pattern beim Laden zurück", () => {
    const p = store();
    p.select(null);
    p.duplicateEditing();
    p.reset();
    expect(p.viewPatternId).toBeNull();
  });
});

describe("ProjectStore – Standard-Pattern per Regler", () => {
  it("fasst eine Drehbewegung zu einem Verlaufsschritt zusammen (record=false nach der ersten Änderung)", () => {
    const p = new ProjectStore();
    const a = p.defaultPatternId;
    const b = p.duplicatePattern(a)!;
    const c = p.duplicatePattern(a)!;
    p.setDefaultPattern(b);
    p.setDefaultPattern(c, false);
    p.setDefaultPattern(b, false);
    p.setDefaultPattern(c, false);
    expect(p.defaultPatternId).toBe(c);
    p.undo();
    expect(p.defaultPatternId).toBe(a);
    p.redo();
    expect(p.defaultPatternId).toBe(c);
  });
  it("ein nicht aufgezeichneter Wechsel leert Wiederholen", () => {
    const p = new ProjectStore();
    const a = p.defaultPatternId;
    const b = p.duplicatePattern(a)!;
    const c = p.duplicatePattern(a)!;
    p.setDefaultPattern(b);
    p.undo();
    p.setDefaultPattern(c, false);
    p.redo(); // überholt: würde b wiederherstellen
    expect(p.defaultPatternId).toBe(c);
  });
});

describe("ProjectStore – Verlaufsstand", () => {
  it("ändert sich mit Verlaufsschritten, Rückgängig, Wiederholen und Laden, nicht mit Reglerschritten ohne Aufzeichnung", () => {
    const p = new ProjectStore();
    const a = p.defaultPatternId;
    const b = p.duplicatePattern(a)!;
    let r = p.historyRevision;
    const changed = () => {
      const now = p.historyRevision;
      const out = now !== r;
      r = now;
      return out;
    };
    p.setDefaultPattern(b);
    expect(changed()).toBe(true);
    p.setDefaultPattern(a, false);
    expect(changed()).toBe(false);
    p.redo(); // nichts zu wiederholen
    expect(changed()).toBe(false);
    p.undo();
    expect(changed()).toBe(true);
    p.redo();
    expect(changed()).toBe(true);
    p.load(p.toData());
    expect(changed()).toBe(true);
  });
});

describe("ProjectStore – Vorschläge und Vorlagen", () => {
  const D = makeChord("D", "m");

  it("fügt nach dem Bezugsakkord ein und wählt den neuen Akkord", () => {
    const p = store();
    p.select(p.items[0].id);
    p.insertAfterReference(D);
    expect(roots(p)).toEqual(["C", "D", "F", "G"]);
    expect(p.selected?.chord!.root).toBe("D");
    p.select(null);
    p.insertAfterReference(C);
    expect(roots(p)).toEqual(["C", "D", "F", "G", "C"]);
  });

  it("behält beim Vorschau-Klick den Bezug über den Anker", () => {
    const p = store();
    p.select(p.items[0].id);
    p.showSuggestion(D);
    expect(p.selectedId).toBeNull();
    expect(p.current.root).toBe("D");
    expect(p.reference.ref?.root).toBe("C");
    p.insertAfterReference(p.draft);
    expect(roots(p)).toEqual(["C", "D", "F", "G"]);
    expect(p.suggestAnchor).toBeNull();
    expect(p.reference.ref?.root).toBe("D");
  });

  it("löscht den Anker bei neuer Auswahl und beim Laden", () => {
    const p = store();
    p.select(p.items[0].id);
    p.showSuggestion(D);
    p.select(null);
    expect(p.reference.ref?.root).toBe("G");
    p.select(p.items[0].id);
    p.showSuggestion(D);
    p.reset();
    expect(p.suggestAnchor).toBeNull();
  });

  it("fügt Vorlagen in drei Modi als einen Verlaufsschritt ein", () => {
    const p = store();
    expect(p.insertMany([D, G], [2, 2], "append")).toBe(true);
    expect(roots(p)).toEqual(["C", "F", "G", "D", "G"]);
    expect(p.items.slice(3).map((i) => i.beats)).toEqual([2, 2]);
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "G"]);

    p.select(p.items[0].id);
    p.insertMany([D, G], [4, 4], "afterSelection");
    expect(roots(p)).toEqual(["C", "D", "G", "F", "G"]);
    expect(p.selected?.chord!.root).toBe("G");
    expect(p.selectedId).toBe(p.items[2].id);

    p.insertMany([F], [8], "replace");
    expect(roots(p)).toEqual(["F"]);
    expect(p.selectedId).toBeNull();
    p.undo();
    expect(roots(p)).toEqual(["C", "D", "G", "F", "G"]);
  });

  it("hängt ohne Auswahl bei afterSelection an", () => {
    const p = store();
    p.select(null);
    p.insertMany([D], [4], "afterSelection");
    expect(roots(p)).toEqual(["C", "F", "G", "D"]);
  });

  it("hält die Höchstzahl an Akkorden ein", () => {
    const p = store();
    const many = Array.from({ length: MAX_ITEMS - 2 }, () => C);
    expect(p.insertMany(many, many.map(() => 1), "append")).toBe(false);
    expect(p.items).toHaveLength(3);
    expect(p.insertMany(many, many.map(() => 1), "replace")).toBe(true);
    expect(p.items).toHaveLength(MAX_ITEMS - 2);
  });

  it("führt eingefügte Vorlagen mit Auto-Stimmführung (alte Darstellung)", () => {
    const p = legacyStore();
    p.insertMany([makeChord("C", "maj", { octave: 6 }), makeChord("F", "maj", { octave: 2 })], [4, 4], "append");
    const [a, b] = p.items.slice(3).map((i) => i.chord!.octave);
    expect(a).toBeLessThan(6);
    expect(b).toBeGreaterThan(2);
  });

  it("setzt die Tonart", () => {
    const p = store();
    p.setSectionKey({ tonic: "D#", scale: "minor" });
    expect(p.key).toEqual({ tonic: "D#", scale: "minor" });
  });

  it("lehnt ungleich viele Längen ab, ohne etwas zu ändern", () => {
    const p = store();
    expect(p.insertMany([D, G], [4], "append")).toBe(false);
    expect(roots(p)).toEqual(["C", "F", "G"]);
    p.undo();
    expect(roots(p)).toEqual(["C", "F"]);
  });

  it("legt bei Überschreitung der Höchstzahl keinen Verlaufsschritt an", () => {
    const p = store();
    const many = Array.from({ length: MAX_ITEMS - 2 }, () => C);
    expect(p.insertMany(many, many.map(() => 1), "append")).toBe(false);
    p.undo();
    expect(roots(p)).toEqual(["C", "F"]);
  });

  it("führt nach der Auswahl eingefügte Vorlagen ab dem gewählten Akkord (alte Darstellung)", () => {
    const p = legacyStore();
    p.select(p.items[0].id);
    const high = makeChord("D", "m", { octave: 6 });
    p.insertMany([high], [4], "afterSelection");
    expect(p.items[1].chord!).toEqual(voiceLead(voiceChord(p.items[0].chord!), high));
    expect(p.items[1].chord!.octave).toBeLessThan(6);
  });

  it("fügt an der Grenze von 512 Akkorden nichts nach dem Bezug ein", () => {
    const p = store();
    const many = Array.from({ length: MAX_ITEMS }, () => C);
    expect(p.insertMany(many, many.map(() => 1), "replace")).toBe(true);
    p.select(p.items[0].id);
    expect(p.insertAfterReference(D)).toBe(false);
    expect(p.items).toHaveLength(MAX_ITEMS);
    expect(p.items[1].chord!.root).toBe("C");
  });

  it("zeigt Vorschläge bei leerer Timeline ohne Anker", () => {
    const p = new ProjectStore();
    p.showSuggestion(D);
    expect(p.suggestAnchor).toBeNull();
    expect(p.current.root).toBe("D");
    expect(p.reference.ref).toBeNull();
  });

  it("räumt nach Rückgängig einen veralteten Anker auf", () => {
    const p = store();
    p.showSuggestion(D);
    expect(p.suggestAnchor).toBe(p.items[2].id);
    p.undo();
    expect(p.suggestAnchor).toBeNull();
  });

  it("fügt den gezeigten Vorschlag nach dem Bezug ein, sonst am Ende", () => {
    const p = store();
    p.select(p.items[0].id);
    p.showSuggestion(D);
    expect(p.addDraft()).toBe(true);
    expect(roots(p)).toEqual(["C", "D", "F", "G"]);
    expect(p.suggestAnchor).toBeNull();
    p.select(null);
    p.draft = makeChord("A", "m");
    p.addDraft();
    expect(roots(p)).toEqual(["C", "D", "F", "G", "A"]);
  });

  it("lädt Projekte mit der Tonart ohne Doppelvorzeichen", () => {
    const p = new ProjectStore();
    p.load({ ...p.toData(), key: { tonic: "D#", scale: "major" } });
    expect(p.key).toEqual({ tonic: "Eb", scale: "major" });
  });

  it("setzt die Tonart ohne Doppelvorzeichen", () => {
    const p = store();
    p.setSectionKey({ tonic: "D#", scale: "major" });
    expect(p.key).toEqual({ tonic: "Eb", scale: "major" });
    p.setSectionKey({ tonic: "G#", scale: "lydian" });
    expect(p.key).toEqual({ tonic: "Ab", scale: "lydian" });
  });
});

describe("ProjectStore – Bereich, Reharmonisierung, Modulation, Tonart im Verlauf", () => {
  const D = makeChord("D", "m");

  it("wählt Bereiche per Umschalt+Klick und Pfeil", () => {
    const p = store();
    p.select(p.items[0].id);
    p.extendSelection(p.items[2].id);
    expect(p.selectionRange).toEqual({ from: 0, to: 2 });
    expect(p.selectionCount).toBe(3);
    expect(p.reference.ref?.root).toBe("G");
    p.extendSelectionBy(-1);
    expect(p.selectionRange).toEqual({ from: 0, to: 1 });
    p.select(p.items[2].id);
    p.extendSelectionBy(-2);
    expect(p.selectionRange).toEqual({ from: 0, to: 2 });
    expect(p.reference.ref?.root).toBe("G");
    p.select(p.items[1].id);
    expect(p.selectionCount).toBe(1);
    p.select(null);
    expect(p.selectionRange).toBeNull();
  });

  it("löscht einen Bereich in einem Schritt", () => {
    const p = store();
    p.select(p.items[0].id);
    p.extendSelection(p.items[1].id);
    p.removeRange();
    expect(roots(p)).toEqual(["G"]);
    expect(p.selectionRange).toBeNull();
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "G"]);
  });

  it("ersetzt einen Bereich und wählt das Ergebnis", () => {
    const p = store();
    p.select(p.items[1].id);
    p.extendSelection(p.items[2].id);
    expect(p.replaceRange(1, 2, [D, G, C], [2, 2, 4])).toBe(true);
    expect(roots(p)).toEqual(["C", "D", "G", "C"]);
    expect(p.selectionRange).toEqual({ from: 1, to: 3 });
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "G"]);
    expect(p.replaceRange(2, 1, [D], [4])).toBe(false);
    expect(p.replaceRange(0, 0, [D], [])).toBe(false);
  });

  it("übernimmt beim Ersetzen eigene Patterns nach Startzeit; Undo stellt die alten wieder her", () => {
    const p = store();
    const pid = p.duplicatePattern(p.patterns[0].id)!;
    const pid2 = p.duplicatePattern(p.patterns[0].id)!;
    p.assignPattern(p.items[1].id, pid);
    p.assignPattern(p.items[2].id, pid2);
    const before = p.items.map((i) => i.patternId);
    expect(p.replaceRange(1, 2, [D, G, C], [2, 2, 4])).toBe(true);
    expect(p.items.map((i) => i.patternId)).toEqual([undefined, pid, undefined, pid2]);
    p.undo();
    expect(p.items.map((i) => i.patternId)).toEqual(before);
  });

  it("hält beim Ersetzen die Grenze ein", () => {
    const p = store();
    const many = Array.from({ length: MAX_ITEMS - 1 }, () => C);
    expect(p.replaceRange(0, 0, many, many.map(() => 1))).toBe(false);
    expect(p.items).toHaveLength(3);
    expect(p.replaceRange(0, 1, many, many.map(() => 1))).toBe(true);
  });

  it("fügt eine Modulation nach dem Bezug ein und setzt den Tonartwechsel in einem Schritt", () => {
    const p = store();
    p.select(p.items[0].id);
    expect(p.insertRoute([makeChord("D", "7"), makeChord("G", "maj")], [4, 4], { tonic: "G", scale: "major" })).toBe(true);
    expect(roots(p)).toEqual(["C", "D", "G", "F", "G"]);
    expect(p.items[1].key).toEqual({ tonic: "G", scale: "major" });
    expect(p.items[3].key).toEqual({ tonic: "C", scale: "major" });
    expect(p.key).toEqual({ tonic: "C", scale: "major" });
    expect(p.keyAtReference).toEqual({ tonic: "G", scale: "major" });
    expect(p.selectionRange).toEqual({ from: 2, to: 2 });
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "G"]);
    expect(p.items.some((i) => i.key)).toBe(false);
    p.redo();
    expect(p.items[1].key?.tonic).toBe("G");
    p.insertRoute([makeChord("A", "7")], [4], null);
    expect(p.items.filter((i) => i.key)).toHaveLength(2);
  });

  it("macht Tonartwechsel rückgängig, ohne leere Schritte", () => {
    const p = store();
    p.setSectionKey({ tonic: "D", scale: "minor" });
    p.setSectionKey({ tonic: "D", scale: "minor" });
    p.setSectionKey({ tonic: "D#", scale: "major" });
    expect(p.key).toEqual({ tonic: "Eb", scale: "major" });
    p.undo();
    expect(p.key).toEqual({ tonic: "D", scale: "minor" });
    p.undo();
    expect(p.key).toEqual({ tonic: "C", scale: "major" });
  });

  it("fügt nach einem Bereich ein", () => {
    const p = store();
    p.select(p.items[1].id);
    p.extendSelection(p.items[0].id);
    p.insertMany([D], [4], "afterSelection");
    expect(roots(p)).toEqual(["C", "F", "D", "G"]);
  });

  it("faltet beim Verschieben den Bereich auf den gezogenen Akkord zusammen", () => {
    const p = store();
    p.append(makeChord("A", "m"));
    p.select(p.items[0].id);
    p.extendSelection(p.items[1].id);
    const moved = p.items[3].id;
    p.move(moved, 1);
    expect(roots(p)).toEqual(["C", "A", "F", "G"]);
    expect(p.selectionCount).toBe(1);
    expect(p.selectedId).toBe(moved);
    p.removeRange();
    expect(roots(p)).toEqual(["C", "F", "G"]);
  });

  it("faltet den Bereich bei Undo/Redo auf den aktiven Akkord zusammen", () => {
    const p = store();
    p.append(makeChord("A", "m"));
    p.move(p.items[3].id, 0);
    expect(roots(p)).toEqual(["A", "C", "F", "G"]);
    p.select(p.items[0].id);
    p.extendSelection(p.items[2].id);
    const active = p.items[2].id;
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "G", "A"]);
    expect(p.selectionCount).toBe(1);
    expect(p.selectedId).toBe(active);
    p.select(p.items[0].id);
    p.extendSelection(p.items[1].id);
    p.redo();
    expect(p.selectionCount).toBe(1);
  });
});

describe("ProjectStore – Eingabe (Übernehmen, Aufnahme)", () => {
  const high = makeChord("D", "m", { octave: 6, inversion: 1 });

  it("übernimmt nach dem Bezug mit Taktlänge und Lage wie gespielt, auch mit Auto-Stimmführung", () => {
    const p = store();
    p.voiceLeading = "jazzPop";
    p.select(p.items[0].id);
    expect(p.insertAfterReference(high, 3, false)).toBe(true);
    expect(roots(p)).toEqual(["C", "D", "F", "G"]);
    expect(p.items[1].beats).toBe(3);
    expect(p.items[1].chord).toMatchObject({ octave: 6, inversion: 1 });
    expect(p.selected?.chord!.root).toBe("D");
    // fortlaufend: der neue Akkord ist der Bezug
    p.insertAfterReference(high, 3, false);
    expect(roots(p)).toEqual(["C", "D", "D", "F", "G"]);
    expect(p.selectedId).toBe(p.items[2].id);
  });

  it("hängt eine Aufnahme ohne Stimmführung als einen Verlaufsschritt an", () => {
    const p = store();
    p.voiceLeading = "jazzPop";
    const low = makeChord("F", "maj", { octave: 2 });
    expect(p.insertMany([high, low], [4, 2], "append", false)).toBe(true);
    expect(p.items.slice(3).map((i) => [i.chord!.root, i.chord!.octave, i.beats])).toEqual([["D", 6, 4], ["F", 2, 2]]);
    p.undo();
    expect(roots(p)).toEqual(["C", "F", "G"]);
  });

  it("ändert über 512 Akkorden nichts", () => {
    const p = store();
    const many = Array.from({ length: MAX_ITEMS - 3 }, () => C);
    expect(p.insertMany(many, many.map(() => 1), "append", false)).toBe(true);
    expect(p.insertAfterReference(high, 4, false)).toBe(false);
    expect(p.insertMany([high], [4], "append", false)).toBe(false);
    expect(p.items).toHaveLength(MAX_ITEMS);
  });

  it("sperrt Tonartwechsel während der Aufnahme", () => {
    const p = store();
    p.keyLocked = true;
    p.setSectionKey({ tonic: "D", scale: "major" });
    expect(p.key.tonic).toBe("C");
    expect(p.insertRoute([G], [4], { tonic: "G", scale: "major" })).toBe(false);
    expect(p.insertRoute([G], [4], null)).toBe(true);
    p.keyLocked = false;
    p.setSectionKey({ tonic: "D", scale: "major" });
    expect(p.key.tonic).toBe("D");
  });

  it("sperrt Rückgängig/Wiederholen während der Aufnahme (würde Tonart und Folge zurücksetzen)", () => {
    const p = store();
    p.setSectionKey({ tonic: "D", scale: "major" });
    p.keyLocked = true;
    expect(p.undo()).toBe(false);
    expect(p.key.tonic).toBe("D");
    p.keyLocked = false;
    expect(p.undo()).toBe(true);
    expect(p.key.tonic).toBe("C");
    p.keyLocked = true;
    expect(p.redo()).toBe(false);
    expect(p.key.tonic).toBe("C");
    p.keyLocked = false;
    expect(p.redo()).toBe(true);
    expect(p.key.tonic).toBe("D");
  });
});

describe("ProjectStore: Tonart im Verlauf", () => {
  it("Undo/Redo ohne Tonartänderung lässt das Tonart-Objekt unverändert (kein Zurücksetzen der Eingabe)", () => {
    const p = store();
    const key = p.key;
    p.undo();
    expect(p.key).toBe(key);
    p.redo();
    expect(p.key).toBe(key);
  });

  it("Undo einer Tonartänderung setzt die Tonart zurück", () => {
    const p = store();
    p.setSectionKey({ tonic: "D", scale: "major" });
    expect(p.key.tonic).toBe("D");
    p.undo();
    expect(p.key.tonic).toBe("C");
    p.redo();
    expect(p.key.tonic).toBe("D");
  });
});

describe("ProjectStore – Kopien von Vorlagen in der aktuellen Sprache", () => {
  afterEach(() => setLocale("de"));

  it("dupliziert ein deutsch angelegtes Vorlagen-Pattern auf Englisch als „Sustained Copy“", () => {
    const p = store();
    expect(p.defaultPattern.name).toBe("Liegend");
    setLocale("en");
    expect(p.pattern(p.duplicatePattern(p.defaultPatternId)!)!.name).toBe("Sustained Copy");
    expect(p.pattern(p.duplicateEditing()!)!.name).toBe("Sustained Copy");
  });

  it("gibt auf Englisch ein eigenes Pattern „Sustained (C)“", () => {
    const p = store();
    p.select(p.items[0].id);
    setLocale("en");
    expect(p.giveSelectedOwnPattern()).toBe(true);
    expect(p.editingPattern.name).toBe("Sustained (C)");
  });

  it("dupliziert ein englisch angelegtes Vorlagen-Pattern auf Deutsch als „Liegend Kopie“", () => {
    setLocale("en");
    const p = store();
    expect(p.defaultPattern.name).toBe("Sustained");
    setLocale("de");
    expect(p.pattern(p.duplicatePattern(p.defaultPatternId)!)!.name).toBe("Liegend Kopie");
  });

  it("lässt eigene Namen beim Duplizieren unverändert", () => {
    const p = store();
    p.updatePattern(p.defaultPatternId, (x) => ({ ...x, name: "Mein Groove" }));
    setLocale("en");
    expect(p.pattern(p.duplicatePattern(p.defaultPatternId)!)!.name).toBe("Mein Groove Copy");
  });
});

describe("ProjectStore – gemerkte Griffe", () => {
  const C13 = makeChord("C", "7", { extensions: ["9", "13"] });
  const C13no9 = makeChord("C", "7", { extensions: ["13"] });

  it("merkt den Griff je Akkordsymbol und Instrument; ohne Eintrag null", () => {
    const p = store();
    expect(p.gripFor(C, "guitar")).toBe(null);
    expect(p.setGrip(C, "guitar", "x35553")).toBe(true);
    expect(p.gripFor(C, "guitar")).toBe("x35553");
    expect(p.gripFor(C, "ukulele")).toBe(null);
    // Voicing/Lage zählen nicht
    expect(p.gripFor(makeChord("C", "maj", { voicing: "drop2", octave: 3 }), "guitar")).toBe("x35553");
    expect(p.grips).toEqual({ guitar: { "C|maj||": "x35553" } });
  });

  it("C13 mit und ohne 9 werden getrennt gemerkt", () => {
    const p = store();
    const second = gripId(findGrips(C13, GUITAR).grips[1]);
    expect(p.setGrip(C13, "guitar", second)).toBe(true);
    expect(p.gripFor(C13, "guitar")).toBe(second);
    expect(p.gripFor(C13no9, "guitar")).toBe(null);
  });

  it("eigene Töne: Schlüssel des erkannten Akkords", () => {
    const p = store();
    const custom = makeChord("C", "maj", { customNotes: [57, 60, 64] }); // A C E → Am
    p.setGrip(custom, "guitar", "577555");
    expect(p.gripFor(makeChord("A", "m"), "guitar")).toBe("577555");
  });

  it("null, Standardgriff (Griff 1) oder ungültiger Text entfernen den Eintrag; leeres Instrument entfällt", () => {
    const p = store();
    p.setGrip(C, "guitar", "x35553");
    p.setGrip(C, "guitar", null);
    expect(p.grips).toEqual({});
    p.setGrip(C, "guitar", "x35553");
    p.setGrip(C, "guitar", "x32010"); // Standardgriff
    expect(p.gripFor(C, "guitar")).toBe(null);
    p.setGrip(C, "guitar", "x35553");
    p.setGrip(C, "guitar", "kaputt");
    expect(p.gripFor(C, "guitar")).toBe(null);
  });

  it("Griffwahl ist ein Verlaufsschritt (Undo/Redo); unveränderte Wahl erzeugt keinen", () => {
    const p = store();
    p.setGrip(C, "guitar", "x35553");
    p.setGrip(C, "guitar", "8-10-10-9-8-8");
    p.setGrip(C, "guitar", "8-10-10-9-8-8");
    expect(p.undo()).toBe(true);
    expect(p.gripFor(C, "guitar")).toBe("x35553");
    expect(p.undo()).toBe(true);
    expect(p.gripFor(C, "guitar")).toBe(null);
    expect(p.redo()).toBe(true);
    expect(p.gripFor(C, "guitar")).toBe("x35553");
    // davor lagen die drei append-Schritte
    expect(p.items.length).toBe(3);
  });

  it("toData/load: Feld nur mit Einträgen; Laden ersetzt die Griffe und leert den Verlauf", () => {
    const p = store();
    expect("grips" in p.toData()).toBe(false);
    p.setGrip(C, "ukulele", "5433");
    const data = p.toData();
    expect(data.grips).toEqual({ ukulele: { "C|maj||": "5433" } });
    const q = new ProjectStore(data);
    expect(q.gripFor(C, "ukulele")).toBe("5433");
    expect(q.undo()).toBe(false);
    q.load({ ...data, grips: undefined });
    expect(q.grips).toEqual({});
  });

  it("höchstens 512 Einträge je Instrument; vorhandene lassen sich weiter ändern", () => {
    const p = store();
    const many = Object.fromEntries(Array.from({ length: MAX_GRIPS_PER_INSTRUMENT }, (_, i) => [`k${i}`, "x32010"]));
    p.load({ ...p.toData(), grips: { guitar: { ...many } } });
    expect(p.setGrip(C, "guitar", "x35553")).toBe(false);
    expect(p.gripFor(C, "guitar")).toBe(null);
    const full = { ...many };
    delete full.k0;
    p.load({ ...p.toData(), grips: { guitar: { ...full, "C|maj||": "x35553" } } });
    expect(p.setGrip(C, "guitar", "8-10-10-9-8-8")).toBe(true);
    expect(p.gripFor(C, "guitar")).toBe("8-10-10-9-8-8");
  });
});
