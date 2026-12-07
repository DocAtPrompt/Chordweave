import { analyze } from "./analysis";
import { QUALITIES, chordSymbol, makeChord, type Chord, type Quality } from "./chords";
import { isMajorLike } from "./functions";
import { chroma, pcDistance, simpleName, simplifyDouble, transpose } from "./notes";
import { scaleNotes, type Key } from "./scales";

export type ReharmRule = "tritoneSub" | "insertIIV" | "modalInterchange" | "chromaticApproach" | "coltrane";

export interface ReharmInput {
  /** Gewählter Bereich der Timeline. */
  chords: Chord[];
  beats: number[];
  /** Akkord nach dem Bereich (Auflösungsziel des letzten Akkords), sonst null. */
  next: Chord | null;
  /**
   * Geltende Tonart je Akkord (Tonartwechsel im Bereich); fehlt sie bzw. ein Eintrag, gilt die Tonart
   * von `reharmonize`. Neue Akkorde (ii–V) stehen in der Tonart des Akkords, an dessen Stelle sie eingefügt werden.
   */
  keys?: Key[];
  /**
   * Länge des Annäherungsakkords am Ende jedes Akkords (Beats): die letzte Zählzeit der dort geltenden Taktart
   * (6/8: eine punktierte Viertel); fehlt sie bzw. ein Eintrag, ein Schlag.
   */
  approach?: number[];
}

export interface ReharmVariant {
  rule: ReharmRule;
  chords: Chord[];
  beats: number[];
  /** Pro Ergebnis-Akkord: neu oder geändert. */
  changed: boolean[];
  /** Ein Grund je Änderung (Text über i18n). */
  reasons: ReharmReason[];
}

/** Begründung einer Änderung; Notennamen in Schreibweise (Anzeige über `pretty`). */
export type ReharmReason =
  /** sub ersetzt original; gemeinsamer Tritonus aus Septime und Terz des Originals */
  | { kind: "tritoneSub"; sub: Chord; original: Chord; seventh: string; third: string }
  /** fehlendes Glied (ii oder V) ergänzt die Kadenz nach target */
  | { kind: "completeCadence"; added: Chord; target: Chord }
  | { kind: "iiV"; ii: Chord; v: Chord; target: Chord }
  /** chord statt original, aus der gleichnamigen Tonart (tonic) in mode */
  | { kind: "borrowed"; chord: Chord; original: Chord; tonic: string; mode: "major" | "minor" }
  | { kind: "chromaticApproach"; approach: Chord; target: Chord }
  /** Großterz-Zyklus tonic – flatSix – three – tonic */
  | { kind: "coltrane"; tonic: string; flatSix: string; three: string };

/** Alle Regeln in Anzeigereihenfolge (Name: i18n `reharm.rules.<rule>`). */
export const REHARM_ORDER: ReharmRule[] = ["tritoneSub", "insertIIV", "modalInterchange", "chromaticApproach", "coltrane"];

interface Piece {
  chord: Chord;
  beats: number;
  changed: boolean;
}

const sym = chordSymbol;
const isDominant7 = (c: Chord) => c.quality === "7";
/** Vermindert inkl. halbvermindert: kein Ziel für ii–V. */
const isDim = (c: Chord) => c.quality === "dim" || c.quality === "dim7" || c.quality === "m7b5";
const minorThird = (c: Chord) => QUALITIES[c.quality].minorThird;
const fresh = (root: string, quality: Quality) => makeChord(root, quality);
const fifthDown = (from: Chord, to: Chord) => pcDistance(from.root, to.root) === 5;
/** Chromatischer Grundton: transponiert und einfach geschrieben (E♭♭ → D, C♭ → B). */
const chromatic = (root: string, interval: string) => simpleName(transpose(root, interval));

/** Ziel des Akkords an Position i: der nächste im Bereich, beim letzten der Folgeakkord. */
function targetOf(input: ReharmInput, i: number): Chord | null {
  return input.chords[i + 1] ?? input.next;
}

/** Tonart des Akkords an Position i. */
function keyOf(input: ReharmInput, key: Key, i: number): Key {
  return input.keys?.[i] ?? key;
}

function pieces(input: ReharmInput): Piece[] {
  return input.chords.map((chord, i) => ({ chord, beats: input.beats[i], changed: false }));
}

function variant(rule: ReharmRule, list: Piece[], reasons: ReharmReason[]): ReharmVariant | null {
  if (!list.some((p) => p.changed) || !reasons.length) return null;
  return {
    rule,
    chords: list.map((p) => p.chord),
    beats: list.map((p) => p.beats),
    changed: list.map((p) => p.changed),
    reasons,
  };
}

