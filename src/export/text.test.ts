import { describe, expect, it } from "vitest";
import { makeChord, type Chord, type Extension, type Key, type Quality } from "../theory";
import type { Meter } from "../meter";
import type { TimelineItem } from "../store/progression";
import { progressionText, toAscii } from "./text";

const C: Key = { tonic: "C", scale: "major" };
const M44 = { num: 4, den: 4 } as const;
const ch = (root: string, quality: Quality, ...extensions: Extension[]): Chord => makeChord(root, quality, { extensions });
const seq = (...pairs: [Chord, number][]): TimelineItem[] => pairs.map(([chord, beats], i) => ({ id: `i${i}`, chord, beats }));

const Dm9 = ch("D", "m7", "9");
const G13 = ch("G", "7", "13");
const Cmaj9 = ch("C", "maj7", "9");
const A7b9 = ch("A", "7", "b9");
const plain = { ascii: false };

describe("progressionText – Takte", () => {
  it("ein taktfüllender Akkord auf Schlag 1 steht allein; gleichmäßig geteilter Takt nur mit Symbolen", () => {
    const items = seq([Dm9, 4], [G13, 4], [Cmaj9, 2], [A7b9, 2]);
    expect(progressionText(items, C, M44, "bars", plain)).toBe("| Dm9 | G13 | Cmaj9 A7♭9 |");
  });

  it("gleichmäßig geteilt: 4×1 nur Symbole; 2+1+1 und Fortsetzung + Start je Schlag", () => {
    const [c, d, e, f] = ["C", "D", "E", "F"].map((r) => ch(r, "maj"));
    expect(progressionText(seq([c, 1], [d, 1], [e, 1], [f, 1]), C, M44, "bars", plain)).toBe("| C D E F |");
    expect(progressionText(seq([c, 2], [d, 1], [e, 1]), C, M44, "bars", plain)).toBe("| C / D E |");
    // Takt 2: Fortsetzung von C (2 Schläge) + D (2 Schläge) → nicht gleichmäßig geteilt (C beginnt nicht hier).
    expect(progressionText(seq([c, 6], [d, 2]), C, M44, "bars", plain)).toBe("| C | / / D / |");
    // unvollständiger letzter Takt 1+1 von 4: nicht „gleichmäßig geteilt“, nur die vorhandenen Schläge.
    expect(progressionText(seq([c, 4], [d, 1], [e, 1]), C, M44, "bars", plain)).toBe("| C | D E |");
  });

  it("unregelmäßige Längen im Takt", () => {
    expect(progressionText(seq([ch("C", "maj"), 1], [ch("G", "maj"), 3]), C, M44, "bars", plain)).toBe("| C G / / |");
    expect(progressionText(seq([ch("C", "maj"), 3], [ch("G", "maj"), 1]), C, M44, "bars", plain)).toBe("| C / / G |");
  });

  it("„%“ für einen Takt ohne Akkordstart nach einem taktfüllenden Akkord – auch mehrfach", () => {
    expect(progressionText(seq([ch("C", "maj"), 8]), C, M44, "bars", plain)).toBe("| C | % |");
    expect(progressionText(seq([ch("C", "maj"), 12], [ch("F", "maj"), 4]), C, M44, "bars", plain)).toBe("| C | % | % | F |");
  });

  it("„/ / / /“ für einen Takt ohne Akkordstart nach einem geteilten Takt", () => {
    expect(progressionText(seq([ch("D", "m"), 2], [ch("C", "maj"), 6]), C, M44, "bars", plain)).toBe("| Dm C | / / / / |");
  });

  it("unvollständiger letzter Takt zeigt nur die vorhandenen Schläge (kein „%“)", () => {
    expect(progressionText(seq([ch("C", "maj"), 4], [ch("G", "maj"), 2]), C, M44, "bars", plain)).toBe("| C | G / |");
    expect(progressionText(seq([ch("C", "maj"), 6]), C, M44, "bars", plain)).toBe("| C | / / |");
  });

  it("vier Takte pro Zeile", () => {
    const items = seq(...["C", "D", "E", "F", "G"].map((r): [Chord, number] => [ch(r, "maj"), 4]));
    expect(progressionText(items, C, M44, "bars", plain)).toBe("| C | D | E | F |\n| G |");
  });

  it("zeigt den angezeigten (erkannten) Akkord bei eigenen Tönen", () => {
    const custom = makeChord("C", "maj", { customNotes: [60, 64, 67, 70] });
    expect(progressionText(seq([custom, 4]), C, M44, "bars", plain)).toBe("| C7 |");
  });

  it("leere Folge ergibt leeren Text", () => {
    expect(progressionText([], C, M44, "bars", plain)).toBe("");
    expect(progressionText([], C, M44, "barsRoman", plain)).toBe("");
    expect(progressionText([], C, M44, "list", plain)).toBe("");
    expect(progressionText([], C, M44, "chordpro", plain)).toBe("{time: 4/4}");
  });
});

