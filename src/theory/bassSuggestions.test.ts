import { describe, expect, it } from "vitest";
import { makeChord, type Chord, type Quality } from "./chords";
import { bassContextKey, suggestBass } from "./bassSuggestions";

const seq = (s: string): Chord[] =>
  s.split(" ").map((t) => {
    const [r, q] = t.split(":");
    return makeChord(r, (q ?? "maj") as Quality);
  });

describe("Bass-Vorschläge", () => {
  it("C – G – a: G als Sextakkord (G/H), Bass stufenweise C – H – A (beide Stile)", () => {
    for (const style of ["classical", "jazzPop"] as const) {
      const [s] = suggestBass(seq("C G A:m F"), style);
      expect(s).toMatchObject({ index: 1, inversion: 1, before: ["C", "G", "A"], after: ["C", "B", "A"], reason: "passing" });
    }
  });
  it("Kadenz-Quartsextakkord: F – C – G → C/G vor G", () => {
    const s = suggestBass(seq("F C G C"), "classical").find((x) => x.index === 1);
    expect(s).toMatchObject({ inversion: 2, reason: "cadential", after: ["F", "G", "G"] });
  });
  it("Orgelpunkt-Quartsextakkord: C – F – C → F/C (Bass liegt)", () => {
    expect(suggestBass(seq("C F C"), "classical")[0]).toMatchObject({ inversion: 2, reason: "pedal" });
  });
  it("Quartsextakkord als Nachbarton nur in Jazz/Pop", () => {
    // D – G – D: G/D wäre Orgelpunkt (erlaubt); E – A – E: A/E ebenso; Nachbarton: C – F/C? → hier D – G/D – C
    const chords = seq("D G C");
    const cls = suggestBass(chords, "classical");
    const jazz = suggestBass(chords, "jazzPop");
    expect(cls.every((s) => s.inversion !== 2 || s.reason !== "neighbor")).toBe(true);
    expect(jazz.length).toBeGreaterThanOrEqual(cls.length);
  });
  it("Sekundakkord nur mit stufenweise fallendem Bass", () => {
    // C – C7 – F/A: C7/B♭ führt B♭ → A
    const chords = [makeChord("C", "maj"), makeChord("C", "7"), makeChord("F", "maj", { inversion: 1 })];
    const [s] = suggestBass(chords, "jazzPop");
    expect(s).toMatchObject({ inversion: 3, reason: "seventhDown", after: ["C", "Bb", "A"] });
    // F/A danach durch F ersetzt: B♭ → F springt, kein Sekundakkord
    expect(suggestBass([chords[0], chords[1], makeChord("F", "maj")], "jazzPop").some((x) => x.inversion === 3)).toBe(false);
  });
  it("klassisch kein Leitton im Bass, der nicht aufwärts geht (außer im Durchgang)", () => {
    // A – E – F: E/G♯ → F wäre Leitton abwärts? G♯ → F ist kein Schritt; D – G – E: G/H → E? Sprung.
    // F – G – C: G/H, H → C aufwärts erlaubt
    expect(suggestBass(seq("F G C"), "classical")).toEqual([]);
    const fgc = suggestBass([makeChord("D", "m"), makeChord("G", "maj"), makeChord("C", "maj")], "classical");
    expect(fgc.every((s) => s.inversion !== 1 || s.after[2] === "C")).toBe(true);
  });
  it("keine Vorschläge für Festgenageltes, Umkehrungen, Slash-Bass, eigene Töne, Ränder", () => {
    const base = seq("C G A:m");
    expect(suggestBass([base[0], { ...base[1], pinned: true }, base[2]], "jazzPop")).toEqual([]);
    expect(suggestBass([base[0], { ...base[1], bass: "D" }, base[2]], "jazzPop")).toEqual([]);
    expect(suggestBass([base[0], { ...base[1], customNotes: [43, 59, 62] }, base[2]], "jazzPop")).toEqual([]);
    expect(suggestBass(seq("G A:m"), "jazzPop")).toEqual([]);
  });
  it("Ablehnung gilt, bis sich Vorgänger, Akkord oder Nachfolger ändern", () => {
    const chords = seq("C G A:m F");
    const [s] = suggestBass(chords, "jazzPop");
    expect(s.key).toBe(bassContextKey(chords[0], chords[1], chords[2]));
    expect(suggestBass(chords, "jazzPop", new Set([s.key]))).toEqual([]);
    const changed = [...chords];
    changed[2] = makeChord("A", "m7");
    expect(suggestBass(changed, "jazzPop", new Set([s.key])).some((x) => x.index === 1)).toBe(true);
    // Bass des Nachbarn zählt mit
    expect(bassContextKey(chords[0], chords[1], { ...chords[2], inversion: 1 })).not.toBe(s.key);
  });
  it("kein Vorschlag, wenn der Bass schon stufenweise läuft", () => {
    expect(suggestBass(seq("C D:m E:m F"), "jazzPop")).toEqual([]);
  });
});

describe("Sonderfälle", () => {
  it("klassisch: verminderter Dreiklang nur als Sextakkord, nie mit der Quinte im Bass", () => {
    const s = suggestBass([makeChord("E", "m"), makeChord("B", "dim"), makeChord("G", "maj")], "classical");
    expect(s.some((x) => x.inversion === 2)).toBe(false);
  });
  it("6/m6: die Sexte im Bass ist kein Sekundakkord (keine „Septime abwärts“)", () => {
    const s = suggestBass([makeChord("Bb", "maj"), makeChord("C", "6"), makeChord("G", "maj")], "classical");
    expect(s.some((x) => x.inversion === 3 || x.reason === "seventhDown")).toBe(false);
  });
});
