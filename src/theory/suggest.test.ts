import { describe, expect, it } from "vitest";
import { chordSymbol, makeChord, type Chord } from "./chords";
import type { Key } from "./scales";
import { suggestNext, type Reason, type Suggestion, type Suggestions, type Tier } from "./suggest";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const ch = (root: string, q: Chord["quality"] = "maj") => makeChord(root, q);

const all = (s: Suggestions): Suggestion[] => [...s.strong, ...s.soft, ...s.surprising];
const find = (s: Suggestions, symbol: string) => all(s).find((x) => chordSymbol(x.chord) === symbol);
const tierOf = (s: Suggestions, symbol: string): Tier | undefined => find(s, symbol)?.tier;
const kinds = (s: Suggestions, symbol: string): Reason["kind"][] => find(s, symbol)?.reasons.map((r) => r.kind) ?? [];
const symbols = (list: Suggestion[]) => list.map((x) => chordSymbol(x.chord));

describe("suggestNext – starke Regeln", () => {
  it("löst die Dominante zur Tonika auf, mit Leitton", () => {
    const s = suggestNext(ch("G", "7"), null, C, true);
    expect(symbols(s.strong)[0]).toBe("Cmaj7");
    const r = find(s, "Cmaj7")!.reasons[0];
    expect(r).toEqual({ kind: "dominantResolution", target: "Cmaj7", leadingTone: { from: "B", to: "C" } });
  });
  it("löst Zwischendominanten auf ihr Ziel auf", () => {
    const s = suggestNext(ch("A", "7"), null, C, true);
    expect(symbols(s.strong)[0]).toBe("Dm7");
    expect(kinds(s, "Dm7")[0]).toBe("dominantResolution");
  });
  it("löst Tritonus-Substitute halbtonabwärts auf", () => {
    const s = suggestNext(ch("Db", "7"), null, C, true);
    expect(kinds(s, "Cmaj7")[0]).toBe("tritoneSubResolution");
    expect(tierOf(s, "Cmaj7")).toBe("strong");
  });
  it("erkennt den Trugschluss", () => {
    expect(kinds(suggestNext(ch("G", "7"), null, C, true), "Am7")[0]).toBe("deceptive");
    expect(kinds(suggestNext(ch("E", "7"), null, Am, true), "Fmaj7")[0]).toBe("deceptive");
  });
  it("erkennt den Quintfall leitereigener Akkorde", () => {
    const s = suggestNext(ch("E", "m7"), null, C, true);
    expect(kinds(s, "Am7")[0]).toBe("fifthDown");
    expect(tierOf(s, "Am7")).toBe("strong");
  });
  it("führt die Subdominante zur Dominante", () => {
    const s = suggestNext(ch("F"), null, C, false);
    expect(kinds(s, "G")).toContain("subdominantToDominant");
    expect(tierOf(s, "G")).toBe("strong");
  });
  it("erkennt die plagale Kadenz, auch aus Moll-Subdominante", () => {
    expect(kinds(suggestNext(ch("F"), null, C, false), "C")).toContain("plagal");
    expect(tierOf(suggestNext(ch("F", "m"), null, C, false), "C")).toBe("strong");
  });
  it("löst verminderte Durchgänge halbtonaufwärts auf", () => {
    const s = suggestNext(ch("C#", "dim7"), null, C, true);
    expect(kinds(s, "Dm7")[0]).toBe("passingDimResolution");
  });
  it("löst Vorhalte und die Backdoor-Dominante auf", () => {
    expect(kinds(suggestNext(ch("G", "7sus4"), null, C, true), "G7")[0]).toBe("susResolution");
    expect(kinds(suggestNext(ch("Bb", "7"), null, C, true), "Cmaj7")[0]).toBe("backdoorResolution");
  });
  it("löst die Moll-Dominante aus harmonisch Moll auf", () => {
    const s = suggestNext(ch("E", "7"), null, Am, true);
    expect(symbols(s.strong)[0]).toBe("Am7");
  });
});

