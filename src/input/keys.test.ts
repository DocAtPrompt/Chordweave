import { describe, expect, it } from "vitest";
import { timeLimit } from "../testing/timeLimit";
import {
  bassPc, chordSymbol, detectChordInKey, diatonicChords, leadStep, makeChord, normalizeKey, voiceChord, type Chord, type Key,
} from "../theory";
import {
  blocksKeyPlay, keyAction, keyDetection, nextInversion, releasesKeyChord, voiceKeyChord, voiceKeyChordSplit, type KeyAction,
} from "./keys";

const C: Key = { tonic: "C", scale: "major" };
const down = (code: string, mods: { shift?: boolean; alt?: boolean; meta?: boolean; ctrl?: boolean; repeat?: boolean; inField?: boolean } = {}) => ({ code, ...mods });
const chordOf = (a: KeyAction | null): Chord => {
  if (a?.kind !== "chord") throw new Error(`kein Akkord: ${JSON.stringify(a)}`);
  return a.chord;
};
const sym = (a: KeyAction | null) => chordSymbol(chordOf(a));

describe("keyAction – Stufen", () => {
  it("1–7 spielen die leitereigenen Dreiklänge bzw. Septakkorde", () => {
    const triads = [1, 2, 3, 4, 5, 6, 7].map((d) => sym(keyAction(down(`Digit${d}`), C, false)));
    expect(triads).toEqual(["C", "Dm", "Em", "F", "G", "Am", "B°"]);
    const sevenths = [1, 2, 3, 4, 5, 6, 7].map((d) => sym(keyAction(down(`Digit${d}`), C, true)));
    expect(sevenths).toEqual(["Cmaj7", "Dm7", "Em7", "Fmaj7", "G7", "Am7", "Bm7♭5"]);
  });
  it("Umschalt spielt die andere Variante", () => {
    expect(sym(keyAction(down("Digit5", { shift: true }), C, false))).toBe("G7");
    expect(sym(keyAction(down("Digit2", { shift: true }), C, true))).toBe("Dm");
  });
  it("liefert Stufe und Taste für das spätere Loslassen", () => {
    expect(keyAction(down("Digit4"), C, false)).toMatchObject({ kind: "chord", degree: 4, secondary: false, code: "Digit4" });
    expect(keyAction(down("Numpad6"), C, false)).toMatchObject({ kind: "chord", degree: 6 });
  });
  it("folgt der Tonart (Moll, Kreuz-Tonart)", () => {
    const am: Key = { tonic: "A", scale: "minor" };
    expect([1, 3, 5, 7].map((d) => sym(keyAction(down(`Digit${d}`), am, false)))).toEqual(["Am", "C", "Em", "G"]);
    expect(sym(keyAction(down("Digit7"), { tonic: "E", scale: "major" }, false))).toBe("D♯°");
  });
  it("gibt null für Stufen jenseits der Tonleiter", () => {
    expect(keyAction(down("Digit6"), { tonic: "C", scale: "wholeTone" }, false)).not.toBeNull();
    expect(keyAction(down("Digit7"), { tonic: "C", scale: "wholeTone" }, false)).toBeNull();
    expect(keyAction(down("Digit8"), C, false)).toBeNull();
  });
});

describe("keyAction – Zwischendominanten (Alt)", () => {
  it("Alt + Stufe spielt V7 auf diese Stufe, Alt+1 die V7 der Tonika", () => {
    expect(sym(keyAction(down("Digit2", { alt: true }), C, false))).toBe("A7");
    expect(sym(keyAction(down("Digit5", { alt: true }), C, true))).toBe("D7");
    expect(sym(keyAction(down("Digit1", { alt: true }), C, false))).toBe("G7");
    expect(keyAction(down("Digit6", { alt: true }), C, false)).toMatchObject({ degree: 6, secondary: true });
  });
  it("schreibt Zwischendominanten ohne Doppelvorzeichen", () => {
    expect(sym(keyAction(down("Digit3", { alt: true }), { tonic: "E", scale: "major" }, false))).toBe("D♯7");
    expect(sym(keyAction(down("Digit7", { alt: true }), { tonic: "Bb", scale: "major" }, false))).toBe("E7");
    expect(sym(keyAction(down("Digit7", { alt: true }), { tonic: "F#", scale: "major" }, false))).toBe("C7");
  });
  it("Alt mit Umschalt bleibt Zwischendominante", () => {
    expect(sym(keyAction(down("Digit2", { alt: true, shift: true }), C, false))).toBe("A7");
  });
});

