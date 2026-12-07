// Rauchtest für den Notensatz ohne Browser: ein minimales SVG-DOM und eine Mess-Leinwand mit groben Textmaßen.
// Prüft, dass VexFlow alle Takt-/Bogen-/Pausenfälle ohne Fehler setzt (Stimmen voll, Bögen über Zeilen),
// und die erzeugte Struktur (Akkordsymbole, Beschriftungen, Schlussstrich, viewBox). Das Aussehen prüft der Browser.
import { beforeAll, describe, expect, it } from "vitest";
import { leadsheetLayout, melodyLeadsheetLayout, staffChord, type LeadsheetLine } from "../notation";
import { METERS, type Meter } from "../meter";
import type { TimelineItem } from "../store/progression";
import { chordSymbol, makeChord, voiceChord, type Chord, type Key } from "../theory";
import type { VexFlowModule } from "./vexflow";
import type { LeadsheetLineSpec } from "./vexflowLeadsheet";

const M44 = { num: 4, den: 4 } as const;

class FakeNode {
  nodeName: string;
  children: FakeNode[] = [];
  attrs = new Map<string, string>();
  style: Record<string, string> & { removeProperty(name: string): void };
  textContent = "";
  constructor(tag: string) {
    this.nodeName = tag;
    const style: Record<string, string> = {};
    this.style = Object.assign(style, { removeProperty: (n: string) => void delete style[n] }) as FakeNode["style"];
  }
  setAttribute(k: string, v: unknown) { this.attrs.set(k, String(v)); }
  setAttributeNS(_ns: string | null, k: string, v: unknown) { this.setAttribute(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  appendChild(c: FakeNode) { this.children.push(c); return c; }
  append(...cs: FakeNode[]) { this.children.push(...cs); }
  removeChild(c: FakeNode) { this.children = this.children.filter((x) => x !== c); return c; }
  replaceChildren() { this.children = []; }
  get firstChild() { return this.children[0] ?? null; }
  all(): FakeNode[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  /** Nur „tag“ oder „.klasse“. */
  querySelectorAll(sel: string) {
    const match = sel.startsWith(".") ? (n: FakeNode) => (n.attrs.get("class") ?? "").split(" ").includes(sel.slice(1)) : (n: FakeNode) => n.nodeName === sel;
    return this.all().filter(match);
  }
  querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; }
}

let VF: VexFlowModule;
let draw: typeof import("./vexflowLeadsheet").drawLeadsheetLine;
let melodyRest: typeof import("./vexflowLeadsheet").melodyRest;
let HALF_TIE: number;

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.document = {
    createElementNS: (_ns: string, tag: string) => new FakeNode(tag),
    createElement: (tag: string) => new FakeNode(tag),
    getElementById: () => null,
  };
  VF = await import("vexflow/bravura");
  // Grobe Textmaße (Breite je Zeichen, feste Ober-/Unterlänge) – genügt für Layout ohne Ausnahmen.
  const measure = (text: string) => ({
    width: [...text].length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 3,
    fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 4, actualBoundingBoxLeft: 0, actualBoundingBoxRight: [...text].length * 7,
  });
  VF.Element.setTextMeasurementCanvas({ getContext: () => ({ font: "", measureText: measure }) } as unknown as HTMLCanvasElement);
  ({ drawLeadsheetLine: draw, HALF_TIE, melodyRest } = await import("./vexflowLeadsheet"));
});

const C: Key = { tonic: "C", scale: "major" };
const Eb: Key = { tonic: "Eb", scale: "major" };
const Dblues: Key = { tonic: "D", scale: "blues" };

function lines(
  chords: [Chord, number][], key: Key, notation: "slashes" | "voicings", analysis = true, changes: Record<number, Key> = {},
  meter: Meter = M44, meters: Record<number, Meter> = {},
) {
  const items: TimelineItem[] = chords.map(([chord, beats], i) => ({
    id: `i${i}`, chord, beats, ...(changes[i] ? { key: changes[i] } : {}), ...(meters[i] ? { meter: meters[i] } : {}),
  }));
  const layout = leadsheetLayout(items, meter, { barsPerLine: 4, key });
  const symbols = items.map((i) => chordSymbol(i.chord!));
  const staffs = (i: number, k: Key) => staffChord(voiceChord(items[i].chord!), k, items[i].chord!);
  const labels = analysis ? items.map(() => ["I", "Tonika"] as const) : null;
  const keyMarks = layout.keyMarks.map((k) => (k ? `→ ${k.tonic}` : null));
  return layout.lines.map((line: LeadsheetLine, li): { host: FakeNode; spec: LeadsheetLineSpec } => ({
    host: new FakeNode("div"),
    spec: {
      line, notation, symbols,
      staffs: notation === "voicings" ? staffs : null, labels, keyMarks,
    },
  }));
}

const texts = (host: FakeNode, cls: string) => host.all().filter((n) => n.attrs.get("class") === cls).map((n) => n.textContent);
const groups = (host: FakeNode, cls: string) => host.all().filter((n) => n.attrs.get("class") === `vf-${cls}`);