describe("suggestNext – weiche und überraschende Regeln", () => {
  it("findet gemeinsame Töne, Sekundschritte und das Verlassen der Tonika", () => {
    const s = suggestNext(ch("C"), null, C, false);
    expect(find(s, "Em")!.reasons).toContainEqual({ kind: "commonTones", count: 2 });
    expect(tierOf(s, "Em")).toBe("soft");
    expect(kinds(s, "Dm")).toContain("stepwise");
    expect(kinds(s, "Dm")[0]).toBe("leaveTonic");
  });
  it("schlägt Modal Interchange mit Quellskala vor", () => {
    const s = suggestNext(ch("C"), null, C, false);
    expect(find(s, "Fm")!.reasons[0]).toEqual({ kind: "borrowed", source: "minor" });
    expect(tierOf(s, "Fm")).toBe("surprising");
  });
  it("schlägt chromatische Medianten vor", () => {
    const s = suggestNext(ch("C"), null, C, false);
    expect(kinds(s, "E")).toContain("chromaticMediant");
    expect(tierOf(s, "E")).toBe("surprising");
    expect(kinds(s, "A♭")).toContain("chromaticMediant");
  });
  it("schlägt Tritonus-Sub und Backdoor nach der Subdominante vor", () => {
    const s = suggestNext(ch("D", "m7"), null, C, true);
    expect(kinds(s, "D♭7")[0]).toBe("tritoneSubInstead");
    expect(kinds(s, "B♭7")).toContain("backdoor");
  });
  it("schlägt Zwischendominanten und verminderte Durchgänge vor", () => {
    const s = suggestNext(ch("C", "maj7"), null, C, true);
    expect(find(s, "A7")!.reasons[0]).toEqual({ kind: "secondaryDominant", target: "Dm" });
    expect(find(s, "C♯°7")!.reasons[0]).toEqual({ kind: "enterPassingDim", target: "Dm" });
  });
  it("wertet Medianten nicht für Dominantseptakkorde", () => {
    const s = suggestNext(ch("G", "7"), null, C, true);
    expect(kinds(s, "B♭7")).not.toContain("chromaticMediant");
  });
});

describe("suggestNext – Kontext und Sonderfälle", () => {
  it("gibt nach ii–V der Tonika einen Bonus", () => {
    const plain = find(suggestNext(ch("G", "7"), null, C, true), "Cmaj7")!;
    const ctx = find(suggestNext(ch("G", "7"), ch("D", "m7"), C, true), "Cmaj7")!;
    expect(ctx.score).toBeGreaterThan(plain.score);
    expect(ctx.reasons[1]).toEqual({ kind: "contextCadence", pattern: "iiVI" });
  });
  it("erkennt IV–iv–I und Quintfallketten", () => {
    expect(find(suggestNext(ch("F", "m"), ch("F"), C, false), "C")!.reasons).toContainEqual({ kind: "contextCadence", pattern: "ivMinorPlagal" });
    expect(find(suggestNext(ch("D", "m7"), ch("A", "7"), C, true), "G7")!.reasons).toContainEqual({ kind: "contextCadence", pattern: "fifthChain" });
  });
  it("macht ohne Bezugsakkord Startvorschläge", () => {
    const s = suggestNext(null, null, C, true);
    expect(symbols(s.strong)).toEqual(["Cmaj7"]);
    expect(symbols(s.soft)).toEqual(["Am7", "Fmaj7", "Dm7"]);
    expect(s.surprising).toEqual([]);
    expect(s.strong[0].reasons[0]).toEqual({ kind: "start", func: "T" });
    expect(symbols(suggestNext(null, null, Am, false).soft)).toEqual(["F", "Dm", "C"]);
  });
  it("schließt den Bezugsakkord aus und liefert keine Duplikate", () => {
    const s = suggestNext(ch("C", "maj7"), null, C, true);
    const syms = symbols(all(s));
    expect(syms).not.toContain("Cmaj7");
    expect(new Set(syms).size).toBe(syms.length);
  });
  it("sortiert innerhalb einer Stufe nach Punkten", () => {
    const s = suggestNext(ch("G", "7"), null, C, true);
    for (const list of [s.strong, s.soft, s.surprising]) {
      for (let i = 1; i < list.length; i++) expect(list[i - 1].score).toBeGreaterThanOrEqual(list[i].score);
    }
  });
  it("ist deterministisch", () => {
    const a = suggestNext(ch("A", "m7"), ch("E", "m7"), C, true);
    const b = suggestNext(ch("A", "m7"), ch("E", "m7"), C, true);
    expect(a).toEqual(b);
  });
  it("nutzt bei exotischen Skalen nur modusunabhängige Regeln", () => {
    const s = suggestNext(ch("C"), null, { tonic: "C", scale: "wholeTone" }, false);
    const used = all(s).flatMap((x) => x.reasons.map((r) => r.kind));
    expect(used.every((k) => ["commonTones", "fifthDown", "stepwise", "chromaticMediant"].includes(k))).toBe(true);
  });
});

