import { describe, expect, it } from "vitest";
import { detectChordInKey, makeChord, type Detection } from "../theory";
import { ChordTracker, DEBOUNCE_MS } from "./tracker";

const C = { tonic: "C", scale: "major" };
const make = () => new ChordTracker((m) => detectChordInKey(m, C));
/** Akkordsymbol der Anzeige (null ohne Akkord-Label). */
const sym = (d: Detection | null | undefined) => (d?.label?.kind === "chord" ? d.label.symbol : null);

describe("ChordTracker", () => {
  it("meldet einen Akkord erst nach 60 ms ohne Änderung", () => {
    const t = make();
    expect(DEBOUNCE_MS).toBe(60);
    expect(t.update([60], 1000)).toBeNull();
    expect(t.update([60, 64], 1010)).toBeNull();
    expect(t.update([60, 64, 67], 1020)).toBeNull();
    expect(t.dueAt).toBe(1080);
    expect(t.tick(1079)).toBeNull();
    expect(t.current).toBeNull();
    const change = t.tick(1080)!;
    expect(sym(change.detection)).toBe("C");
    expect(change).toMatchObject({ at: 1020, onset: true });
    expect(sym(t.current)).toBe("C");
    expect(t.last).toMatchObject({ root: "C", quality: "maj" });
    expect(t.dueAt).toBeNull();
    expect(t.tick(2000)).toBeNull();
  });
  it("ignoriert gleiche Töne (kein neuer Zeitpunkt)", () => {
    const t = make();
    t.update([60, 64, 67], 0);
    expect(t.update([67, 64, 60], 50)).toBeNull();
    expect(t.tick(60)?.at).toBe(0);
  });
  it("behält beim Loslassen aller Tasten den zuletzt erkannten Akkord", () => {
    const t = make();
    t.update([60, 64, 67], 0);
    t.tick(60);
    const off = t.update([], 500)!;
    expect(off.detection).toEqual({ chord: null, alternatives: [], label: null });
    expect(off.onset).toBe(false);
    expect(t.current).toBeNull();
    expect(t.last?.root).toBe("C");
  });
  it("überspringt kurze Zwischenzustände beim Umgreifen und Loslassen", () => {
    const t = make();
    t.update([60, 64, 67], 0);
    t.tick(60);
    t.update([64, 67], 100);
    t.update([62, 65, 69], 130);
    const change = t.tick(190)!;
    expect(sym(change.detection)).toBe("Dm");
    expect(change.onset).toBe(true);
    t.update([65, 69], 300);
    t.update([], 320);
    expect(t.tick(400)).toBeNull();
    expect(t.last?.root).toBe("D");
  });
  it("meldet Anschläge: neuer Akkord oder derselbe nach Loslassen, nicht beim Hinzufügen einer Verdopplung", () => {
    const t = make();
    t.update([60, 64, 67], 0);
    expect(t.tick(60)?.onset).toBe(true);
    t.update([60, 64, 67, 72], 100);
    expect(t.tick(160)?.onset).toBe(false);
    t.update([], 200);
    t.update([60, 64, 67], 300);
    expect(t.tick(360)?.onset).toBe(true);
    t.update([52, 55, 60], 400);
    expect(t.tick(460)?.onset).toBe(true); // Umkehrung zählt als neuer Akkord
  });
  it("Intervalle sind stabil, aber kein Anschlag und ändern „zuletzt erkannt“ nicht", () => {
    const t = make();
    t.update([60, 64, 67], 0);
    t.tick(60);
    t.update([60, 64], 100);
    const change = t.tick(160)!;
    expect(change.detection.label).toEqual({ kind: "interval", note: "C", interval: 4 });
    expect(change.onset).toBe(false);
    expect(t.last?.quality).toBe("maj");
    t.update([60, 64, 67], 200);
    expect(t.tick(260)?.onset).toBe(true);
  });
  it("Loslassen einzelner Töne ändert nur die Anzeige: kein Anschlag, „zuletzt erkannt“ bleibt", () => {
    const t = make();
    t.update([60, 64, 67, 71], 0);
    expect(t.tick(60)).toMatchObject({ onset: true });
    expect(t.last?.quality).toBe("maj7");
    t.update([64, 67, 71], 500); // C 70 ms vor den anderen gelöst
    const partial = t.tick(560)!;
    expect(sym(partial.detection)).toBe("Em");
    expect(partial.onset).toBe(false);
    expect(sym(t.current)).toBe("Em");
    expect(t.last).toMatchObject({ root: "C", quality: "maj7" });
    t.update([67, 71], 570);
    expect(t.tick(630)?.onset).toBe(false);
    t.update([], 640);
    expect(t.last).toMatchObject({ root: "C", quality: "maj7" });
  });
  it("kommt nach teilweisem Loslassen ein Ton hinzu, ist das wieder ein Anschlag", () => {
    const t = make();
    t.update([60, 64, 67, 71], 0);
    t.tick(60);
    t.update([64, 67, 71], 100);
    t.tick(160);
    t.update([60, 64, 67, 71], 300);
    expect(t.tick(360)).toMatchObject({ onset: true, at: 300 });
    t.update([64, 67, 71], 400);
    t.tick(460);
    t.update([62, 64, 67, 71], 500); // anderer Ton dazu: neuer Akkord
    const next = t.tick(560)!;
    expect(next.onset).toBe(true);
    expect(t.last?.root).not.toBe("C");
  });
  it("kurzer Anschlag (< 60 ms): beim Loslassen aller Töne gilt der wartende Griff mit seinem Zeitpunkt", () => {
    const t = make();
    t.update([60, 64], 0);
    t.update([60, 64, 67], 5);
    const stab = t.update([], 40)!;
    expect(stab).toMatchObject({ at: 5, onset: true });
    expect(sym(stab.detection)).toBe("C");
    expect(t.current).toBeNull();
    expect(t.last?.root).toBe("C");
    expect(t.dueAt).toBeNull();
    expect(t.tick(1000)).toBeNull();
    // ohne wartenden Griff: leere Erkennung
    t.update([62, 65, 69], 100);
    t.tick(160);
    expect(t.update([], 300)).toMatchObject({ onset: false, detection: { chord: null } });
  });
  it("kurzer Anschlag mit einzelnen Note-Offs (0–5 ms Abstand) gilt mit dem vollen Griff", () => {
    const t = make();
    t.update([60, 64, 67, 71], 0);
    t.tick(60);
    t.update([], 200);
    t.update([62, 65, 69], 1000);
    t.update([65, 69], 1030);
    t.update([69], 1033);
    const stab = t.update([], 1033)!;
    expect(stab).toMatchObject({ at: 1000, onset: true });
    expect(sym(stab.detection)).toBe("Dm");
    expect(t.last?.root).toBe("D");
    expect(t.current).toBeNull();
  });
  it("Note-Ons einzeln, dann einzelne Note-Offs: der größte Griff gilt, mit dem Zeitpunkt seines letzten Tons", () => {
    const t = make();
    t.update([62], 0);
    t.update([62, 65], 2);
    t.update([62, 65, 69], 4);
    t.update([62, 69], 35);
    t.update([69], 38);
    expect(t.update([], 40)).toMatchObject({ at: 4, onset: true, detection: { label: { kind: "chord", symbol: "Dm" } } });
  });
  it("Umgreifen während des Wartens: der neue Griff ersetzt den alten", () => {
    const t = make();
    t.update([60, 64, 67], 0);
    t.update([64, 67], 20);
    t.update([62, 65, 69], 30);
    t.update([65, 69], 50);
    expect(t.update([], 52)).toMatchObject({ at: 30, detection: { label: { kind: "chord", symbol: "Dm" } } });
  });
  it("ein wartendes Teil-Loslassen wird beim Loslassen aller Töne nicht übernommen", () => {
    const t = make();
    t.update([60, 64, 67, 71], 0);
    t.tick(60);
    t.update([64, 67, 71], 100);
    expect(t.update([], 120)).toMatchObject({ onset: false, detection: { chord: null } });
    expect(t.last?.quality).toBe("maj7");
  });
  it("reset vergisst alles", () => {
    const t = make();
    t.update([60, 64, 67], 0);
    t.tick(60);
    t.reset();
    expect(t.current).toBeNull();
    expect(t.last).toBeNull();
    expect(t.dueAt).toBeNull();
  });
  it("erlaubt eine eigene Entprellzeit", () => {
    const t = new ChordTracker((m) => detectChordInKey(m, C), 0);
    t.update([60, 64, 67], 5);
    expect(t.tick(5)?.onset).toBe(true);
  });
});