describe("progressionText – Takte mit Stufen", () => {
  it("Stufen-Zeile per Leerzeichen unter die Symbole ausgerichtet", () => {
    const items = seq([ch("D", "m7"), 4], [ch("G", "7"), 4], [ch("C", "maj7"), 2], [ch("A", "7"), 2]);
    const text = progressionText(items, C, M44, "barsRoman", plain);
    expect(text).toBe("| Dm7 | G7 | Cmaj7 A7    |\n  ii7   V7   Imaj7 V7/ii");
    const [top, bottom] = text.split("\n");
    for (const [sym, roman] of [["Dm7", "ii7"], ["G7", "V7"], ["Cmaj7", "Imaj7"], ["A7", "V7/ii"]]) {
      expect(bottom.indexOf(roman)).toBe(top.indexOf(sym));
    }
  });

  it("Ausrichtung zählt Zeichen, nicht UTF-16-Einheiten (𝄪)", () => {
    const text = progressionText(seq([makeChord("C##", "maj"), 4], [ch("G", "maj"), 4]), C, M44, "barsRoman", plain);
    const [top, bottom] = text.split("\n");
    expect(top).toBe("| C𝄪  | G |");
    expect([...bottom].indexOf("V")).toBe([...top].indexOf("C"));
    expect([...bottom].lastIndexOf("V")).toBe([...top].indexOf("G"));
  });

  it("„%“ und „/“ bleiben ohne Stufe; je Taktzeile eine Stufen-Zeile", () => {
    const items = seq([ch("C", "maj"), 8], [ch("F", "maj"), 4], [ch("G", "maj"), 4], [ch("C", "maj"), 4]);
    expect(progressionText(items, C, M44, "barsRoman", plain)).toBe("| C | % | F  | G |\n  I       IV   V\n\n| C |\n  I");
  });
});

describe("progressionText – Liste", () => {
  it("Symbole mit Leerzeichen getrennt, unabhängig von der Länge", () => {
    const items = seq([Dm9, 4], [G13, 8], [Cmaj9, 2], [A7b9, 2]);
    expect(progressionText(items, C, M44, "list", plain)).toBe("Dm9 G13 Cmaj9 A7♭9");
  });
});

describe("progressionText – ChordPro", () => {
  const head = { title: "Neo Soul Idee", tempo: 96 };

  it("Kopf und Taktzeilen mit Akkorden in eckigen Klammern", () => {
    const items = seq([Dm9, 4], [G13, 4]);
    expect(progressionText(items, C, M44, "chordpro", { ascii: false, chordpro: head })).toBe(
      "{title: Neo Soul Idee}\n{key: C}\n{tempo: 96}\n{time: 4/4}\n\n| [Dm9] / / / | [G13] / / / |",
    );
  });

  it("jeder Schlag ausgeschrieben, kein „%“; vier Takte pro Zeile", () => {
    const items = seq([ch("C", "maj"), 8], [ch("F", "maj"), 2], [ch("G", "maj"), 2], [ch("A", "m"), 4], [ch("E", "m"), 4]);
    const body = progressionText(items, C, M44, "chordpro", { ascii: false, chordpro: head }).split("\n\n")[1];
    expect(body).toBe("| [C] / / / | / / / / | [F] / [G] / | [Am] / / / |\n| [Em] / / / |");
  });

  it("Tempo gerundet, leerer Titel entfällt, ohne Kopfangaben nur die Taktart", () => {
    const items = seq([ch("C", "maj"), 4]);
    expect(progressionText(items, { tonic: "Bb", scale: "minor" }, M44, "chordpro", { ascii: false, chordpro: { title: "", tempo: 120.4 } }))
      .toBe("{key: B♭m}\n{tempo: 120}\n{time: 4/4}\n\n| [C] / / / |");
    expect(progressionText(items, C, M44, "chordpro", plain)).toBe("{time: 4/4}\n\n| [C] / / / |");
  });

  it("Tonart sprachneutral: Grundton bei Dur, Grundton + m bei Moll, sonst Grundton", () => {
    const keyLine = (key: Key, ascii = false) =>
      progressionText(seq([ch("C", "maj"), 4]), key, M44, "chordpro", { ascii, chordpro: { title: "", tempo: 90 } }).split("\n")[0];
    expect(keyLine({ tonic: "C", scale: "major" })).toBe("{key: C}");
    expect(keyLine({ tonic: "A", scale: "minor" })).toBe("{key: Am}");
    expect(keyLine({ tonic: "F#", scale: "minor" })).toBe("{key: F♯m}");
    expect(keyLine({ tonic: "F#", scale: "minor" }, true)).toBe("{key: F#m}");
    expect(keyLine({ tonic: "Eb", scale: "harmonicMinor" })).toBe("{key: E♭m}");
    expect(keyLine({ tonic: "D", scale: "melodicMinor" })).toBe("{key: Dm}");
    expect(keyLine({ tonic: "D", scale: "dorian" })).toBe("{key: D}");
    expect(keyLine({ tonic: "Bb", scale: "blues" }, true)).toBe("{key: Bb}");
  });

  it("Titel ohne „}“ und Zeilenumbrüche (sonst endete die Kopfzeile)", () => {
    const text = progressionText(seq([ch("C", "maj"), 4]), C, M44, "chordpro", { ascii: false, chordpro: { title: " Lied {A}\r\nTeil 2 ", tempo: 90 } });
    expect(text.split("\n")[0]).toBe("{title: Lied {A Teil 2}");
    const empty = progressionText(seq([ch("C", "maj"), 4]), C, M44, "chordpro", { ascii: false, chordpro: { title: "}\n", tempo: 90 } });
    expect(empty.split("\n")[0]).toBe("{key: C}");
  });
});