describe("suggestNext – Durchgänge", () => {
  it("löst G♯°7 in Dur zur vi auf und bietet ♯v°7 als Durchgang an", () => {
    const s = suggestNext(ch("G#", "dim7"), null, C, true);
    expect(find(s, "Am7")!.reasons[0]).toEqual({ kind: "passingDimResolution", target: "Am7" });
    expect(tierOf(s, "Am7")).toBe("strong");
    expect(find(suggestNext(ch("G", "7"), null, C, true), "G♯°7")!.reasons[0]).toEqual({ kind: "enterPassingDim", target: "Am" });
  });
  it("führt B°7 in Dur weiter als Dominante zur Tonika", () => {
    expect(kinds(suggestNext(ch("B", "dim7"), null, C, true), "Cmaj7")[0]).toBe("dominantResolution");
  });
  it("löst Durchgänge in Moll auf die Dur-Dominante und die iv auf", () => {
    const s = suggestNext(ch("D#", "dim7"), null, Am, true);
    expect(kinds(s, "E7")[0]).toBe("passingDimResolution");
    expect(kinds(s, "Em7")).not.toContain("passingDimResolution");
    expect(kinds(suggestNext(ch("C#", "dim7"), null, Am, true), "Dm7")[0]).toBe("passingDimResolution");
  });
  it("bietet in Moll nur sinnvolle Durchgänge an", () => {
    const after = (root: string, q: Chord["quality"] = "m7") => symbols(all(suggestNext(ch(root, q), null, Am, true)));
    expect(after("C", "maj7")).toContain("C♯°7");
    expect(after("D")).toContain("D♯°7");
    expect(after("A")).not.toContain("A♯°7");
    expect(after("B", "m7b5")).not.toContain("B♯°7");
  });
});

describe("suggestNext – Moll-Sonderfälle", () => {
  it("wertet die Backdoor nur in Dur-artigen Tonarten", () => {
    const s = suggestNext(ch("G", "7"), null, Am, true);
    expect(kinds(s, "Am7")).not.toContain("backdoorResolution");
    expect(kinds(suggestNext(ch("B", "m7b5"), null, Am, true), "G7")).not.toContain("backdoor");
    expect(kinds(suggestNext(ch("D", "m7"), null, C, true), "B♭7")).toContain("backdoor");
  });
  it("führt in Moll nur die Dur-Dominante als S → D", () => {
    const s = suggestNext(ch("B", "m7b5"), null, Am, true);
    expect(kinds(s, "E7")).toContain("subdominantToDominant");
    expect(kinds(s, "Em7")).not.toContain("subdominantToDominant");
    expect(find(s, "E7")!.score).toBeGreaterThan(find(s, "Em7")!.score);
    expect(kinds(suggestNext(ch("F", "maj7"), null, Am, true), "Em7")).not.toContain("subdominantToDominant");
  });
  it("führt auch in Dorisch zur Dur-Dominante", () => {
    const aDor: Key = { tonic: "A", scale: "dorian" };
    const s = suggestNext(ch("B", "m"), null, aDor, false);
    expect(kinds(s, "E")).toContain("subdominantToDominant");
    expect(tierOf(s, "E")).toBe("strong");
    expect(kinds(s, "Em")).not.toContain("subdominantToDominant");
    expect(kinds(suggestNext(ch("D"), null, aDor, false), "E")).toContain("subdominantToDominant");
    expect(tierOf(suggestNext(ch("D"), null, aDor, false), "E")).toBe("strong");
  });
});