describe("keyAction – Umkehrung, Übernehmen, Sperren", () => {
  it("Q/W/E wählen die Umkehrung, dieselbe Taste erneut schaltet auf Auto", () => {
    expect(keyAction(down("KeyQ"), C, false, "auto")).toEqual({ kind: "inversion", inversion: 0 });
    expect(keyAction(down("KeyW"), C, false, "auto")).toEqual({ kind: "inversion", inversion: 1 });
    expect(keyAction(down("KeyE"), C, false, 1)).toEqual({ kind: "inversion", inversion: 2 });
    expect(keyAction(down("KeyE"), C, false, 2)).toEqual({ kind: "inversion", inversion: "auto" });
    expect(nextInversion("auto", 0)).toBe(0);
    expect(nextInversion(0, 0)).toBe("auto");
  });
  it("R übernimmt", () => {
    expect(keyAction(down("KeyR"), C, false)).toEqual({ kind: "take" });
  });
  it("ist in Eingabefeldern, mit Cmd/Strg und bei Autorepeat inaktiv", () => {
    expect(keyAction(down("Digit1", { inField: true }), C, false)).toBeNull();
    expect(keyAction(down("KeyR", { inField: true }), C, false)).toBeNull();
    expect(keyAction(down("Digit1", { meta: true }), C, false)).toBeNull();
    expect(keyAction(down("KeyQ", { ctrl: true }), C, false)).toBeNull();
    expect(keyAction(down("Digit1", { repeat: true }), C, false)).toBeNull();
    expect(keyAction(down("KeyR", { alt: true }), C, false)).toBeNull();
  });
  it("lässt andere Tasten (Leertaste, L, Entf, Enter) unberührt", () => {
    for (const code of ["Space", "KeyL", "Delete", "Backspace", "Enter", "KeyZ", "Digit0", "Digit9"]) {
      expect(keyAction(down(code), C, false)).toBeNull();
    }
  });
});

describe("voiceKeyChord", () => {
  it("setzt eine feste Umkehrung in mittlerer Lage", () => {
    const g = voiceKeyChord(makeChord("G", "maj"), 1, []);
    expect(g.inversion).toBe(1);
    expect(voiceChord(g)).toEqual([59, 62, 67]);
    const triadSecond = voiceKeyChord(makeChord("C", "maj"), 2, []);
    expect(voiceChord(triadSecond)).toEqual([55, 60, 64]);
  });
  it("Auto: Stimmführung ab den zuletzt gespielten Tönen", () => {
    const f = voiceKeyChord(makeChord("F", "maj"), "auto", [60, 64, 67]);
    expect(voiceChord(f)).toEqual([60, 65, 69]);
  });
  it("Auto ohne Vorgänger: Grundstellung in Oktave 4", () => {
    expect(voiceKeyChord(makeChord("D", "m"), "auto", [])).toMatchObject({ inversion: 0, octave: 4 });
  });
});

describe("keyDetection", () => {
  it("übernimmt den gewählten Akkord samt Lage, statt die Töne neu zu deuten", () => {
    // Dm7 in 1. Umkehrung (F–A–C–D) würde als F6 erkannt
    const dm7 = { ...makeChord("D", "m7"), inversion: 1, octave: 4 };
    const d = keyDetection(dm7);
    expect(d.chord).toMatchObject({ root: "D", quality: "m7", inversion: 1, octave: 4 });
    expect(d.label).toEqual({ kind: "chord", symbol: "Dm7/F" });
    expect(d.alternatives).toEqual([]);
    expect(keyDetection(makeChord("G", "7")).label).toEqual({ kind: "chord", symbol: "G7" });
  });
});

