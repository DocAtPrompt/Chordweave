import { describe, expect, it } from "vitest";
import { chordSymbol, makeChord, type Chord } from "../../theory/chords";
import type { Key } from "../../theory/scales";
import { suggestNext, type Reason, type Suggestions } from "../../theory/suggest";
import { makeFmt } from "../fmt";
import { reasonText } from "./reason";

const C: Key = { tonic: "C", scale: "major" };
const ch = (root: string, q: Chord["quality"] = "maj") => makeChord(root, q);
const find = (s: Suggestions, symbol: string) => [...s.strong, ...s.soft, ...s.surprising].find((x) => chordSymbol(x.chord) === symbol);
const de = (r: Reason) => reasonText(makeFmt("de"), r);
const en = (r: Reason) => reasonText(makeFmt("en"), r);

describe("reasonText", () => {
  it("Texte aus echten Vorschlägen", () => {
    expect(de(find(suggestNext(ch("G", "7"), null, C, true), "Cmaj7")!.reasons[0])).toBe("Dominantauflösung nach Cmaj7, Leitton B→C");
    expect(de(find(suggestNext(ch("C"), null, C, false), "Fm")!.reasons[0])).toBe("Modal Interchange aus Moll (Äolisch)");
    expect(de(suggestNext(null, null, C, true).strong[0].reasons[0])).toBe("Start auf der Tonika");
    expect(de(find(suggestNext(ch("E", "7"), null, C, true), "A7")!.reasons[0])).toBe("Dominantkette: löst als Dominante weiter nach Dm auf");
    expect(de({ kind: "startRoot" })).toBe("Start auf dem Grundton");
  });

  it("alle Arten auf Deutsch", () => {
    const cases: [Reason, string][] = [
      [{ kind: "dominantResolution", target: "C" }, "Dominantauflösung nach C"],
      [{ kind: "tritoneSubResolution", target: "C" }, "Tritonus-Substitut löst halbtonabwärts nach C auf"],
      [{ kind: "passingDimResolution", target: "Dm" }, "Verminderter Durchgang löst halbtonaufwärts nach Dm auf"],
      [{ kind: "backdoorResolution" }, "Backdoor-Dominante löst zur Tonika auf"],
      [{ kind: "deceptive" }, "Trugschluss statt Tonika"],
      [{ kind: "susResolution" }, "Vorhalt löst sich auf (4→3)"],
      [{ kind: "fifthDown" }, "Quintfall"],
      [{ kind: "subdominantToDominant" }, "Subdominante → Dominante"],
      [{ kind: "plagal" }, "Plagale Kadenz (Subdominante → Tonika)"],
      [{ kind: "commonTones", count: 2 }, "2 gemeinsame Töne"],
      [{ kind: "stepwise" }, "Stufenweise Fortschreitung"],
      [{ kind: "leaveTonic" }, "Tonika → Subdominante"],
      [{ kind: "chromaticMediant" }, "Chromatischer Mediant (Terzverwandtschaft)"],
      [{ kind: "tritoneSubInstead" }, "Tritonus-Substitut statt der Dominante"],
      [{ kind: "backdoor" }, "Backdoor-Dominante (♭VII7)"],
      [{ kind: "secondaryDominant", target: "Dm" }, "Zwischendominante zu Dm"],
      [{ kind: "enterPassingDim", target: "Dm" }, "Verminderter Durchgang nach Dm"],
      [{ kind: "contextCadence", pattern: "iiVI" }, "Vervollständigt ii–V–I"],
      [{ kind: "contextCadence", pattern: "ivMinorPlagal" }, "Vervollständigt IV–iv–I"],
      [{ kind: "contextCadence", pattern: "fifthChain" }, "Vervollständigt Quintfallkette"],
      [{ kind: "start", func: "S" }, "Start auf der Subdominante"],
    ];
    for (const [r, text] of cases) expect(de(r)).toBe(text);
  });

  it("Englisch", () => {
    expect(en({ kind: "dominantResolution", target: "Cmaj7", leadingTone: { from: "B", to: "C" } })).toBe(
      "Dominant resolution to Cmaj7, leading tone B→C",
    );
    expect(en({ kind: "deceptive" })).toBe("Deceptive cadence instead of the tonic");
    expect(en({ kind: "susResolution" })).toBe("Suspension resolves (4→3)");
    expect(en({ kind: "fifthDown" })).toBe("Falling fifth");
    expect(en({ kind: "commonTones", count: 3 })).toBe("3 common tones");
    expect(en({ kind: "stepwise" })).toBe("Stepwise motion");
    expect(en({ kind: "borrowed", source: "dorian" })).toBe("Modal interchange from Dorian");
    expect(en({ kind: "borrowed", source: "minor" })).toBe("Modal interchange from minor (Aeolian)");
    expect(en({ kind: "tritoneSubInstead" })).toBe("Tritone substitution instead of the dominant");
    expect(en({ kind: "backdoor" })).toBe("Backdoor dominant (♭VII7)");
    expect(en({ kind: "secondaryDominant", target: "Dm" })).toBe("Secondary dominant to Dm");
    expect(en({ kind: "contextCadence", pattern: "iiVI" })).toBe("Completes the ii–V–I");
    expect(en({ kind: "contextCadence", pattern: "fifthChain" })).toBe("Completes the circle-of-fifths chain");
    expect(en({ kind: "start", func: "T" })).toBe("Start on the tonic");
  });
});