describe("suggestNext – Dominantketten und Tonika-Ziele", () => {
  it("setzt Dominantketten stark fort", () => {
    const s = suggestNext(ch("E", "7"), null, C, true);
    expect(tierOf(s, "A7")).toBe("strong");
    expect(find(s, "A7")!.reasons[0]).toEqual({ kind: "dominantChain", target: "Dm" });
    expect(symbols(s.strong)[0]).toBe("Am7");
    expect(kinds(suggestNext(ch("A", "7"), null, C, true), "D7")[0]).toBe("dominantChain");
    // G7 erfüllt das Ziel von D7 schon: nur Dominantauflösung, keine zusätzliche Kette
    expect(kinds(suggestNext(ch("D", "7"), null, C, true), "G7")).not.toContain("dominantChain");
    expect(kinds(suggestNext(ch("D", "7"), null, C, true), "G7")[0]).toBe("dominantResolution");
    expect(kinds(suggestNext(ch("E"), null, C, false), "A")[0]).toBe("dominantChain");
  });
  it("wertet keine Kette ohne Auflösungsziel oder zur Tonika", () => {
    expect(kinds(suggestNext(ch("F", "maj7"), null, C, true), "B♭7")).not.toContain("dominantChain");
    expect(kinds(suggestNext(ch("G", "7"), null, C, true), "C7")).not.toContain("dominantChain");
    expect(kinds(suggestNext(ch("C", "7"), null, C, true), "F7")).not.toContain("dominantChain");
  });
  it("löst nicht auf eine Zwischendominante auf der Tonika auf", () => {
    const s = suggestNext(ch("G", "7"), null, C, true);
    expect(kinds(s, "C7")).not.toContain("dominantResolution");
    expect(tierOf(s, "C7")).not.toBe("strong");
    expect(kinds(suggestNext(ch("F"), null, C, false), "C7")).not.toContain("plagal");
    expect(kinds(suggestNext(ch("Bb", "7"), null, C, true), "C7")).not.toContain("backdoorResolution");
  });
  it("gibt den Quintfallketten-Bonus nur nach Zwischendominanten", () => {
    const bonus = (p: Chord) => find(suggestNext(ch("D", "m7"), p, C, true), "G7")!.reasons.some((r) => r.kind === "contextCadence");
    expect(bonus(ch("A", "7"))).toBe(true);
    expect(bonus(ch("C#", "dim7"))).toBe(false);
    expect(bonus(ch("Eb", "7"))).toBe(false);
  });
});

describe("suggestNext – Punkte", () => {
  it("zählt Treffer niedrigerer Stufen höchstens mit 10 Punkten", () => {
    // C7 → F7: Dominantauflösung (100) + Modal Interchange (25, gedeckelt auf 10)
    expect(find(suggestNext(ch("C", "7"), null, C, true), "F7")!.score).toBe(110);
    expect(find(suggestNext(ch("C", "7"), null, C, true), "Fmaj7")!.score).toBe(100);
    // Dm7 → G7: S → D (70) + Quintfall (75) in derselben Stufe + 2 gemeinsame Töne (42, gedeckelt auf 10)
    expect(find(suggestNext(ch("D", "m7"), null, C, true), "G7")!.score).toBe(155);
  });
});

describe("suggestNext – nicht-funktionale Skalen", () => {
  it("startet nur auf dem Grundton, auch wenn er vermindert oder übermäßig ist", () => {
    for (const scale of ["wholeTone", "locrian", "hirajoshi"]) {
      const s = suggestNext(null, null, { tonic: "C", scale }, false);
      expect(s.strong.map((x) => x.chord.root), scale).toEqual(["C"]);
      expect(s.soft, scale).toEqual([]);
      expect(s.strong[0].reasons[0], scale).toEqual({ kind: "startRoot" });
    }
    expect(symbols(suggestNext(null, null, { tonic: "C", scale: "locrian" }, false).strong)).toEqual(["C°"]);
  });
  it("nutzt auch in Lokrisch und Hirajoshi nur modusunabhängige Regeln", () => {
    for (const scale of ["locrian", "hirajoshi"]) {
      const s = suggestNext(ch("C", "m"), null, { tonic: "C", scale }, false);
      const used = all(s).flatMap((x) => x.reasons.map((r) => r.kind));
      expect(used.every((k) => ["commonTones", "fifthDown", "stepwise", "chromaticMediant"].includes(k)), scale).toBe(true);
    }
  });
});

