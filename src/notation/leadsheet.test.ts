import { describe, expect, it } from "vitest";
import { analyze, makeChord, voiceChord, type Chord, type Key } from "../theory";
import type { TimelineItem } from "../store/progression";
import { leadsheetLayout } from "./layout";
import {
  analysisTag, leadsheetLabels, lineGeometry, lineStartsTied, symbolStrip, voiceBar,
} from "./leadsheet";
import { staffChord } from "./staff";

const M44 = { num: 4, den: 4 } as const;

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const Eb: Key = { tonic: "Eb", scale: "major" };

const item = (chord: Chord, beats = 4, i = 0): TimelineItem => ({ id: `i${i}`, chord, beats });
const seq = (...cs: [Chord, number][]) => cs.map(([c, b], i) => item(c, b, i));

describe("symbolStrip", () => {
  it("jedes Akkordsymbol einmal, Reihenfolge des ersten Auftretens", () => {
    const items = seq(
      [makeChord("D", "m7"), 4], [makeChord("G", "7"), 4], [makeChord("C", "maj7"), 4], [makeChord("D", "m7"), 4],
      [makeChord("G", "7"), 4],
    );
    expect(symbolStrip(items).map((e) => e.key)).toEqual(["D|m7||", "G|7||", "C|maj7||"]);
  });

  it("Voicing, Lage und Umkehrung zählen nicht – Optionen und Bass schon", () => {
    const items = seq(
      [makeChord("C", "maj"), 4],
      [makeChord("C", "maj", { inversion: 1, octave: 3, voicing: "drop2" }), 4],
      [makeChord("C", "maj", { bass: "G" }), 4],
      [makeChord("C", "7", { extensions: ["13"] }), 4],
      [makeChord("C", "7", { extensions: ["13", "9"] }), 4],
      [makeChord("C", "7", { extensions: ["9", "13"] }), 4],
    );
    expect(symbolStrip(items).map((e) => e.key)).toEqual(["C|maj||", "C|maj||G", "C|7|13|", "C|7|9,13|"]);
  });

  it("eigene Töne: der erkannte Akkord", () => {
    // C-Dur-Eintrag mit eigenen Tönen A C E → erkannt als Am
    const custom = makeChord("C", "maj", { customNotes: [57, 60, 64] });
    const strip = symbolStrip(seq([custom, 4], [makeChord("A", "m"), 4]));
    expect(strip).toHaveLength(1);
    expect(strip[0].chord.root).toBe("A");
  });

  it("leere Folge: leere Leiste", () => {
    expect(symbolStrip([])).toEqual([]);
  });
});

describe("analysisTag und leadsheetLabels", () => {
  it("leitereigen: Funktion", () => {
    expect(analysisTag(analyze(makeChord("D", "m7"), C))).toBe("S");
    expect(analysisTag(analyze(makeChord("G", "7"), C))).toBe("D");
    expect(analysisTag(analyze(makeChord("C", "maj7"), C))).toBe("T");
  });

  it("Dominante aus harmonisch Moll: Funktion", () => {
    expect(analysisTag(analyze(makeChord("E", "7"), Am))).toBe("D");
  });

  it("sonst die Art des Akkords", () => {
    expect(analysisTag(analyze(makeChord("A", "7"), C))).toBe("secondary");
    expect(analysisTag(analyze(makeChord("Db", "7"), C))).toBe("tritoneSub");
    expect(analysisTag(analyze(makeChord("F", "m"), C))).toBe("borrowed");
  });

  it("Stufe und Kurzform je Akkord", () => {
    const labels = leadsheetLabels(seq([makeChord("D", "m7"), 4], [makeChord("A", "7"), 4]), C);
    expect(labels).toEqual([
      { roman: "ii7", tag: "S" },
      { roman: analyze(makeChord("A", "7"), C).roman, tag: "secondary" },
    ]);
  });
});