/** Dominantseptakkorde mit Quintfall-Auflösung → Dominante einen Tritonus entfernt. */
function tritoneSub(input: ReharmInput): ReharmVariant | null {
  const reasons: ReharmReason[] = [];
  const list = pieces(input).map((p, i) => {
    const t = targetOf(input, i);
    if (!t || !isDominant7(p.chord) || !fifthDown(p.chord, t)) return p;
    const sub = { ...fresh(chromatic(p.chord.root, "5d"), "7"), extensions: [...p.chord.extensions] };
    const third = simplifyDouble(transpose(p.chord.root, "3M"));
    const seventh = simplifyDouble(transpose(p.chord.root, "7m"));
    reasons.push({ kind: "tritoneSub", sub, original: p.chord, seventh, third });
    return { chord: sub, beats: p.beats, changed: true };
  });
  return variant("tritoneSub", list, reasons);
}

/** ii und V eines Ziels (in Moll: ii halbvermindert), ohne Doppelvorzeichen bzw. leiterfremdes F♭/C♭/E♯/B♯. */
function iiV(target: Chord, key: Key): [Chord, Chord] {
  const name = (interval: string) => simpleName(transpose(target.root, interval), scaleNotes(key));
  return [fresh(name("2M"), minorThird(target) ? "m7b5" : "m7"), fresh(name("5P"), "7")];
}

/**
 * Vor jedem Ziel (nicht vermindert, keine Dominante – die bereitet selbst vor) wird der vorige Akkord geteilt:
 * erste Hälfte bleibt, dann ii und V. Ist der vorige Akkord schon ii oder V des Ziels, wird nur das fehlende
 * Glied eingesetzt (Hälfte/Hälfte) – außer das ii steht bereits davor.
 */
function insertIIV(input: ReharmInput, key: Key): ReharmVariant | null {
  const reasons: ReharmReason[] = [];
  const out: Piece[] = [];
  input.chords.forEach((chord, i) => {
    const beats = input.beats[i];
    const t = targetOf(input, i);
    if (!t || isDim(t) || isDominant7(t) || chroma(t.root) === chroma(chord.root)) {
      out.push({ chord, beats, changed: false });
      return;
    }
    const [ii, v] = iiV(t, keyOf(input, key, i));
    const isV = isDominant7(chord) && fifthDown(chord, t);
    const isII = chroma(chord.root) === chroma(ii.root) && minorThird(chord) && !isDominant7(chord);
    if (isV || isII) {
      const prev = input.chords[i - 1];
      const iiBefore = isV && !!prev && chroma(prev.root) === chroma(ii.root) && minorThird(prev);
      if (beats < 2 || iiBefore) return out.push({ chord, beats, changed: false });
      const first = Math.ceil(beats / 2);
      if (isV) out.push({ chord: ii, beats: first, changed: true }, { chord, beats: beats - first, changed: false });
      else out.push({ chord, beats: first, changed: false }, { chord: v, beats: beats - first, changed: true });
      reasons.push({ kind: "completeCadence", added: isV ? ii : v, target: t });
      return;
    }
    const keep = Math.ceil(beats / 2);
    const rest = beats - keep;
    if (rest < 2) return out.push({ chord, beats, changed: false });
    const iiBeats = Math.floor(rest / 2);
    out.push({ chord, beats: keep, changed: false }, { chord: ii, beats: iiBeats, changed: true }, { chord: v, beats: rest - iiBeats, changed: true });
    reasons.push({ kind: "iiV", ii, v, target: t });
  });
  return variant("insertIIV", out, reasons);
}

/** Austausch je Stufe (Halbtöne über der Tonika) für Dur- bzw. Moll-artige Tonarten: [Halbtöne neu, Qualität neu]. */
const INTERCHANGE_MAJOR: Record<number, (seventh: boolean) => [number, Quality]> = {
  5: (s) => [5, s ? "m7" : "m"],          // IV → iv
  2: (s) => [2, s ? "m7b5" : "dim"],      // ii → ii°/iiø
  9: (s) => [8, s ? "maj7" : "maj"],      // vi → ♭VI
  4: (s) => [3, s ? "maj7" : "maj"],      // iii → ♭III
};
const INTERCHANGE_MINOR: Record<number, (seventh: boolean) => [number, Quality]> = {
  5: (s) => [5, s ? "7" : "maj"],         // iv → IV
  7: (s) => [7, s ? "7" : "maj"],         // v → V
  2: (s) => [2, s ? "m7" : "m"],          // ii° → ii
};
const ROOT_BY_SEMIS: Record<number, string> = { 2: "2M", 3: "3m", 4: "3M", 5: "4P", 7: "5P", 8: "6m", 9: "6M" };