const PROGRESSION: [Chord, number][] = [
  [makeChord("D", "m7"), 4], [makeChord("G", "7", { extensions: ["13"] }), 4], [makeChord("C", "maj7"), 2],
  [makeChord("A", "7", { extensions: ["b9"] }), 2], [makeChord("D", "m7"), 3], [makeChord("G", "7"), 1],
  [makeChord("C", "maj7"), 7], [makeChord("F", "maj7", { octave: 3 }), 1], [makeChord("E", "7", { octave: 5 }), 6],
];

describe("drawLeadsheetLine", () => {
  for (const notation of ["slashes", "voicings"] as const) {
    for (const key of [C, Eb, Dblues]) {
      it(`${notation} in ${key.tonic} ${key.scale}: setzt alle Zeilen ohne Fehler`, () => {
        const ls = lines(PROGRESSION, key, notation);
        expect(ls.length).toBe(2); // 30 Schläge → 8 Takte
        for (const { host, spec } of ls) {
          expect(() => draw(VF, host as unknown as HTMLElement, spec)).not.toThrow();
          const svg = host.querySelector("svg")!;
          const [, , w, h] = svg.attrs.get("viewBox")!.split(" ").map(Number);
          expect(w).toBe(680);
          expect(h).toBeGreaterThan(40);
        }
        // Akkordsymbole: eines je Akkordstart (9 Akkorde)
        expect(ls.reduce((n, l) => n + groups(l.host, "chordsymbol").length, 0)).toBe(PROGRESSION.length);
        // Beschriftungen: Stufe + Kurzform je Akkord
        expect(ls.flatMap((l) => texts(l.host, "ls-roman"))).toHaveLength(PROGRESSION.length);
        expect(ls.flatMap((l) => texts(l.host, "ls-tag"))).toHaveLength(PROGRESSION.length);
      });
    }
  }

  it("ohne Analyse keine Beschriftungen", () => {
    const [l] = lines(PROGRESSION.slice(0, 2), C, "slashes", false);
    draw(VF, l.host as unknown as HTMLElement, l.spec);
    expect(texts(l.host, "ls-roman")).toEqual([]);
  });

  it("Voicings: je Ton ein Bogen, innerhalb der Zeile und als halbe Bögen über den Zeilenrand", () => {
    // Akkord über 18 Schläge: 4 Takte in Zeile 1 (Bogen bis zum Rand), Fortsetzung in Zeile 2 (Bogen ab Anfang)
    const ls = lines([[makeChord("C", "maj"), 18]], C, "voicings");
    for (const { host, spec } of ls) draw(VF, host as unknown as HTMLElement, spec);
    const ties = ls.map((l) => groups(l.host, "stavetie").length);
    // C-Dur in Oktave 4: drei Töne, nur Violinschlüssel
    // Zeile 1: 3 Bögen zwischen den Takten + 1 zum Rand, je Ton
    expect(ties[0]).toBe(4 * 3);
    // Zeile 2: nur der Bogen ab dem Zeilenanfang zur Halben (danach Pause)
    expect(ties[1]).toBe(1 * 3);
    // Halbe Bögen: nicht kürzer als HALF_TIE; unterer Ton nach unten, oberer nach oben (kein Fächer)
    const spans = (host: FakeNode) => groups(host, "stavetie").map((g) => {
      // „M x1 y1 Q cx cy, x2 y2 Q …“
      const [x1, y1, , cy, x2] = g.children[0].attrs.get("d")!.match(/-?[\d.]+/g)!.map(Number);
      return { x1, x2, bend: cy - y1 };
    });
    const lineEnd = spans(ls[0].host).slice(-3);
    const lineStart = spans(ls[1].host);
    for (const s of [...lineEnd, ...lineStart]) expect(s.x2 - s.x1).toBeGreaterThanOrEqual(HALF_TIE - 0.5);
    for (const half of [lineEnd, lineStart]) {
      expect(half[0].bend).toBeGreaterThan(0); // tiefster Ton: Bogen nach unten
      expect(half[2].bend).toBeLessThan(0); // höchster Ton: Bogen nach oben
    }
  });

  it("Akkordsymbole einer Zeile stehen auf einer gemeinsamen Grundlinie", () => {
    // G13 mit hoher Option ragt über die anderen Akkorde
    for (const notation of ["voicings", "slashes"] as const) {
      const [l] = lines(PROGRESSION.slice(0, 4), C, notation);
      draw(VF, l.host as unknown as HTMLElement, l.spec);
      const baselines = groups(l.host, "chordsymbol").map((g) => {
        const y = Number(g.querySelector("text")!.attrs.get("y"));
        const dy = Number(/translate\(0 (-?[\d.]+)\)/.exec(g.attrs.get("transform") ?? "")?.[1] ?? 0);
        return y + dy;
      });
      expect(baselines).toHaveLength(4);
      expect(new Set(baselines).size).toBe(1);
    }
  });

  it("Stufen-Zeile: gleicher Abstand zur untersten Notenlinie in beiden Modi", () => {
    // Akkorde ohne Töne unter dem Bass-System (Voicing im Violinschlüssel bzw. Schrägstriche)
    const gap = (notation: "slashes" | "voicings") => {
      const [l] = lines([[makeChord("C", "maj"), 4]], C, notation);
      draw(VF, l.host as unknown as HTMLElement, l.spec);
      const y = Number(l.host.all().find((n) => n.attrs.get("class") === "ls-roman")!.attrs.get("y"));
      // unterste Notenlinie: größte y-Koordinate der Notenlinien (waagrechte Pfade „M x y L x y“)
      const lineYs = l.host.all().filter((n) => n.nodeName === "path" && /^M[\d.]+ [\d.]+L[\d.]+ [\d.]+$/.test(n.attrs.get("d") ?? ""))
        .map((n) => Number(n.attrs.get("d")!.split(" ")[1].split("L")[0]));
      return y - Math.max(...lineYs);
    };
    expect(gap("voicings")).toBeCloseTo(gap("slashes"), 0);
    expect(gap("slashes")).toBeLessThan(26);
  });

  it("Voicings: punktierte Halbe mit Punkt, Bogen innerhalb des Takts", () => {
    // 3 + 1 Schläge: punktierte Halbe, Viertel; F über die Taktgrenze (Ganze + Halbe), dann C als Halbe
    const [l] = lines([[makeChord("G", "maj"), 3], [makeChord("C", "maj"), 1], [makeChord("F", "maj"), 6], [makeChord("C", "maj"), 2]], C, "voicings");
    draw(VF, l.host as unknown as HTMLElement, l.spec);
    // Augmentationspunkt (SMuFL U+E1E7) als Textzeichen; Voicing C-Dur Oktave 4 → nur Violinschlüssel → ein Punkt je Ton
    const dots = l.host.all().filter((n) => n.nodeName === "text" && n.textContent.includes("\uE1E7"));
    expect(dots).toHaveLength(3);
    expect(groups(l.host, "stavetie")).toHaveLength(3); // F über die Taktgrenze (Ganze + Halbe), je Ton ein Bogen
    expect(groups(l.host, "stem").length).toBeGreaterThan(0); // Voicings mit Hälsen
  });

  it("Schrägstriche: keine Bögen, Pausen füllen den letzten Takt", () => {
    const [l] = lines([[makeChord("C", "maj"), 3]], C, "slashes");
    draw(VF, l.host as unknown as HTMLElement, l.spec);
    expect(groups(l.host, "stavetie")).toHaveLength(0);
    expect(groups(l.host, "stavenote")).toHaveLength(4); // 3 Schrägstriche + Viertelpause
    // Schrägstrich-Notenkopf (SMuFL noteheadSlashVerticalEnds, U+E100)
    expect(l.host.all().filter((n) => n.nodeName === "text" && n.textContent.includes("\uE100"))).toHaveLength(3);
    expect(groups(l.host, "stem")).toHaveLength(0); // Schrägstriche ohne Hals
  });
});