describe("releasesKeyChord (macOS: Cmd verschluckt das keyup der Ziffer)", () => {
  it("Cmd gedrückt oder losgelassen löst den Tastatur-Akkord", () => {
    expect(releasesKeyChord({ key: "Meta", metaKey: true })).toBe(true);
    expect(releasesKeyChord({ key: "Meta", metaKey: false })).toBe(true);
    expect(releasesKeyChord({ key: "z", metaKey: true })).toBe(true);
    expect(releasesKeyChord({ key: "2", metaKey: false })).toBe(false);
    expect(releasesKeyChord({ key: "Shift", metaKey: false })).toBe(false);
  });
});

describe("blocksKeyPlay (Fokus)", () => {
  const el = (tagName: string, type?: string, isContentEditable = false) => ({ tagName, type, isContentEditable });
  it("Text- und Zahlenfelder, Auswahllisten, Textbereiche und contenteditable blockieren", () => {
    for (const t of [el("INPUT", "text"), el("INPUT", "number"), el("INPUT", "search"), el("INPUT"), el("SELECT"), el("TEXTAREA"), el("DIV", undefined, true)]) {
      expect(blocksKeyPlay(t)).toBe(true);
    }
  });
  it("Checkbox, Radio, Schieberegler, Knöpfe und sonstige Elemente blockieren nicht", () => {
    for (const t of [el("INPUT", "checkbox"), el("INPUT", "radio"), el("INPUT", "range"), el("INPUT", "button"), el("BUTTON"), el("DIV"), null]) {
      expect(blocksKeyPlay(t)).toBe(false);
    }
  });
});