/** Leitereigene Akkorde → gleichstufige aus dem gleichnamigen Moll (bzw. in Moll aus Dur). */
function modalInterchange(input: ReharmInput, base: Key): ReharmVariant | null {
  const reasons: ReharmReason[] = [];
  const list = pieces(input).map((p, i) => {
    const key = keyOf(input, base, i);
    const table = isMajorLike(key) ? INTERCHANGE_MAJOR : INTERCHANGE_MINOR;
    const mode = isMajorLike(key) ? "minor" : "major";
    if (analyze(p.chord, key).category !== "diatonic") return p;
    const map = table[pcDistance(key.tonic, p.chord.root)];
    if (!map) return p;
    const seventh = !QUALITIES[p.chord.quality].isTriad;
    const [semis, quality] = map(seventh);
    const chord = fresh(simpleName(transpose(key.tonic, ROOT_BY_SEMIS[semis]), scaleNotes(key)), quality);
    if (chroma(chord.root) === chroma(p.chord.root) && chord.quality === p.chord.quality) return p;
    reasons.push({ kind: "borrowed", chord, original: p.chord, tonic: key.tonic, mode });
    return { chord, beats: p.beats, changed: true };
  });
  return variant("modalInterchange", list, reasons);
}

/**
 * Vor jedes Ziel ein Dominantseptakkord einen Halbton darüber, in der letzten Zählzeit des vorigen Akkords
 * (`input.approach`, sonst ein Schlag); der Akkord muss mindestens zwei solche Zählzeiten lang sein.
 */
function chromaticApproach(input: ReharmInput): ReharmVariant | null {
  const reasons: ReharmReason[] = [];
  const out: Piece[] = [];
  input.chords.forEach((chord, i) => {
    const beats = input.beats[i];
    const t = targetOf(input, i);
    const approach = t ? fresh(chromatic(t.root, "2m"), "7") : null;
    const len = input.approach?.[i] ?? 1;
    if (!t || !approach || !(len > 0) || beats < 2 * len || chroma(approach.root) === chroma(chord.root) || chroma(t.root) === chroma(chord.root)) {
      out.push({ chord, beats, changed: false });
      return;
    }
    out.push({ chord, beats: beats - len, changed: false }, { chord: approach, beats: len, changed: true });
    reasons.push({ kind: "chromaticApproach", approach, target: t });
  });
  return variant("chromaticApproach", out, reasons);
}

/**
 * Coltrane-Substitution: (ii)–V7–I im Bereich wird zu V7/♭VI – ♭VImaj7 – V7/III – IIImaj7 – V7 – Imaj7, je 2 Schläge
 * (Rest bei der Tonika). Das ii bleibt (2 Schläge) nur bei mindestens 14 Schlägen; unter 12 Schlägen entfällt die Regel.
 */
function coltrane(input: ReharmInput): ReharmVariant | null {
  const { chords, beats } = input;
  for (let vi = 0; vi < chords.length - 1; vi++) {
    const v = chords[vi];
    const t = chords[vi + 1];
    if (!isDominant7(v) || !fifthDown(v, t) || minorThird(t) || isDim(t) || isDominant7(t)) continue;
    const hasII = vi > 0 && chroma(chords[vi - 1].root) === chroma(transpose(t.root, "2M")) && minorThird(chords[vi - 1]);
    const from = hasII ? vi - 1 : vi;
    const total = beats.slice(from, vi + 2).reduce((s, b) => s + b, 0);
    const keepII = hasII && total >= 14;
    if (total < 12) continue;
    const tonic = t.root;
    // Großterz-Ziele passend zur einfach geschriebenen Dominante (F7 → B♭maj7 statt A♯maj7)
    const [sixDom, threeDom] = ["6m", "3M"].map((i) => chromatic(chromatic(tonic, i), "5P"));
    const flatSix = chromatic(sixDom, "4P");
    const three = chromatic(threeDom, "4P");
    // Die vorhandene Dominante bleibt samt Erweiterungen (G7♭9 bleibt G7♭9).
    const chain = [
      fresh(sixDom, "7"), fresh(flatSix, "maj7"),
      fresh(threeDom, "7"), fresh(three, "maj7"),
      v, fresh(tonic, "maj7"),
    ];
    const seq: Piece[] = [
      ...(keepII ? [{ chord: chords[vi - 1], beats: 2, changed: false }] : []),
      ...chain.map((chord) => ({ chord, beats: 2, changed: true })),
    ];
    seq[seq.length - 1].beats = total - 2 * (seq.length - 1);
    // V7 und Imaj7 der Ausgangstonart gelten als unverändert, wenn sie dem Original entsprechen.
    seq[seq.length - 2].changed = false;
    seq[seq.length - 1].changed = sym(seq[seq.length - 1].chord) !== sym(t);
    const before = pieces(input).slice(0, from);
    const after = pieces(input).slice(vi + 2);
    return variant("coltrane", [...before, ...seq, ...after], [{ kind: "coltrane", tonic, flatSix, three }]);
  }
  return null;
}