describe("drawLeadsheetLine – Tonartwechsel", () => {
  const G: Key = { tonic: "G", scale: "major" };
  const Ab: Key = { tonic: "Ab", scale: "major" };
  const Am: Key = { tonic: "A", scale: "minor" };
  const draws = (ls: ReturnType<typeof lines>) => {
    for (const { host, spec } of ls) expect(() => draw(VF, host as unknown as HTMLElement, spec)).not.toThrow();
  };
  /** Zeichen der Vorzeichnungen (SMuFL: ♯ U+E262, ♭ U+E260, ♮ U+E261) – Noten tragen hier keine Vorzeichen. */
  const glyphs = (host: FakeNode, ch: string) => host.all().filter((n) => n.nodeName === "text" && n.textContent === ch).length;
  const SHARP = "\uE262";
  const FLAT = "\uE260";
  const NATURAL = "\uE261";
  const CHANGES: [Chord, number][] = [
    [makeChord("C", "maj"), 4], [makeChord("A", "m"), 2], [makeChord("D", "7"), 2], [makeChord("G", "maj"), 4],
    [makeChord("Eb", "maj"), 4], [makeChord("Ab", "maj"), 4], [makeChord("C", "maj"), 4],
  ];

  for (const notation of ["slashes", "voicings"] as const) {
    it(`${notation}: Wechsel mitten in der Zeile, mitten im Takt und am Zeilenanfang ohne Fehler, Hinweis über dem Akkord`, () => {
      // Takt 1 C; Takt 2 Am (2) + D7 mit Wechsel nach G (Schlag 3) → Vorzeichen erst in Takt 3; Takt 5 (Zeile 2) A♭
      // am Zeilenanfang; Takt 7 zurück nach C (Auflösungszeichen)
      const ls = lines(CHANGES, C, notation, true, { 2: G, 5: Ab, 6: C });
      draws(ls);
      expect(texts(ls[0].host, "ls-key")).toEqual(["→ G"]);
      expect(texts(ls[1].host, "ls-key")).toEqual(["→ Ab", "→ C"]);
      const staves = notation === "voicings" ? 2 : 1;
      // Zeile 1: G-Dur-Vorzeichnung in Takt 3 (ein ♯ je System); im Voicing-Modus trägt das F♯ von D7 (Takt 2, noch
      // C-Dur notiert) sein Vorzeichen an der Note. Zeile 2: A♭-Dur am Anfang (4 ♭), Rückkehr mit 4 ♮
      expect(glyphs(ls[0].host, SHARP)).toBe(staves + (notation === "voicings" ? 1 : 0));
      expect(glyphs(ls[1].host, FLAT)).toBe(4 * staves);
      expect(glyphs(ls[1].host, NATURAL)).toBe(4 * staves);
      // Hinweis über den Akkordsymbolen: innerhalb der viewBox
      const [, y] = ls[0].host.querySelector("svg")!.attrs.get("viewBox")!.split(" ").map(Number);
      const keyY = Number(ls[0].host.all().find((n) => n.attrs.get("class") === "ls-key")!.attrs.get("y"));
      expect(keyY).toBeGreaterThan(y);
    });
  }

  it("gleiche Vorzeichnung (C-Dur → A-Moll): kein Vorzeichenwechsel, aber Hinweis", () => {
    const ls = lines([[makeChord("C", "maj"), 4], [makeChord("A", "m"), 4]], C, "slashes", true, { 1: Am });
    draws(ls);
    expect(texts(ls[0].host, "ls-key")).toEqual(["→ A"]);
    expect(glyphs(ls[0].host, NATURAL) + glyphs(ls[0].host, SHARP) + glyphs(ls[0].host, FLAT)).toBe(0);
  });

  it("Doppelstrich am Ende des Takts vor dem Wechsel (gleiche Vorzeichnung: nur der Strich)", () => {
    // Taktstriche zeichnet VexFlow als Rechtecke: der Doppelstrich ist ein zusätzliches
    const rects = (changes: Record<number, Key>) => {
      const [l] = lines([[makeChord("C", "maj"), 4], [makeChord("A", "m"), 4], [makeChord("F", "maj"), 4]], C, "slashes", false, changes);
      draw(VF, l.host as unknown as HTMLElement, l.spec);
      return l.host.all().filter((n) => n.nodeName === "rect").length;
    };
    expect(rects({ 1: Am })).toBe(rects({}) + 1);
    expect(rects({ 1: Am, 2: C })).toBe(rects({}) + 2);
  });

  it("ohne Wechsel kein Hinweis", () => {
    const [l] = lines(PROGRESSION.slice(0, 2), C, "slashes");
    draw(VF, l.host as unknown as HTMLElement, l.spec);
    expect(texts(l.host, "ls-key")).toEqual([]);
  });
});