describe("progressionText – ASCII", () => {
  const ascii = { ascii: true };

  it("ersetzt ♭ ♯ 𝄪 ° in Symbolen", () => {
    const items = seq([ch("Bb", "m7b5"), 4], [ch("F#", "dim7"), 4], [makeChord("C##", "maj"), 4], [ch("Eb", "dim"), 4]);
    expect(progressionText(items, C, M44, "list", ascii)).toBe("Bbm7b5 F#o7 C## Ebo");
    expect(progressionText(seq([A7b9, 4], [ch("C", "maj", "#11"), 4]), C, M44, "list", ascii)).toBe("A7b9 C(add#11)");
  });

  it("Stufen: ø7 → m7b5, ° → o, ♭/♯ → b/#; Ausrichtung nach der ASCII-Breite", () => {
    const items = seq([ch("B", "m7b5"), 4], [ch("B", "dim"), 4], [ch("Bb", "maj"), 4], [ch("Ab", "maj"), 4]);
    expect(progressionText(items, C, M44, "barsRoman", ascii)).toBe("| Bm7b5   | Bo   | Bb   | Ab  |\n  viim7b5   viio   bVII   bVI");
  });

  it("Stufe mit ♯ und °7 (verminderter Durchgang ♯iv°7)", () => {
    expect(progressionText(seq([ch("F#", "dim7"), 4]), C, M44, "barsRoman", ascii)).toBe("| F#o7  |\n  #ivo7");
  });

  it("ChordPro: Akkorde und Tonart in ASCII, Titel unverändert", () => {
    const items = seq([ch("F#", "m7"), 4]);
    expect(progressionText(items, { tonic: "F#", scale: "minor" }, M44, "chordpro", { ascii: true, chordpro: { title: "Fis ♯", tempo: 90 } }))
      .toBe("{title: Fis ♯}\n{key: F#m}\n{tempo: 90}\n{time: 4/4}\n\n| [F#m7] / / / |");
  });

  it("toAscii deckt alle Sonderzeichen ab", () => {
    expect(toAscii("B♭m7♭5 F♯°7 C𝄪 viiø7 Bø")).toBe("Bbm7b5 F#o7 C## viim7b5 Bm7b5");
    expect(toAscii("→ F♯ Lokrisch ♮6 Lydisch übermäßig ÄÖÜ")).toBe("-> F# Lokrisch nat6 Lydisch uebermaessig AeOeUe");
  });
});