describe("Zwischendominanten (Alt) – Schreibweise wie die Erkennung", () => {
  const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
  const KEYS = TONICS.flatMap((t) => ["major", "minor"].map((scale) => normalizeKey({ tonic: t, scale })));
  it("Alt+1–7 in allen 17 Grundtönen × Dur/Moll: erkannter Grundton = Tastatur-Grundton, ohne Doppelvorzeichen", () => {
    for (const key of KEYS) {
      for (let d = 1; d <= 7; d++) {
        const chord = chordOf(keyAction(down(`Digit${d}`, { alt: true }), key, false));
        const got = detectChordInKey(voiceChord({ ...chord, octave: 4 }), key).chord;
        expect({ key, d, root: got?.root, quality: got?.quality }).toEqual({ key, d, root: chord.root, quality: "7" });
        expect(chord.root).not.toMatch(/##|bb/);
      }
    }
  });
  it("Beispiele: F♯7 in C, C♯7 in G, C7 als V/vii in F♯-Dur, B♭7 als V/ii° in c♯-Moll", () => {
    const G: Key = { tonic: "G", scale: "major" };
    expect(sym(keyAction(down("Digit7", { alt: true }), C, false))).toBe("F♯7");
    expect(sym(keyAction(down("Digit7", { alt: true }), G, false))).toBe("C♯7");
    expect(sym(keyAction(down("Digit3", { alt: true }), G, false))).toBe("F♯7");
    expect(sym(keyAction(down("Digit7", { alt: true }), { tonic: "D", scale: "major" }, false))).toBe("G♯7");
    expect(sym(keyAction(down("Digit7", { alt: true }), { tonic: "F#", scale: "major" }, false))).toBe("C7");
    expect(sym(keyAction(down("Digit2", { alt: true }), { tonic: "C#", scale: "minor" }, false))).toBe("B♭7"); // statt A♯7 mit C𝄪
  });
});

describe("Live-Spiel in der neuen Darstellung", () => {
  const prev: Chord = leadStep(null, { ...makeChord("D", "m7"), split: true }, "jazzPop");

  it("„auto“ = Grundton im Bass, Oberstimmen per leadStep vom zuletzt gespielten Akkord", () => {
    const g7 = makeChord("G", "7");
    const out = voiceKeyChordSplit(g7, "auto", prev, "jazzPop");
    expect(out.split).toBe(true);
    expect(bassPc(out)).toBe(7);
    expect(out).toEqual(leadStep(prev, { ...g7, inversion: 0, split: true }, "jazzPop"));
    // ohne Vorgänger: beste Einzellage
    expect(voiceKeyChordSplit(g7, "auto", null, "classical")).toEqual(leadStep(null, { ...g7, inversion: 0, split: true }, "classical"));
  });

  it("Q/W/E wählen den Bass-Akkordton; die Oberstimmen bleiben geführt", () => {
    const c = makeChord("C", "maj");
    expect(voiceChord(voiceKeyChordSplit(c, 1, prev, "jazzPop"))[0] % 12).toBe(4);
    expect(voiceChord(voiceKeyChordSplit(c, 2, prev, "jazzPop"))[0] % 12).toBe(7);
    // Dreiklang mit „3.“ (gibt es nicht): höchste Umkehrung
    expect(voiceKeyChordSplit(c, 2, null, "jazzPop").inversion).toBe(2);
    const [bass, ...up] = voiceChord(voiceKeyChordSplit(c, 1, prev, "jazzPop"));
    expect(up[0] - bass).toBeGreaterThanOrEqual(12);
  });

  it("„Aus“: keine Führung, Oberstimmen in Oktave 4; Felder alter Führung zählen nicht", () => {
    const stale: Chord = { ...makeChord("F", "maj7"), split: true, rotation: 2, bassOctave: 1, top: 4, pinned: true, octave: 6 };
    const out = voiceKeyChordSplit(stale, "auto", prev, null);
    expect(out).toEqual({ ...makeChord("F", "maj7"), split: true, octave: 4 });
    const led = voiceKeyChordSplit(stale, "auto", prev, "jazzPop");
    expect(led.pinned).toBeUndefined();
    expect(led.top).toBeUndefined();
  });

  // Je Fall das Minimum aus 3 Wiederholungen: unter Last (Load ≈ 120) lag eine Einzelmessung bis 87,6 ms, das Minimum
  // aus 3 je Fall bei Load 80 höchstens 0,34 ms (ruhig ≈ 0,1 ms) – eine echte Regression ab etwa Faktor 10 ist in allen
  // Wiederholungen langsam. Das Ziel „jeder Fall < 5 ms“ wird so wörtlich geprüft.
  it("Laufzeit: Minimum aus 3 je Fall – Median < 1 ms, 99 % < 2 ms, jeder Fall < 5 ms", () => {
    const keys: Key[] = [C, { tonic: "Eb", scale: "minor" }, { tonic: "F#", scale: "dorian" }];
    const pool = keys.flatMap((k) => [...diatonicChords(k, true), ...diatonicChords(k, false)]);
    let last: Chord | null = null;
    for (let i = 0; i < 50; i++) last = voiceKeyChordSplit(pool[i % pool.length], "auto", last, "classical");
    const times: number[] = [];
    for (let i = 0; i < 400; i++) {
      const style = i % 2 ? "classical" : "jazzPop";
      const inv = (["auto", 0, 1, 2] as const)[i % 4];
      const chord = pool[(i * 7) % pool.length];
      let best = Infinity;
      let next: Chord = last!;
      for (let r = 0; r < 3; r++) {
        const t0 = performance.now();
        next = voiceKeyChordSplit(chord, inv, last, style);
        best = Math.min(best, performance.now() - t0);
      }
      last = next;
      times.push(best);
    }
    times.sort((a, b) => a - b);
    const median = (times[times.length / 2 - 1] + times[times.length / 2]) / 2;
    expect(median).toBeLessThan(timeLimit(1));
    expect(times[Math.floor(times.length * 0.99)]).toBeLessThan(timeLimit(2));
    expect(times[times.length - 1]).toBeLessThan(timeLimit(5));
  }, 30_000);
});

describe("Live-Spiel: Tonart und feste Pad-Akkorde", () => {
  it("die Arbeitstonart bestimmt die Dominantfunktion (Trugschluss G – a wie in der Timeline)", () => {
    const g = voiceKeyChordSplit(makeChord("G", "maj"), "auto", leadStep(null, { ...makeChord("C", "maj"), split: true }, "classical"), "classical", C);
    const am = voiceKeyChordSplit(makeChord("A", "m"), "auto", g, "classical", C);
    expect(am).toEqual(leadStep(g, { ...makeChord("A", "m"), split: true }, "classical", C));
  });
});