describe("Fuzz: Notensatz mit Takt- und Tonartwechseln", () => {
  it("zufällige Folgen setzen ohne Fehler (Stimmen voll in jeder Taktart, auch verkürzt)", async () => {
    const { Random } = await import("../generator/random");
    const { groupingsFor } = await import("../meter");
    const r = new Random(4242);
    const rnd = (n: number) => Math.floor(r.next() * n);
    const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
    const meters: Meter[] = METERS.flatMap((x) => (groupingsFor(x).length > 1 ? groupingsFor(x).map((groups) => ({ ...x, groups })) : [x]));
    const chords = [makeChord("C", "maj7"), makeChord("F#", "m7b5"), makeChord("Bb", "7", { extensions: ["13"] }), makeChord("E", "maj", { octave: 3 })];
    const keys: Key[] = [C, Eb, { tonic: "E", scale: "major" }, { tonic: "F#", scale: "minor" }];
    const errors: string[] = [];
    for (let n = 0; n < 60; n++) {
      const len = 1 + rnd(9);
      const seq: [Chord, number][] = Array.from({ length: len }, () => [pick(chords), (1 + rnd(14)) / 2]);
      const changes: Record<number, Key> = {};
      const meterChanges: Record<number, Meter> = {};
      for (let i = 1; i < len; i++) {
        if (rnd(4) === 0) changes[i] = pick(keys);
        if (rnd(3) === 0) meterChanges[i] = pick(meters);
      }
      for (const notation of ["slashes", "voicings"] as const) {
        for (const { host, spec } of lines(seq, C, notation, n % 2 === 0, changes, pick(meters), meterChanges)) {
          try {
            draw(VF, host as unknown as HTMLElement, spec);
          } catch (e) {
            errors.push(`${n} ${notation}: ${(e as Error).message}`);
          }
        }
      }
    }
    expect(errors.slice(0, 5)).toEqual([]);
  }, 60_000);
});