describe("progressionText – Tonartwechsel", () => {
  const G: Key = { tonic: "G", scale: "major" };
  const Eb: Key = { tonic: "Eb", scale: "major" };
  const Fs: Key = { tonic: "F#", scale: "minor" };
  const label = (k: Key) => `→ ${k.tonic.replace("#", "♯").replace(/b$/, "♭")} ${k.scale === "major" ? "Dur" : "Moll"}`;
  const opts = { ascii: false, keyChange: label };
  /** Akkorde mit Längen; `keys[i]` = Wechsel am Akkord i. */
  const seqK = (pairs: [Chord, number][], keys: Record<number, Key>): TimelineItem[] =>
    seq(...pairs).map((item, i) => (keys[i] ? { ...item, key: keys[i] } : item));
  const [c, f, g, am, d7, em] = [ch("C", "maj"), ch("F", "maj"), ch("G", "maj"), ch("A", "m"), ch("D", "7"), ch("E", "m")];

  it("Takte: eigene Zeile vor dem Takt mit dem Wechselakkord, die Zeile bricht dort um", () => {
    const items = seqK([[c, 4], [f, 4], [am, 4], [d7, 4], [g, 4], [c, 4]], { 2: G });
    expect(progressionText(items, C, M44, "bars", opts)).toBe("| C | F |\n→ G Dur\n| Am | D7 | G | C |");
  });

  it("Takte: Wechsel mitten im Takt – Umbruch vor diesem Takt", () => {
    const items = seqK([[c, 4], [f, 2], [am, 2], [d7, 4]], { 2: G });
    expect(progressionText(items, C, M44, "bars", opts)).toBe("| C |\n→ G Dur\n| F Am | D7 |");
  });

  it("Takte: Wechsel am Zeilenanfang ohne zusätzlichen Umbruch; mehrere Wechsel und Rückkehr", () => {
    const items = seqK([[c, 4], [f, 4], [g, 4], [c, 4], [am, 4], [d7, 4], [g, 4], [c, 4]], { 4: G, 7: C });
    expect(progressionText(items, C, M44, "bars", opts)).toBe(
      "| C | F | G | C |\n→ G Dur\n| Am | D7 | G |\n→ C Dur\n| C |",
    );
  });

  it("Takte ohne Beschriftung: Standard-Hinweis mit sprachneutraler Tonart", () => {
    const items = seqK([[c, 4], [em, 4]], { 1: Fs });
    expect(progressionText(items, C, M44, "bars", plain)).toBe("| C |\n→ F♯m\n| Em |");
  });

  it("Takte mit Stufen: Stufen je Abschnitt, Hinweis vor dem Zeilenpaar", () => {
    const items = seqK([[am, 4], [am, 4], [d7, 4], [g, 4]], { 1: G });
    expect(progressionText(items, C, M44, "barsRoman", opts)).toBe("| Am |\n  vi\n\n→ G Dur\n| Am | D7 | G |\n  ii   V7   I");
  });

  it("Liste: Eintrag vor dem Wechselakkord", () => {
    const items = seqK([[c, 4], [am, 4], [d7, 4], [g, 4]], { 2: G });
    expect(progressionText(items, C, M44, "list", opts)).toBe("C Am → G Dur D7 G");
  });

  it("ChordPro: {key: …} an der Wechselstelle, Kopf mit der Anfangstonart", () => {
    const items = seqK([[c, 4], [d7, 2], [g, 2], [em, 4]], { 1: G, 3: Fs });
    expect(progressionText(items, C, M44, "chordpro", { ascii: false, chordpro: { title: "", tempo: 90 }, keyChange: label })).toBe(
      "{key: C}\n{tempo: 90}\n{time: 4/4}\n\n| [C] / / / |\n{key: G}\n| [D7] / [G] / |\n{key: F♯m}\n| [Em] / / / |",
    );
  });

  it("ASCII: „->“ statt Pfeil, b/# in der Tonart", () => {
    const items = seqK([[c, 4], [em, 4], [ch("Bb", "maj"), 4]], { 1: Fs, 2: Eb });
    const ascii = { ascii: true, keyChange: label };
    expect(progressionText(items, C, M44, "bars", ascii)).toBe("| C |\n-> F# Moll\n| Em |\n-> Eb Dur\n| Bb |");
    expect(progressionText(items, C, M44, "list", ascii)).toBe("C -> F# Moll Em -> Eb Dur Bb");
    expect(progressionText(items, C, M44, "chordpro", ascii).split("\n")).toContain("{key: F#m}");
  });

  it("Wechsel am ersten Akkord (Bereich beginnt am Wechsel): kein Hinweis", () => {
    const items = seqK([[g, 4], [d7, 4]], { 0: G });
    expect(progressionText(items, G, M44, "bars", opts)).toBe("| G | D7 |");
  });
});

