import { describe, expect, it } from "vitest";
import { chordSymbol } from "../theory";
import { matchesQuery, resolveTemplate, templateKey } from "./library";
import { CATEGORY_ORDER, TEMPLATES } from "./templates";

const TONICS = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"];
const byId = (id: string) => TEMPLATES.find((t) => t.id === id)!;
const syms = (id: string, key = { tonic: "C", scale: "major" }) => resolveTemplate(byId(id), key)!.chords.map(chordSymbol);

describe("Vorlagen", () => {
  it("enthält 40 Vorlagen mit eindeutigen IDs in bekannten Kategorien", () => {
    expect(TEMPLATES).toHaveLength(40);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(40);
    for (const t of TEMPLATES) {
      expect(CATEGORY_ORDER).toContain(t.category);
      expect(t.steps.length).toBeGreaterThan(0);
      expect(t.steps.every((s) => s.beats >= 1 && Number.isInteger(s.beats))).toBe(true);
    }
  });
  it("löst jede Vorlage in allen Dur- und Molltonarten auf", () => {
    for (const t of TEMPLATES) {
      for (const tonic of TONICS) {
        for (const scale of ["major", "minor"]) {
          expect(resolveTemplate(t, { tonic, scale }), `${t.id} in ${tonic} ${scale}`).not.toBeNull();
        }
      }
    }
  });
  it("liefert die richtigen Akkorde", () => {
    expect(syms("coltrane")).toEqual(["Cmaj7", "E♭7", "A♭maj7", "B7", "Emaj7", "G7", "Cmaj7"]);
    expect(syms("ii-v-i", { tonic: "F", scale: "major" })).toEqual(["Gm7", "C7", "Fmaj7", "Fmaj7"]);
    expect(syms("andalusian", { tonic: "A", scale: "minor" })).toEqual(["Am", "G", "F", "E"]);
    expect(syms("blues-jazz").slice(3, 7)).toEqual(["Gm7", "C7", "F7", "F♯°7"]);
    expect(syms("neosoul-2")).toEqual(["Dm9", "G13", "Cmaj9", "Cmaj9"]);
  });
  it("löst Moll-Vorlagen in Dur im gleichnamigen Moll auf", () => {
    const r = resolveTemplate(byId("andalusian"), { tonic: "C", scale: "major" })!;
    expect(r.key).toEqual({ tonic: "C", scale: "minor" });
    expect(r.chords.map(chordSymbol)).toEqual(["Cm", "B♭", "A♭", "G"]);
    expect(templateKey(byId("axis"), { tonic: "A", scale: "minor" })).toEqual({ tonic: "A", scale: "major" });
    expect(templateKey(byId("axis"), { tonic: "D", scale: "mixolydian" })).toEqual({ tonic: "D", scale: "major" });
  });
  it("wechselt aus modalen Tonarten zum gleichnamigen Dur bzw. Moll", () => {
    expect(templateKey(byId("andalusian"), { tonic: "D", scale: "dorian" })).toEqual({ tonic: "D", scale: "minor" });
    expect(resolveTemplate(byId("andalusian"), { tonic: "D", scale: "dorian" })!.chords.map(chordSymbol)).toEqual(["Dm", "C", "B♭", "A"]);
    expect(templateKey(byId("andalusian"), { tonic: "E", scale: "harmonicMinor" })).toEqual({ tonic: "E", scale: "minor" });
    expect(templateKey(byId("axis"), { tonic: "F", scale: "lydian" })).toEqual({ tonic: "F", scale: "major" });
    expect(templateKey(byId("axis"), { tonic: "G", scale: "major" })).toEqual({ tonic: "G", scale: "major" });
    expect(templateKey(byId("andalusian"), { tonic: "G", scale: "minor" })).toEqual({ tonic: "G", scale: "minor" });
  });
  it("behält die gewählte Schreibweise und schreibt nur leiterfremde F♭/C♭/E♯/B♯ einfach", () => {
    const db = { tonic: "Db", scale: "major" };
    expect(syms("coltrane", db)).toEqual(["D♭maj7", "E7", "Amaj7", "C7", "Fmaj7", "A♭7", "D♭maj7"]);
    expect(resolveTemplate(byId("epic"), db)!.key).toEqual(db);
    expect(syms("epic", db)).toEqual(["D♭", "A", "E", "B"]);
    const gb = { tonic: "Gb", scale: "major" };
    expect(resolveTemplate(byId("authentic"), gb)!.key).toEqual(gb);
    expect(syms("authentic", gb)).toEqual(["G♭", "C♭", "D♭", "G♭"]);
    expect(syms("authentic", { tonic: "F#", scale: "major" })).toEqual(["F♯", "B", "C♯", "F♯"]);
    expect(syms("authentic", { tonic: "C#", scale: "major" })).toEqual(["C♯", "F♯", "G♯", "C♯"]);
    expect(syms("axis", { tonic: "C", scale: "major" })).toEqual(["C", "G", "Am", "F"]);
  });
  it("wechselt nur bei Doppelvorzeichen in der Tonleiter zur enharmonischen Tonika", () => {
    const ds = { tonic: "D#", scale: "minor" };
    // Dur-Vorlage in D♯-Moll → D♯-Dur hätte F𝄪 und C𝄪 → E♭-Dur
    expect(resolveTemplate(byId("pachelbel"), ds)!.key).toEqual({ tonic: "Eb", scale: "major" });
    expect(syms("pachelbel", ds)).toEqual(["E♭", "B♭", "Cm", "Gm", "A♭", "E♭", "A♭", "B♭"]);
    expect(resolveTemplate(byId("andalusian"), ds)!.key).toEqual(ds);
    expect(syms("andalusian", ds)).toEqual(["D♯m", "C♯", "B", "A♯"]);
    // Moll-Vorlage in D♭-Dur → D♭-Moll hätte B𝄫 → C♯-Moll
    expect(resolveTemplate(byId("andalusian"), { tonic: "Db", scale: "major" })!.key).toEqual({ tonic: "C#", scale: "minor" });
  });
  it("erzeugt in allen Grundtönen der Kopfleiste keine Doppelvorzeichen", () => {
    const HEADER = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "Bb", "B"];
    for (const t of TEMPLATES) {
      for (const tonic of HEADER) {
        for (const scale of ["major", "minor"]) {
          const r = resolveTemplate(t, { tonic, scale })!;
          const roots = [r.key.tonic, ...r.chords.map((c) => c.root)];
          expect(roots.filter((n) => /##|bb|x/.test(n)), `${t.id} in ${tonic} ${scale}`).toEqual([]);
        }
      }
    }
  });
  it("übernimmt die Längen", () => {
    expect(resolveTemplate(byId("blues-jazz"), { tonic: "C", scale: "major" })!.beats.reduce((a, b) => a + b, 0)).toBe(48);
    expect(resolveTemplate(byId("rhythm-changes"), { tonic: "C", scale: "major" })!.beats.reduce((a, b) => a + b, 0)).toBe(32);
  });
});

describe("matchesQuery", () => {
  it("sucht in Name und Stufen", () => {
    expect(matchesQuery(byId("coltrane"), "COLTRANE", "Coltrane Changes")).toBe(true);
    expect(matchesQuery(byId("backdoor"), "bVII7", "Backdoor ii–V")).toBe(true);
    expect(matchesQuery(byId("backdoor"), "♭vii7", "Backdoor ii–V")).toBe(true);
    expect(matchesQuery(byId("axis"), "coltrane", "Axis (I–V–vi–IV)")).toBe(false);
    expect(matchesQuery(byId("axis"), "  ", "Axis (I–V–vi–IV)")).toBe(true);
  });
  it("sucht im übergebenen Namen (Sprache des Aufrufers)", () => {
    expect(matchesQuery(byId("deceptive"), "deceptive", "Deceptive cadence")).toBe(true);
    expect(matchesQuery(byId("deceptive"), "deceptive", "Trugschluss")).toBe(false);
  });
  it("behandelt Gedankenstriche wie Bindestriche", () => {
    expect(matchesQuery(byId("ii-v-i"), "ii-V-I", "ii–V–I Dur")).toBe(true);
    expect(matchesQuery(byId("ii-v-i"), "ii—V—I", "ii–V–I Dur")).toBe(true);
    expect(matchesQuery(byId("axis"), "I‐V‐vi", "Axis (I–V–vi–IV)")).toBe(true);
  });
});