describe("signatureChange", () => {
  it("neue Vorzeichnung mit Auflösung der alten; ohne Änderung null", async () => {
    const { signatureChange } = await import("./vexflowLeadsheet");
    const bar = (key: Key, keyFrom: Key | null) => ({
      index: 1, startBeat: 4, length: 4, meter: M44, short: false, pulses: [0, 1, 2, 3], timeSig: null,
      events: [], final: false, key, keyFrom, doubleEnd: false,
    });
    expect(signatureChange(bar({ tonic: "G", scale: "major" }, C))).toEqual({ key: "G" });
    expect(signatureChange(bar(C, { tonic: "Ab", scale: "major" }))).toEqual({ key: "C", cancel: "Ab" });
    expect(signatureChange(bar({ tonic: "D", scale: "major" }, { tonic: "Bb", scale: "major" }))).toEqual({ key: "D", cancel: "Bb" });
    expect(signatureChange(bar({ tonic: "A", scale: "minor" }, C))).toBeNull();
    expect(signatureChange(bar(C, null))).toBeNull();
    // Skala ohne Vorzeichnung zählt wie C-Dur
    expect(signatureChange(bar(Dblues, { tonic: "E", scale: "major" }))).toEqual({ key: "C", cancel: "E" });
  });
});

describe("tieDirections", () => {
  it("untere Hälfte nach unten, obere nach oben, Einzelton und Mitte gegen den Hals", async () => {
    const { tieDirections } = await import("./vexflowLeadsheet");
    expect(tieDirections(1, 1)).toEqual([1]);
    expect(tieDirections(1, -1)).toEqual([-1]);
    expect(tieDirections(4, 1)).toEqual([1, 1, -1, -1]);
    expect(tieDirections(3, -1)).toEqual([1, -1, -1]);
    expect(tieDirections(3, 1)).toEqual([1, 1, -1]);
  });
});

describe("drawGrandStaff – Zuschnitt auf den Inhalt", () => {
  it("viewBox umfasst Akkordsymbol bis Bassschlüssel, nicht die volle Zeichenfläche", async () => {
    const { drawGrandStaff } = await import("./vexflow");
    const chord = makeChord("C", "maj7", { octave: 3 });
    const host = new FakeNode("div");
    drawGrandStaff(VF, host as unknown as HTMLElement, staffChord(voiceChord(chord), C, chord), "Cmaj7");
    const [, y, , h] = host.querySelector("svg")!.attrs.get("viewBox")!.split(" ").map(Number);
    // Systeme bei y = 170 … 330 (+ Akkordsymbol darüber); Zeichenfläche 520 hoch
    expect(y).toBeGreaterThan(100);
    expect(y + h).toBeLessThan(380);
  });
});