describe("voiceBar", () => {
  const staffsOf = (items: TimelineItem[]) => (i: number, key: Key) => staffChord(voiceChord(items[i].chord!), key, items[i].chord!);
  const accs = (s: ReturnType<typeof voiceBar>) =>
    s.flatMap((e) => e.parts.map((p) => (p.staff ? [...p.staff.bass, ...p.staff.treble].map((n) => n.keyAccidental ?? "-").join("") : "R")));

  it("Vorzeichen gelten bis zum Taktende, das Auflösungszeichen hebt sie auf", () => {
    // E-Dur, dann C-Dur → G♯ … G: das G braucht ein Auflösungszeichen.
    const items = seq([makeChord("E", "maj"), 2], [makeChord("C", "maj"), 2]);
    const [bar] = leadsheetLayout(items, M44, { key: C }).lines[0].bars;
    const voiced = voiceBar(bar, staffsOf(items));
    expect(voiced.map((e) => e.parts.length)).toEqual([1, 1]);
    const e = voiced[0].parts[0].staff!;
    expect([...e.bass, ...e.treble].find((n) => n.letter === "G")!.keyAccidental).toBe("#");
    const c = voiced[1].parts[0].staff!;
    expect([...c.bass, ...c.treble].find((n) => n.letter === "G")!.keyAccidental).toBe("n");
  });

  it("Vorzeichen relativ zur Vorzeichnung: B♭ in Es-Dur ohne Vorzeichen", () => {
    const items = seq([makeChord("Bb", "7"), 4]);
    const [bar] = leadsheetLayout(items, M44, { key: Eb }).lines[0].bars;
    expect(accs(voiceBar(bar, staffsOf(items)))).toEqual(["----"]);
  });

  it("übergebundene Notenwerte: kein Vorzeichen, tiedIn gesetzt", () => {
    // 3 Schläge ab Schlag 2 → Viertel + Halbe (übergebunden), dann Fortsetzung im nächsten Takt
    const items = seq([makeChord("C", "maj"), 1], [makeChord("E", "maj"), 7]);
    const [b1, b2] = leadsheetLayout(items, M44, { key: C }).lines[0].bars;
    const v1 = voiceBar(b1, staffsOf(items));
    expect(v1[1].parts.map((p) => p.tiedIn)).toEqual([false, true]);
    expect(accs(v1)).toEqual(["---", "-#-", "---"]);
    const v2 = voiceBar(b2, staffsOf(items));
    expect(v2[0].parts.map((p) => p.tiedIn)).toEqual([true]);
    expect(accs(v2)).toEqual(["---"]);
  });

  it("Pausen am Ende: ohne Akkord", () => {
    const items = seq([makeChord("C", "maj"), 3]);
    const [bar] = leadsheetLayout(items, M44, { key: C }).lines[0].bars;
    const v = voiceBar(bar, staffsOf(items));
    expect(v[1].event.kind).toBe("rest");
    expect(v[1].parts.map((p) => [p.part.duration, p.staff, p.tiedIn])).toEqual([["qr", null, false]]);
  });
});

describe("voiceBar – Tonartwechsel", () => {
  const G: Key = { tonic: "G", scale: "major" };
  const staffsOf = (items: TimelineItem[]) => (i: number, key: Key) => staffChord(voiceChord(items[i].chord!), key, items[i].chord!);
  const fNote = (v: ReturnType<typeof voiceBar>, e: number) => {
    const st = v[e].parts[0].staff!;
    return [...st.bass, ...st.treble].find((n) => n.letter === "F")!;
  };

  it("Taktvorzeichen nach der notierten Tonart: im Wechseltakt mitten im Takt noch die alte, danach die neue", () => {
    // C-Dur, D-Dur-Akkord (F♯) ab Schlag 3 mit Wechsel nach G-Dur; Takt 2 D-Dur in G
    const items: TimelineItem[] = [
      { id: "a", chord: makeChord("C", "maj"), beats: 2 },
      { id: "b", chord: makeChord("D", "maj"), beats: 2, key: G },
      { id: "c", chord: makeChord("D", "maj"), beats: 4 },
    ];
    const [b1, b2] = leadsheetLayout(items, M44, { key: C }).lines[0].bars;
    expect(fNote(voiceBar(b1, staffsOf(items)), 1).keyAccidental).toBe("#"); // C-Dur notiert → ♯ an der Note
    expect(fNote(voiceBar(b2, staffsOf(items)), 0).keyAccidental).toBeNull(); // G-Dur notiert → Vorzeichnung
  });

  it("Schreibweise der eigenen Töne nach der notierten Tonart", () => {
    // Cluster C C♯/D♭ D♯/E♭ (kein erkannter Akkord): Töne außerhalb des Akkords nach der Tonart des Takts
    const custom = makeChord("C", "maj", { customNotes: [60, 61, 63] });
    const items: TimelineItem[] = [
      { id: "a", chord: custom, beats: 4 },
      { id: "b", chord: custom, beats: 4, key: { tonic: "Eb", scale: "major" } },
    ];
    const l = leadsheetLayout(items, M44, { key: { tonic: "E", scale: "major" } });
    const [b1, b2] = l.lines[0].bars;
    const names = (v: ReturnType<typeof voiceBar>) => {
      const st = v[0].parts[0].staff!;
      return [...st.bass, ...st.treble].map((n) => n.name);
    };
    const n1 = names(voiceBar(b1, staffsOf(items)));
    const n2 = names(voiceBar(b2, staffsOf(items)));
    expect(n1).toContain("D#");
    expect(n2).toContain("Eb");
  });
});