describe("ChordTracker.force (Tastatur-Akkorde)", () => {
  const dm7: Detection = { chord: { ...makeChord("D", "m7"), inversion: 1 }, alternatives: [], label: { kind: "chord", symbol: "Dm7/F" } };

  it("übernimmt einen fertigen Akkord sofort, ohne Entprellung und ohne Neuerkennung", () => {
    const t = make();
    const change = t.force([65, 69, 72, 74], dm7, 500);
    expect(change).toMatchObject({ at: 500, onset: true });
    expect(sym(change.detection)).toBe("Dm7/F");
    expect(t.current?.chord?.root).toBe("D");
    expect(t.last).toMatchObject({ root: "D", quality: "m7" });
    expect(t.dueAt).toBeNull();
    // gleicher Akkord erneut ohne Loslassen: kein neuer Anschlag; nach Loslassen wieder einer
    expect(t.force([65, 69, 72, 74], dm7, 600).onset).toBe(false);
    expect(t.update([], 650)).toMatchObject({ onset: false });
    expect(t.last?.root).toBe("D");
    expect(t.force([65, 69, 72, 74], dm7, 700).onset).toBe(true);
  });

  it("verwirft einen wartenden Griff und meldet gleiche Töne danach nicht erneut", () => {
    const t = make();
    t.update([60, 64, 67], 0);
    t.force([62, 65, 69, 72], dm7, 10);
    expect(t.tick(1000)).toBeNull();
    expect(t.update([62, 65, 69, 72], 20)).toBeNull();
  });
});

describe("gespielte Töne des zuletzt erkannten Akkords (Stimmführung)", () => {
  it("bleiben nach dem Loslassen für „Übernehmen“; reset vergisst sie", () => {
    const t = new ChordTracker((m) => detectChordInKey(m, C), 0);
    t.update([36, 64, 67, 72], 0);
    t.tick(1);
    t.update([], 2);
    expect(t.last?.root).toBe("C");
    expect(t.lastNotes).toEqual([36, 64, 67, 72]);
    t.reset();
    expect(t.lastNotes).toEqual([]);
  });
});