describe("drawLeadsheetLine – Taktarten", () => {
  const m = (num: number, den: 4 | 8, groups?: number[]): Meter => (groups ? { num, den, groups } : { num, den });
  const draws = (ls: ReturnType<typeof lines>) => {
    for (const { host, spec } of ls) expect(() => draw(VF, host as unknown as HTMLElement, spec)).not.toThrow();
  };
  const count = (ls: ReturnType<typeof lines>, cls: string) => ls.reduce((n, l) => n + groups(l.host, cls).length, 0);
  /** Unregelmäßige Längen in halben Vierteln (Synkopen, Bögen über Takt- und Zeilengrenzen). */
  const MIXED: [Chord, number][] = [
    [makeChord("D", "m7"), 2.5], [makeChord("G", "7"), 1.5], [makeChord("C", "maj7"), 3], [makeChord("A", "7"), 0.5],
    [makeChord("D", "m7"), 5], [makeChord("G", "7"), 1], [makeChord("C", "maj7"), 4.5], [makeChord("F", "maj7"), 2],
  ];

  for (const meter of METERS) {
    for (const notation of ["slashes", "voicings"] as const) {
      it(`${meter.num}/${meter.den} ${notation}: alle Zeilen ohne Fehler, eine Taktangabe je System`, () => {
        const ls = lines(MIXED, C, notation, true, {}, meter);
        draws(ls);
        expect(count(ls, "chordsymbol")).toBe(MIXED.length);
        expect(count(ls, "timesignature")).toBe(notation === "voicings" ? 2 : 1);
      });
    }
  }

  it("Wechsel und verkürzte Takte: Taktangaben am Anfang, am Wechsel, am verkürzten Takt (auch mitten in der Zeile)", () => {
    // 4/4 | 2/4 (verkürzt) | 7/8 | 7/8 ‖ 5/8 (verkürzt) | 6/8
    const chords: [Chord, number][] = [
      [makeChord("C", "maj"), 4], [makeChord("F", "maj"), 2], [makeChord("G", "maj"), 7], [makeChord("A", "m"), 2.5], [makeChord("C", "maj"), 3],
    ];
    for (const notation of ["slashes", "voicings"] as const) {
      const ls = lines(chords, C, notation, false, {}, M44, { 2: m(7, 8), 4: m(6, 8) });
      draws(ls);
      const staves = notation === "voicings" ? 2 : 1;
      const sigs = ls.flatMap((l) => l.spec.line.bars.map((b) => (b.timeSig ? `${b.timeSig.num}/${b.timeSig.den}` : null)));
      expect(sigs).toEqual(["4/4", "2/4", "7/8", null, "5/8", "6/8"]);
      expect(groups(ls[0].host, "timesignature")).toHaveLength(3 * staves);
      expect(groups(ls[1].host, "timesignature")).toHaveLength(2 * staves);
    }
  });

  it("7/8-Schrägstriche: Achtel mit Hals, gebalkt nach Gruppierung (2+2+3 bzw. 3+2+2)", () => {
    for (const groupsOf of [undefined, [3, 2, 2]]) {
      const [l] = lines([[makeChord("C", "maj"), 3.5], [makeChord("G", "maj"), 3.5]], C, "slashes", false, {}, m(7, 8, groupsOf));
      draw(VF, l.host as unknown as HTMLElement, l.spec);
      expect(groups(l.host, "beam")).toHaveLength(6); // drei Gruppen je Takt
      expect(groups(l.host, "stem")).toHaveLength(14); // jeder Achtel-Schrägstrich mit Hals
      expect(l.host.all().filter((n) => n.nodeName === "text" && n.textContent.includes("\uE100"))).toHaveLength(14);
    }
  });

  it("6/8-Schrägstriche: punktierte Viertel ohne Hals, ohne Balken", () => {
    const [l] = lines([[makeChord("C", "maj"), 3], [makeChord("G", "maj"), 1.5], [makeChord("F", "maj"), 1.5]], C, "slashes", false, {}, m(6, 8));
    draw(VF, l.host as unknown as HTMLElement, l.spec);
    expect(groups(l.host, "stem")).toHaveLength(0);
    expect(groups(l.host, "beam")).toHaveLength(0);
    expect(l.host.all().filter((n) => n.nodeName === "text" && n.textContent.includes("\uE1E7"))).toHaveLength(4); // vier Punkte
  });

  it("4/4 mit Akkord auf der halben Zählzeit: geteilter Schlag als gebalkte Achtel", () => {
    const [l] = lines([[makeChord("C", "maj"), 1.5], [makeChord("G", "maj"), 2.5]], C, "slashes", false);
    draw(VF, l.host as unknown as HTMLElement, l.spec);
    expect(groups(l.host, "beam")).toHaveLength(1);
    expect(groups(l.host, "stem")).toHaveLength(2);
    expect(count([l], "chordsymbol")).toBe(2);
  });

  it("Voicings in 6/8: Achtel gebalkt, punktierte Werte mit Punkt, Bögen über die Taktgrenze", () => {
    // C 0,5 + 0,5 + 0,5 (drei Achtel, eine Gruppe) | G 4,5 (punktierte Halbe ~ punktierte Viertel, Bogen über den Takt)
    const chords: [Chord, number][] = [
      [makeChord("C", "maj"), 0.5], [makeChord("D", "m"), 0.5], [makeChord("E", "m"), 0.5], [makeChord("G", "maj"), 4.5],
    ];
    const [l] = lines(chords, C, "voicings", false, {}, m(6, 8));
    draw(VF, l.host as unknown as HTMLElement, l.spec);
    expect(groups(l.host, "beam").length).toBeGreaterThanOrEqual(1);
    expect(groups(l.host, "stavetie").length).toBeGreaterThan(0);
  });
});

