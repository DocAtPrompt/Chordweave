import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import { keyHintItems, keyHintRange } from "./harmonize";
import { itemKeys, type TimelineItem } from "./progression";

// „gilt für: ganzen Abschnitt · nur Takt x–y“ am Tonart-Hinweis
const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const G: Key = { tonic: "G", scale: "major" };
const items = (n: number, keys: Record<number, Key> = {}): TimelineItem[] =>
  Array.from({ length: n }, (_, i) => ({ id: `i${i}`, chord: makeChord("C", "maj", { split: true }), beats: 4, ...(keys[i] ? { key: keys[i] } : {}) }));
const names = (list: TimelineItem[], start: Key) => itemKeys(list, start).map((k) => `${k.tonic}${k.scale === "minor" ? "m" : ""}`);

describe("Tonart-Hinweis: Geltungsbereich", () => {
  it("ohne Wahl: Teilbereich → Wechsel mit Rückkehr, ganzer Abschnitt → neu deuten", () => {
    const list = items(6);
    expect(keyHintRange(list, C, 2, 3).partial).toBe(true);
    const part = keyHintItems(list, C, 2, 3, Am);
    expect(names(part.items, part.startKey)).toEqual(["C", "C", "Am", "Am", "C", "C"]);
    const whole = keyHintItems(list, C, 0, 5, Am);
    expect(whole.startKey).toEqual(Am);
    expect(names(whole.items, whole.startKey)).toEqual(["Am", "Am", "Am", "Am", "Am", "Am"]);
  });

  it("„ganzer Abschnitt“ bei kleinerem Bereich deutet den ganzen Tonart-Abschnitt neu", () => {
    const list = items(8, { 4: G });
    const r = keyHintItems(list, C, 1, 2, Am, "section");
    expect(r.startKey).toEqual(Am);
    expect(names(r.items, r.startKey)).toEqual(["Am", "Am", "Am", "Am", "G", "G", "G", "G"]);
    // im zweiten Abschnitt: der Wechsel am Abschnittsanfang wird neu gedeutet
    const s = keyHintItems(list, C, 5, 6, Am, "section");
    expect(s.startKey).toEqual(C);
    expect(names(s.items, s.startKey)).toEqual(["C", "C", "C", "C", "Am", "Am", "Am", "Am"]);
  });

  it("„nur Takt x–y“ setzt Wechsel und Rückkehr, auch ausdrücklich gewählt", () => {
    const list = items(8, { 4: G });
    const r = keyHintItems(list, C, 5, 6, Am, "range");
    expect(names(r.items, r.startKey)).toEqual(["C", "C", "C", "C", "G", "Am", "Am", "G"]);
    // deckt der Bereich den Abschnitt, ist „nur Takt x–y“ dasselbe wie der Abschnitt
    const w = keyHintItems(list, C, 4, 7, Am, "range");
    expect(names(w.items, w.startKey)).toEqual(["C", "C", "C", "C", "Am", "Am", "Am", "Am"]);
  });
});