describe("progressionText – Taktarten", () => {
  const m = (num: number, den: 4 | 8, groups?: number[]): Meter => (groups ? { num, den, groups } : { num, den });
  const [c, f, g, am, d7] = [ch("C", "maj"), ch("F", "maj"), ch("G", "maj"), ch("A", "m"), ch("D", "7")];
  /** Akkorde mit Längen; `meters[i]` bzw. `keys[i]` = Wechsel am Akkord i. */
  const seqM = (pairs: [Chord, number][], meters: Record<number, Meter> = {}, keys: Record<number, Key> = {}): TimelineItem[] =>
    seq(...pairs).map((item, i) => ({ ...item, ...(meters[i] ? { meter: meters[i] } : {}), ...(keys[i] ? { key: keys[i] } : {}) }));
  const head = { ascii: false, chordpro: { title: "", tempo: 90 } };

  it("3/4: Takte aus der Taktart, „/“ je Viertel; Hinweis der Anfangstaktart, wenn nicht 4/4", () => {
    expect(progressionText(seqM([[c, 3], [g, 3]]), C, m(3, 4), "bars", plain)).toBe("3/4\n| C | G |");
    expect(progressionText(seqM([[c, 2], [g, 1], [f, 6]]), C, m(3, 4), "bars", plain)).toBe("3/4\n| C / G | F | % |");
  });

  it("6/8: „/“ je punktierter Viertel; gleichmäßig geteilt nur Symbole", () => {
    expect(progressionText(seqM([[c, 3], [g, 1.5], [f, 1.5], [am, 4.5]]), C, m(6, 8), "bars", plain)).toBe("6/8\n| C | G F | Am | / |");
  });

  it("7/8: „/“ je Gruppe, Hinweis mit Gruppierung", () => {
    expect(progressionText(seqM([[c, 2], [g, 1.5], [f, 3.5]]), C, m(7, 8), "bars", plain)).toBe("7/8 (2+2+3)\n| C / G | F |");
    expect(progressionText(seqM([[c, 1.5], [g, 2]]), C, m(7, 8, [3, 2, 2]), "bars", plain)).toBe("7/8 (3+2+2)\n| C G / |");
  });

  it("Akkord auf der halben Zählzeit: die Zählzeit wird in Achtel geteilt", () => {
    expect(progressionText(seqM([[c, 1.5], [g, 2.5]]), C, M44, "bars", plain)).toBe("| C / G / / |");
  });

  it("Wechsel: Hinweiszeile vor dem Takt, Umbruch dort; Anfangstaktart oben", () => {
    const items = seqM([[c, 4], [f, 4], [g, 3.5], [am, 3.5], [c, 4]], { 2: m(7, 8), 4: M44 });
    expect(progressionText(items, C, M44, "bars", plain)).toBe("4/4\n| C | F |\n7/8 (2+2+3)\n| G | Am |\n4/4\n| C |");
  });

  it("Abschnitt aus nur einem verkürzten Takt: trotzdem Hinweis (jeder Wechsel bekommt einen)", () => {
    const items = seqM([[c, 4], [g, 2], [f, 4]], { 1: m(7, 8), 2: M44 });
    expect(progressionText(items, C, M44, "bars", plain)).toBe("4/4\n| C |\n7/8 (2+2+3)\n| G / |\n4/4\n| F |");
  });

  it("verkürzter Takt bleibt an den Schrägstrichen erkennbar, auch wenn ein Akkord ihn füllt oder mehrere ihn gleichmäßig teilen", () => {
    // „Taktanfang hier“: F füllt den auf 2 Viertel verkürzten Takt
    expect(progressionText(seqM([[c, 4], [f, 2], [g, 4]], { 2: M44 }), C, M44, "bars", plain)).toBe("| C | F / | G |");
    // verkürzter erster Takt vor einem Taktartwechsel
    expect(progressionText(seqM([[c, 3], [g, 6]], { 1: m(3, 4) }), C, M44, "bars", plain).split("\n")[1]).toBe("| C / / |");
    // gleichmäßig geteilter verkürzter Takt (6/4, 4 Viertel)
    const items = seqM([[c, 6], [f, 2], [am, 2], [g, 6]], { 3: m(6, 4) });
    expect(progressionText(items, C, m(6, 4), "bars", plain).split("\n").at(-1)).toBe("| C | F / Am / | G |");
    expect(progressionText(items, C, m(6, 4), "barsRoman", plain).split("\n").slice(-2)).toEqual([
      "| C | F  / Am / | G |",
      "  I   IV   vi     V",
    ]);
  });

  it("verkürzter Takt: nur seine Zählzeiten, kein „%“", () => {
    const items = seqM([[c, 6], [g, 3]], { 1: m(3, 4) });
    expect(progressionText(items, C, M44, "bars", plain)).toBe("4/4\n| C | / / |\n3/4\n| G |");
  });

  it("Takt- und Tonartwechsel am selben Akkord: eine Hinweiszeile; Wechsel an verschiedenen Akkorden: zwei", () => {
    const G: Key = { tonic: "G", scale: "major" };
    const label = (k: Key) => `→ ${k.tonic} Dur`;
    const same = seqM([[c, 4], [d7, 3], [g, 3]], { 1: m(3, 4) }, { 1: G });
    expect(progressionText(same, C, M44, "bars", { ascii: false, keyChange: label })).toBe("4/4\n| C |\n3/4  → G Dur\n| D7 | G |");
    const apart = seqM([[c, 4], [d7, 1], [g, 2]], { 1: m(3, 4) }, { 2: G });
    expect(progressionText(apart, C, M44, "bars", { ascii: false, keyChange: label })).toBe("4/4\n| C |\n3/4\n→ G Dur\n| D7 G / |");
    expect(progressionText(same, C, M44, "bars", { ascii: true, keyChange: label })).toBe("4/4\n| C |\n3/4  -> G Dur\n| D7 | G |");
  });

  it("Takte mit Stufen: Hinweis vor dem Zeilenpaar", () => {
    const items = seqM([[c, 4], [g, 3]], { 1: m(3, 4) });
    expect(progressionText(items, C, M44, "barsRoman", plain)).toBe("4/4\n| C |\n  I\n\n3/4\n| G |\n  V");
  });

  it("Liste: Eintrag vor dem Akkord, Anfangstaktart vorn", () => {
    const items = seqM([[c, 4], [g, 3.5], [f, 4]], { 1: m(7, 8), 2: M44 });
    expect(progressionText(items, C, M44, "list", plain)).toBe("4/4 C 7/8 (2+2+3) G 4/4 F");
    expect(progressionText(seqM([[c, 4]]), C, M44, "list", plain)).toBe("C");
    expect(progressionText(seqM([[c, 3]]), C, m(6, 8), "list", plain)).toBe("6/8 C");
  });

  it("ChordPro: Kopf mit der Anfangstaktart, {time: …} an der Wechselstelle, Schläge je Zählzeit", () => {
    const items = seqM([[c, 3], [g, 3.5], [f, 3.5]], { 1: m(7, 8) });
    expect(progressionText(items, C, m(6, 8), "chordpro", head)).toBe(
      "{key: C}\n{tempo: 90}\n{time: 6/8}\n\n| [C] / |\n{time: 7/8}\n| [G] / / | [F] / / |",
    );
    // Wechsel am ersten Akkord gilt als Anfangstaktart
    expect(progressionText(seqM([[c, 3.5]], { 0: m(7, 8) }), C, M44, "chordpro", plain)).toBe("{time: 7/8}\n\n| [C] / / |");
    expect(progressionText([], C, m(5, 8), "chordpro", plain)).toBe("{time: 5/8}");
  });

  it("ChordPro: Takt- und Tonartwechsel am selben Akkord als zwei Angaben", () => {
    const items = seqM([[c, 4], [g, 3]], { 1: m(3, 4) }, { 1: { tonic: "G", scale: "major" } });
    expect(progressionText(items, C, M44, "chordpro", plain)).toBe("{time: 4/4}\n\n| [C] / / / |\n{time: 3/4}\n{key: G}\n| [G] / / |");
  });
});

describe("Slash-Symbol in der neuen Darstellung (Stimmführung)", () => {
  it("Umkehrung = Bass: „G/B“; alte Darstellung unverändert („G“)", () => {
    const g = makeChord("G", "maj", { inversion: 1 });
    const items = seq([makeChord("C", "maj"), 4], [{ ...g, split: true }, 4], [makeChord("A", "m"), 4]);
    expect(progressionText(items, C, M44, "bars", plain)).toBe("| C | G/B | Am |");
    expect(progressionText(seq([makeChord("C", "maj"), 4], [g, 4]), C, M44, "bars", plain)).toBe("| C | G |");
    expect(progressionText(items, C, M44, "chordpro", plain)).toContain("[G/B]");
  });
});