describe("suggestNext – Negativfälle", () => {
  it("wendet starke Regeln nur auf passende Paare an", () => {
    expect(kinds(suggestNext(ch("G", "7"), null, C, true), "Dm7")).not.toContain("dominantResolution");
    expect(kinds(suggestNext(ch("Db", "7"), null, C, true), "Dm7")).not.toContain("tritoneSubResolution");
    expect(kinds(suggestNext(ch("F"), null, C, false), "Am")).not.toContain("deceptive");
    expect(kinds(suggestNext(ch("G", "sus4"), null, C, false), "C")).not.toContain("susResolution");
    expect(kinds(suggestNext(ch("D", "m"), null, C, false), "C")).not.toContain("plagal");
    expect(kinds(suggestNext(ch("C#", "dim7"), null, C, true), "Em7")).not.toContain("passingDimResolution");
    expect(kinds(suggestNext(ch("Bb"), null, C, false), "C")).not.toContain("backdoorResolution");
    expect(kinds(suggestNext(ch("E", "m"), null, C, false), "B°")).not.toContain("fifthDown");
    expect(kinds(suggestNext(ch("C"), null, C, false), "G")).not.toContain("subdominantToDominant");
  });
  it("wendet weiche und überraschende Regeln nur auf passende Paare an", () => {
    expect(kinds(suggestNext(ch("C"), null, C, false), "G")).not.toContain("stepwise");
    expect(kinds(suggestNext(ch("F"), null, C, false), "Dm")).not.toContain("leaveTonic");
    expect(kinds(suggestNext(ch("C"), null, C, false), "D")).not.toContain("chromaticMediant");
    expect(kinds(suggestNext(ch("C", "maj7"), null, C, true), "D♭7")).not.toContain("tritoneSubInstead");
    expect(kinds(suggestNext(ch("C", "maj7"), null, C, true), "D♯°7")).not.toContain("enterPassingDim");
  });
});

describe("suggestNext – „Überraschend“ an den Bezugsakkord gekoppelt", () => {
  it("behält nur verbundene geborgte Akkorde und Zwischendominanten zu Hauptnachfolgern", () => {
    const coupled = suggestNext(ch("C", "maj7"), null, C, true);
    const all = suggestNext(ch("C", "maj7"), null, C, true, { all: true });
    const s = symbols(coupled.surprising);
    expect(coupled.surprising.length).toBeLessThan(all.surprising.length);
    expect(s).toContain("Fm7"); // iv ersetzt den starken Nachfolger IV
    expect(s).toContain("A7"); // Ziel Dm7 ist Hauptnachfolger
    expect(s).not.toContain("Gm7"); // geborgt ohne Verbindung
    expect(s).not.toContain("E7"); // Ziel Am7 ist kein Hauptnachfolger
    expect(s).toContain("A♭maj7"); // Mediant bleibt immer
  });
  it("„alle zeigen“ liefert die vollständige Liste, starke und weiche bleiben gleich", () => {
    const coupled = suggestNext(ch("G", "7"), null, C, true);
    const all = suggestNext(ch("G", "7"), null, C, true, { all: true });
    expect(symbols(all.surprising)).toEqual(expect.arrayContaining(symbols(coupled.surprising)));
    expect(symbols(coupled.strong)).toEqual(symbols(all.strong));
    expect(symbols(coupled.soft)).toEqual(symbols(all.soft));
  });
  it("koppelt auch in Moll an die Hauptnachfolger", () => {
    const coupled = suggestNext(ch("A", "m7"), null, Am, true);
    const all = suggestNext(ch("A", "m7"), null, Am, true, { all: true });
    const s = symbols(coupled.surprising);
    expect(coupled.surprising.length).toBeLessThan(all.surprising.length);
    expect(s).toContain("Dmaj7"); // IV ersetzt den starken Nachfolger iv
    expect(s).toContain("A7"); // Ziel Dm7 ist Hauptnachfolger
    expect(s).toContain("C7"); // Ziel Fmaj7 ist Hauptnachfolger
    expect(s).not.toContain("D7"); // Ziel G7 ist kein Hauptnachfolger
    expect(s).not.toContain("Gmaj7"); // geborgt ohne Verbindung
  });
  it("ohne Bezugsakkord: Startvorschläge, Kopplung ändert nichts", () => {
    for (const key of [C, Am]) {
      const coupled = suggestNext(null, null, key, true);
      expect(coupled).toEqual(suggestNext(null, null, key, true, { all: true }));
      expect(coupled.surprising).toEqual([]);
      expect(coupled.strong.length).toBeGreaterThan(0);
    }
  });
});