/**
 * Alle anwendbaren Reharmonisierungen des Bereichs; die Summe der Längen bleibt erhalten. key = Tonart des Bereichs
 * (mit Tonartwechseln darin: `input.keys` je Akkord).
 */
export function reharmonize(input: ReharmInput, key: Key): ReharmVariant[] {
  if (!input.chords.length || input.chords.length !== input.beats.length) return [];
  const all = [tritoneSub(input), insertIIV(input, key), modalInterchange(input, key), chromaticApproach(input), coltrane(input)];
  const original = input.chords.map(sym).join(" ") + "|" + input.beats.join(" ");
  return all.filter((v): v is ReharmVariant => !!v && v.chords.map(sym).join(" ") + "|" + v.beats.join(" ") !== original);
}

/** Eingabe mit N.C. (null) im Bereich. */
export interface ReharmSlotInput extends Omit<ReharmInput, "chords"> {
  chords: (Chord | null)[];
}

/** Variante über einen Bereich mit N.C.: die N.C. bleiben an ihrem Platz (Akkord null, unverändert). */
export interface ReharmSlotVariant extends Omit<ReharmVariant, "chords"> {
  chords: (Chord | null)[];
}

/**
 * Reharmonisierung eines Bereichs, der N.C. enthalten kann (N.C. bleiben N.C., keine Regel greift dort):
 * jede Regel wirkt in jedem Stück zwischen den N.C. für sich (Auflösungsziel am Stückende ist der Akkord danach – vor
 * einem N.C. keiner); eine Variante entsteht, wenn sie in mindestens einem Stück etwas ändert. Ohne N.C. genau
 * `reharmonize`.
 */
export function reharmonizeSlots(input: ReharmSlotInput, key: Key): ReharmSlotVariant[] {
  const { chords, beats } = input;
  if (!chords.length || chords.length !== beats.length) return [];
  if (chords.every((c) => c)) return reharmonize(input as ReharmInput, key);
  type Part = { nc: true; beats: number } | { nc: false; from: number; to: number; variants: ReharmVariant[] };
  const parts: Part[] = [];
  let i = 0;
  while (i < chords.length) {
    if (!chords[i]) {
      parts.push({ nc: true, beats: beats[i] });
      i++;
      continue;
    }
    let j = i;
    while (j < chords.length && chords[j]) j++;
    const next = j < chords.length ? null : input.next;
    const seg: ReharmInput = {
      chords: chords.slice(i, j) as Chord[], beats: beats.slice(i, j), next,
      ...(input.keys ? { keys: input.keys.slice(i, j) } : {}),
      ...(input.approach ? { approach: input.approach.slice(i, j) } : {}),
    };
    parts.push({ nc: false, from: i, to: j, variants: reharmonize(seg, key) });
    i = j;
  }
  const out: ReharmSlotVariant[] = [];
  for (const rule of REHARM_ORDER) {
    if (!parts.some((p) => !p.nc && p.variants.some((v) => v.rule === rule))) continue;
    const v: ReharmSlotVariant = { rule, chords: [], beats: [], changed: [], reasons: [] };
    for (const p of parts) {
      if (p.nc) {
        v.chords.push(null);
        v.beats.push(p.beats);
        v.changed.push(false);
        continue;
      }
      const own = p.variants.find((x) => x.rule === rule);
      if (own) {
        v.chords.push(...own.chords);
        v.beats.push(...own.beats);
        v.changed.push(...own.changed);
        v.reasons.push(...own.reasons);
      } else {
        v.chords.push(...(chords.slice(p.from, p.to) as Chord[]));
        v.beats.push(...beats.slice(p.from, p.to));
        v.changed.push(...chords.slice(p.from, p.to).map(() => false));
      }
    }
    out.push(v);
  }
  return out;
}