describe("drawLeadsheetLine – mit Melodie", () => {
  /** Zufällige, einstimmige Melodie auf dem 16tel-Raster (fester Seed). */
  function melodyFor(total: number, seed: number, low = false): { start: number; beats: number; pitch: number }[] {
    let a = seed;
    const r = () => ((a = (a * 1103515245 + 12345) >>> 0) / 4294967296);
    const out: { start: number; beats: number; pitch: number }[] = [];
    let t = 0;
    while (t < total) {
      const beats = [0.25, 0.5, 0.75, 1, 1.5, 2, 3][Math.floor(r() * 7)];
      if (r() < 0.8) out.push({ start: t, beats: Math.min(beats, total - t), pitch: (low ? 45 : 62) + Math.floor(r() * 17) });
      t += beats;
    }
    return out;
  }

  function melodyLines(chords: [Chord | null, number][], key: Key, meter: Meter, seed: number, low = false) {
    const items: TimelineItem[] = chords.map(([chord, beats], i) => ({ id: `i${i}`, chord, beats }));
    const total = items.reduce((s, i) => s + i.beats, 0);
    const layout = melodyLeadsheetLayout(items, melodyFor(total, seed, low), meter, { barsPerLine: 4, key });
    const symbols = items.map((i) => (i.chord ? chordSymbol(i.chord) : "N.C."));
    return {
      layout,
      lines: layout.lines.map((line): { host: FakeNode; spec: LeadsheetLineSpec } => ({
        host: new FakeNode("div"),
        spec: {
          line, notation: "melody", symbols, staffs: null, labels: items.map(() => ["I", "T"] as const), keyMarks: [],
          melody: layout.melody, clef8vb: layout.clef === "treble8vb",
        },
      })),
    };
  }

  const WITH_NC: [Chord | null, number][] = [...PROGRESSION.slice(0, 4), [null, 4], ...PROGRESSION.slice(4)];

  for (const meter of [M44, { num: 3, den: 4 }, { num: 6, den: 8 }, { num: 7, den: 8, groups: [2, 2, 3] }, { num: 12, den: 8 }] as Meter[]) {
    for (const key of [C, Eb]) {
      it(`${meter.num}/${meter.den} in ${key.tonic}: Stimmen voll, Symbole je Akkord und N.C., Stufen darunter`, () => {
        for (const seed of [1, 2, 3]) {
          const { lines: ls } = melodyLines(WITH_NC, key, meter, seed);
          for (const { host, spec } of ls) expect(() => draw(VF, host as unknown as HTMLElement, spec)).not.toThrow();
          expect(ls.reduce((n, l) => n + groups(l.host, "chordsymbol").length, 0)).toBe(WITH_NC.length);
          expect(ls.flatMap((l) => texts(l.host, "ls-roman"))).toHaveLength(WITH_NC.length);
        }
      });
    }
  }

  const ALL_METERS: Meter[] = [
    { num: 2, den: 4 }, { num: 3, den: 4 }, M44, { num: 5, den: 4 }, { num: 6, den: 4 }, { num: 7, den: 4 },
    { num: 5, den: 8, groups: [3, 2] }, { num: 6, den: 8 }, { num: 7, den: 8, groups: [2, 2, 3] }, { num: 9, den: 8 }, { num: 12, den: 8 },
  ];

  it("Ganztaktpause: ganze Pause an der 4. Linie (d/5), mittig, ohne Punkt, füllt den Takt in jeder Taktart", () => {
    for (const meter of ALL_METERS) {
      const len = (meter.num * 4) / meter.den;
      const items: TimelineItem[] = [{ id: "a", chord: makeChord("C", "maj"), beats: len }, { id: "b", chord: makeChord("G", "maj"), beats: len }];
      const layout = melodyLeadsheetLayout(items, [{ start: 0, beats: 1, pitch: 72 }], meter, { barsPerLine: 4, key: C });
      const part = layout.melody[1][0];
      expect(part.measureRest, `${meter.num}/${meter.den}`).toBe(true);
      const rest = melodyRest(VF, part);
      expect(rest.getKeys()).toEqual(["d/5"]);
      expect(rest.getDuration()).toBe("w");
      expect(rest.isRest()).toBe(true);
      expect(rest.isCenterAligned()).toBe(true);
      expect(rest.getModifiersByType(VF.Dot.CATEGORY)).toHaveLength(0);
      expect(rest.getTicks().value()).toBe((len * VF.VexFlow.RESOLUTION) / 4);
      // gewöhnliche Pausen bleiben auf der Mittellinie und linksbündig
      const q = melodyRest(VF, { ...part, duration: "qr", beats: 1, measureRest: undefined });
      expect(q.getKeys()).toEqual(["b/4"]);
      expect(q.isCenterAligned()).toBe(false);
      const host = new FakeNode("div");
      expect(() => draw(VF, host as unknown as HTMLElement, {
        line: layout.lines[0], notation: "melody", symbols: ["C", "G"], staffs: null, labels: null, melody: layout.melody, clef8vb: false,
      }), `${meter.num}/${meter.den}`).not.toThrow();
    }
  });

  it("Ganztaktpause steht in der Mitte des Takts (Zeichenmitte), an der 4. Linie von unten", () => {
    for (const meter of ALL_METERS) {
      const len = (meter.num * 4) / meter.den;
      const items: TimelineItem[] = [{ id: "a", chord: makeChord("C", "maj"), beats: len }, { id: "b", chord: makeChord("G", "maj"), beats: len }];
      const layout = melodyLeadsheetLayout(items, [{ start: 0, beats: 1, pitch: 72 }], meter, { barsPerLine: 4, key: C });
      const host = new FakeNode("div");
      draw(VF, host as unknown as HTMLElement, {
        line: layout.lines[0], notation: "melody", symbols: ["C", "G"], staffs: null, labels: null, melody: layout.melody, clef8vb: false,
      });
      // zweiter Takt: Notenlinien (Anfang/Ende) und das Pausenzeichen (Rahmen der Note)
      const lines = groups(host, "stave")[1].children.map((n) => n.attrs.get("d")!.match(/M([\d.]+) ([\d.]+)L([\d.]+)/)!.slice(1).map(Number));
      const [x0, , x1] = lines[0];
      const rect = groups(host, "stavenote").at(-1)!.children.find((n) => n.nodeName === "rect")!;
      const center = Number(rect.attrs.get("x")) + Number(rect.attrs.get("width")) / 2;
      expect(Math.abs(center - (x0 + x1) / 2), `${meter.num}/${meter.den}`).toBeLessThan(8);
      // hängt an der 4. Linie von unten (= 2. von oben)
      const glyph = groups(host, "stavenote").at(-1)!.all().find((n) => n.nodeName === "text")!;
      expect(Math.abs(Number(glyph.attrs.get("y")) - lines[1][1])).toBeLessThanOrEqual(1);
    }
  });

  it("Akkordsymbol über einer Ganztaktpause am Taktanfang wie über einer Note auf Zählzeit 1, Stufe und Hinweis mit", () => {
    const shiftX = (g: FakeNode) => Number(g.attrs.get("transform")?.match(/translate\(([-\d.]+)/)?.[1] ?? 0);
    for (const meter of ALL_METERS) {
      const len = (meter.num * 4) / meter.den;
      const items: TimelineItem[] = ["C", "G", "F"].map((r, i) => ({ id: `i${i}`, chord: makeChord(r, "maj"), beats: len }));
      // Takt 1 eine Note über den ganzen Takt, Takt 2 leer (Ganztaktpause), Takt 3 eine Note auf Zählzeit 1
      const notes = [{ start: 0, beats: len, pitch: 72 }, { start: 2 * len, beats: 1, pitch: 72 }];
      const layout = melodyLeadsheetLayout(items, notes, meter, { barsPerLine: 4, key: C });
      expect(layout.melody[1][0].measureRest).toBe(true);
      const host = new FakeNode("div");
      draw(VF, host as unknown as HTMLElement, {
        line: layout.lines[0], notation: "melody", symbols: ["C", "G", "F"], staffs: null,
        labels: [["I", "T"], ["V", "D"], ["IV", "S"]], keyMarks: [null, "→ G", "→ F"], melody: layout.melody, clef8vb: false,
      });
      const staveX = groups(host, "stave").map((g) => Number(g.children[0].attrs.get("d")!.match(/M([\d.]+)/)![1]));
      const sym = groups(host, "chordsymbol").map((g) => Number(g.all().find((n) => n.nodeName === "text")!.attrs.get("x")) + shiftX(g));
      const roman = host.all().filter((n) => n.attrs.get("class") === "ls-roman").map((n) => Number(n.attrs.get("x")));
      const keyX = host.all().filter((n) => n.attrs.get("class") === "ls-key").map((n) => Number(n.attrs.get("x")));
      const at = (xs: number[], bar: number) => xs[bar] - staveX[bar];
      const m = `${meter.num}/${meter.den}`;
      // Takt 2 (Ganztaktpause) wie Takt 3 (Note auf Zählzeit 1), nicht in der Taktmitte
      expect(Math.abs(at(sym, 1) - at(sym, 2)), m).toBeLessThan(2);
      expect(Math.abs(at(roman, 1) - at(roman, 2)), m).toBeLessThan(2);
      expect(Math.abs(keyX[0] - staveX[1] - (keyX[1] - staveX[2])), m).toBeLessThan(2);
      expect(at(sym, 1), m).toBeLessThan((staveX[2] - staveX[1]) / 3);
      // die Pause selbst bleibt in der Mitte des Takts
      const inBar2 = groups(host, "stavenote")
        .map((g) => Number(g.children.find((n) => n.nodeName === "rect")?.attrs.get("x")))
        .filter((x) => x > staveX[1] && x < staveX[2]);
      expect(inBar2, m).toHaveLength(1);
      expect(inBar2[0] - staveX[1], m).toBeGreaterThan((staveX[2] - staveX[1]) / 3);
    }
  });

  it("über den Zeilenrand gehaltener Ton: halber Bogen am Ende und am Anfang der nächsten Zeile", () => {
    const items: TimelineItem[] = [{ id: "a", chord: makeChord("C", "maj"), beats: 24 }];
    const layout = melodyLeadsheetLayout(items, [{ start: 14, beats: 4, pitch: 72 }], M44, { barsPerLine: 4, key: C });
    const ls = layout.lines.map((line) => {
      const host = new FakeNode("div");
      draw(VF, host as unknown as HTMLElement, {
        line, notation: "melody", symbols: ["C"], staffs: null, labels: null, melody: layout.melody, clef8vb: false,
      });
      return host;
    });
    // Zeile 1: Halbe (Takt 4) zum Rand; Zeile 2: vom Anfang zur Halben
    expect(groups(ls[0], "stavetie").length).toBe(1);
    expect(groups(ls[1], "stavetie").length).toBe(1);
  });

  it("tiefe Melodie: Violinschlüssel mit unterlegter 8", () => {
    const { lines: ls, layout } = melodyLines(PROGRESSION.slice(0, 4), C, M44, 5, true);
    expect(layout.clef).toBe("treble8vb");
    for (const { host, spec } of ls) expect(() => draw(VF, host as unknown as HTMLElement, spec)).not.toThrow();
    // SMuFL gClef8vb (U+E052) statt gClef (U+E050)
    const glyph = (host: FakeNode) => groups(host, "clef")[0].all().find((n) => n.nodeName === "text")!.textContent.codePointAt(0);
    expect(glyph(ls[0].host)).toBe(0xe052);
    const { lines: high } = melodyLines(PROGRESSION.slice(0, 4), C, M44, 5);
    draw(VF, high[0].host as unknown as HTMLElement, high[0].spec);
    expect(glyph(high[0].host)).toBe(0xe050);
  });
});