describe("leadsheetLabels – Tonartwechsel", () => {
  it("Stufe und Funktion je Akkord in seiner geltenden Tonart", () => {
    const G: Key = { tonic: "G", scale: "major" };
    const items: TimelineItem[] = [
      { id: "a", chord: makeChord("A", "m7"), beats: 4 },
      { id: "b", chord: makeChord("A", "m7"), beats: 4, key: G },
      { id: "c", chord: makeChord("D", "7"), beats: 4 },
    ];
    expect(leadsheetLabels(items, C)).toEqual([
      { roman: "vi7", tag: "T" },
      { roman: "ii7", tag: "S" },
      { roman: "V7", tag: "D" },
    ]);
  });
});

describe("lineStartsTied", () => {
  it("Zeile beginnt mit Fortsetzung eines Akkords aus der Vorzeile", () => {
    const items = seq([makeChord("C", "maj"), 16], [makeChord("G", "maj"), 8]);
    const lines = leadsheetLayout(items, M44).lines;
    expect(lines.map(lineStartsTied)).toEqual([false, false]);
    const tied = leadsheetLayout(seq([makeChord("C", "maj"), 20]), M44).lines;
    expect(tied.map(lineStartsTied)).toEqual([false, true]);
  });
});

describe("lineGeometry", () => {
  it("gleich breite Takte, der erste um Schlüssel/Vorzeichnung breiter", () => {
    expect(lineGeometry(4, 4, 10, 680, 80)).toEqual([
      { x: 10, width: 230 }, { x: 240, width: 150 }, { x: 390, width: 150 }, { x: 540, width: 150 },
    ]);
  });
  it("kürzere letzte Zeile behält die Taktbreite", () => {
    expect(lineGeometry(2, 4, 0, 680, 80)).toEqual([{ x: 0, width: 230 }, { x: 230, width: 150 }]);
  });
  it("Zusatzbreite je Takt (Vorzeichenwechsel mitten in der Zeile)", () => {
    expect(lineGeometry(4, 4, 10, 680, [80, 0, 40, 0])).toEqual([
      { x: 10, width: 220 }, { x: 230, width: 140 }, { x: 370, width: 180 }, { x: 550, width: 140 },
    ]);
  });
  it("Taktbreite nach Länge: proportional, mindestens wie ein Viertel", () => {
    // 4 + 2 + 4 + 2 Viertel auf 600 px ohne Zusatzbreite → 50 px je Viertel
    expect(lineGeometry(4, 4, 0, 600, 0, [4, 2, 4, 2])).toEqual([
      { x: 0, width: 200 }, { x: 200, width: 100 }, { x: 300, width: 200 }, { x: 500, width: 100 },
    ]);
    // verkürzter Takt von ½ Viertel zählt wie ein Viertel
    const boxes = lineGeometry(2, 2, 0, 500, 0, [4, 0.5]);
    expect(boxes.map((b) => b.width)).toEqual([400, 100]);
    // gleiche Längen: wie ohne Längen
    expect(lineGeometry(4, 4, 10, 680, 80, [3.5, 3.5, 3.5, 3.5])).toEqual(lineGeometry(4, 4, 10, 680, 80));
  });
  it("kürzere letzte Zeile mit Längen: Maßstab wie eine volle Zeile aus Takten derselben mittleren Länge", () => {
    expect(lineGeometry(2, 4, 0, 600, 0, [3, 3]).map((b) => b.width)).toEqual([150, 150]);
    expect(lineGeometry(2, 4, 0, 600, 0, [6, 2]).map((b) => b.width)).toEqual([225, 75]);
  });
});
