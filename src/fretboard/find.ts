import { chordIntervals, chordKey, sortExtensions, type Chord, type Extension, type Quality } from "../theory/chords";
import { chroma, semitones } from "../theory/notes";
import { buildGrip, gripNotes, MAX_STRETCH, MIN_STRINGS, type Grip } from "./grip";
import type { Instrument } from "./instruments";

export interface GripResult {
  /** Höchstens 12 Griffe, bester zuerst. Leer = kein spielbarer Griff. */
  readonly grips: readonly Grip[];
  /** Beim Rückfall weggelassene Optionen (sortiert); leer, wenn der volle Akkord greifbar ist. */
  readonly omitted: readonly Extension[];
  /** Slash-Bass nicht berücksichtigt (Instrument ohne Bass-Zwang, z. B. Ukulele). */
  readonly noBass: boolean;
}

export const MAX_GRIPS = 12;

/** Reihenfolge beim Rückfall: natürliche Optionen von oben, alterierte zuletzt. */
const OMIT_ORDER: Extension[] = ["13", "11", "9", "#13", "b13", "#11", "#9", "b9"];

/**
 * Bewertung (Kosten, kleiner = besser): Summe Gewicht × Merkmal (`gripFeatures`). Abgestimmt an den
 * Standardgriffen der Tests und der Regressionsliste üblicher Griffe (`canon.test.ts`, 154/168 auf Platz 1). Jedes
 * Gewicht lässt sich einzeln um ±25 % ändern, ohne dass ein Standardgriff der Tests Platz 1 verliert (Ausnahme wie
 * bisher: position −25 % → Bm 799777 gleichauf mit x24432).
 */
export const WEIGHTS: Readonly<Record<string, number>> = {
  stretch: 1.5, // je Bund Abstand zwischen tiefstem und höchstem gegriffenen Bund
  finger: 2, // je Finger (Barré = ein Finger)
  barre: 2.25,
  wide: 4.75, // Gitarre: Spannweite über volle 4 Bünde (max − min = 3)
  position: 1.2, // Gitarre: je Bund, den der tiefste gegriffene Bund über dem 1. liegt
  positionU: 2.25, // dasselbe auf der Ukulele
  innerMute: 12, // je stumme Saite zwischen klingenden
  bassMute: 3, // Gitarre: stumme Saite direkt über dem gegriffenen Bass (Bassfinger dämpft mit, Drop-3-Formen)
  edgeHigh: 1.75, // Gitarre: je stumme hohe Randsaite (tiefe Randsaiten frei: Bass auf A/D-Saite)
  edgeU: 7.5, // Ukulele: je stumme Randsaite (alle Saiten sollen klingen)
  lowInterval: 8, // Terz oder Sekunde zwischen den beiden tiefsten Tönen unter der Lagengrenze (klingt dumpf)
  complete: -4.75, // Gitarre: alle Akkordtöne inkl. optionaler Quinte (ab 5 Tonklassen ohne Quinte)
  noFifth: 4.25, // Quinte fehlt bei sus/6 (Klang mehrdeutig)
  fewStrings: 6, // Gitarre: je klingende Saite unter 4
  unison: 1.25, // je Ton, der in gleicher Höhe doppelt erklingt
  open: -1.75, // je leere Saite, nur in der ersten Lage (OPEN_MAX)
  enclosedOpen: 3, // je leere Saite zwischen zwei gegriffenen Nachbarsaiten, ab zwei solchen (Finger müssen abwinkeln)
  hybrid: 3.75, // eingeschlossene leere Saite in einem Griff mit 4 Fingern ohne Barré (statt Barré-Form)
  string: -1, // je klingende Saite
  allStrings: -1.5, // alle Saiten klingen
  rootDoubled: -1, // Grundton in mindestens zwei Oktavlagen
  fourFingers: 0.5, // alle vier Finger ohne Barré
  barreBass: 3.25, // Gitarre: je gegriffener Ton bassseitig neben dem Barré (höherer Bund, „C-Form“-Barré)
  completeU: -1, // Ukulele: dasselbe
  openHigh: 2.5, // je leere Saite in einem Griff jenseits der ersten Lage (höchster Bund > OPEN_MAX)
};

/** Leersaiten-Bonus nur in der ersten Lage: höchster Bund ≤ 4 (Gitarre) bzw. ≤ 3 (Ukulele). */
const OPEN_MAX: Readonly<Record<Instrument["id"], number>> = { guitar: 4, ukulele: 3 };

/**
 * Qualitäten, deren Quinte den Klang trägt (ohne sie mehrdeutig: Csus4 ohne G = Quarte, C6 ohne G = Am/C); 6/m6
 * nur ohne Bass-Zwang (auf der Gitarre legt der Grundton im Bass den Akkord fest).
 */
const FIFTH_QUALITIES: readonly Quality[] = ["sus2", "sus4", "7sus4", "6", "m6"];

/**
 * Tiefste Lage, ab der ein enges Intervall zwischen den beiden tiefsten Tönen noch klar klingt (Low Interval
 * Limit): Halbtöne → tiefster unterer Ton (MIDI). Sekunden ab E♭3, kleine Terz ab C3 (übliche Tabellenwerte),
 * große Terz auf G2 gelockert (G2–H2 im G-Dur-Griff ist üblich, F2–A2 nicht), Tritonus ab A2 (sonst gewinnen
 * Barré-Griffe wie 343363 für Gm7♭5). Quarte: LOW_FOURTH; Quinte und weiter: keine Grenze.
 */
const LOW_LIMIT: Readonly<Record<number, number>> = { 1: 51, 2: 51, 3: 48, 4: 43, 6: 45 };
/** Gitarre ohne Slash-Bass: Quarte über dem Grundton (sus4) zuunterst erst ab B♭2 (Esus4 022200 statt 002200). */
const LOW_FOURTH = 46;

interface Req {
  allowed: number; // Bitmaske der erlaubten Tonklassen
  required: number; // Bitmaske der Pflicht-Tonklassen
  bass: number | null; // Tonklasse des tiefsten Tons (nur mit Bass-Zwang)
  root: number;
  fifth: number; // Bitmaske der Quinte, wenn sie den Klang trägt (FIFTH_QUALITIES), sonst 0
  full: number; // Bitmaske für „vollständig“: alle Akkordtöne, ab 5 Tonklassen ohne reine Quinte
}

const bit = (pc: number) => 1 << pc;

function popcount(x: number): number {
  let n = 0;
  for (; x; x &= x - 1) n++;
  return n;
}

/** Anforderungen an einen Griff (erlaubte Töne, Pflichttöne, Bass) für einen Akkord ohne die Optionen in `omit`. */
function requirements(chord: Chord, inst: Instrument, omit: readonly Extension[]): Req {
  const root = chroma(chord.root);
  const kept: Chord = { ...chord, extensions: chord.extensions.filter((e) => !omit.includes(e)) };
  const intervals = chordIntervals(kept);
  let chordMask = 0;
  for (const i of intervals) chordMask |= bit((root + semitones(i)) % 12);
  const rootOptional = !inst.requireBass && popcount(chordMask) >= 5;
  let required = 0;
  for (const i of intervals) {
    if (i === "5P" || (i === "1P" && rootOptional)) continue;
    required |= bit((root + semitones(i)) % 12);
  }
  const bassPc = chord.bass !== undefined ? chroma(chord.bass) : root;
  return {
    allowed: chordMask | bit(bassPc),
    required,
    bass: inst.requireBass ? bassPc : null,
    root,
    fifth: FIFTH_QUALITIES.includes(chord.quality) && (!inst.requireBass || chord.quality.includes("sus"))
      ? bit((root + 7) % 12) & chordMask
      : 0,
    full: popcount(chordMask) >= 5 ? chordMask & ~(intervals.includes("5P") ? bit((root + 7) % 12) : 0) : chordMask,
  };
}

/** Prüft die Ton-Bedingungen eines Griffs (Akkordtöne, Pflichttöne, Bass, Saitenzahl). */
function tonesOk(frets: readonly (number | null)[], inst: Instrument, req: Req): boolean {
  let mask = 0;
  let sounding = 0;
  let lowest = Infinity;
  frets.forEach((f, s) => {
    if (f === null) return;
    const midi = inst.strings[s] + f;
    mask |= bit(midi % 12);
    sounding++;
    lowest = Math.min(lowest, midi);
  });
  if (sounding < MIN_STRINGS) return false;
  if ((mask & ~req.allowed) !== 0 || (mask & req.required) !== req.required) return false;
  return req.bass === null || lowest % 12 === req.bass;
}

/** Merkmale eines Griffs für die Bewertung (Anzahlen bzw. 0/1); Kosten = Σ WEIGHTS[k] × Merkmal. */
function gripFeatures(grip: Grip, inst: Instrument, req: Req): Record<string, number> {
  const { frets } = grip;
  const guitar = inst.requireBass;
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  const min = fretted.length ? Math.min(...fretted) : 0;
  const max = fretted.length ? Math.max(...fretted) : 0;
  const soundingIdx = frets.flatMap((f, s) => (f === null ? [] : [s]));
  const first = soundingIdx[0];
  const last = soundingIdx[soundingIdx.length - 1];
  let innerMutes = 0;
  let bassMutes = 0;
  for (let s = first; s <= last; s++) {
    if (frets[s] !== null) continue;
    if (guitar && s === first + 1 && (frets[first] ?? 0) > 0 && (frets[s + 1] ?? 0) > 0) bassMutes++;
    else innerMutes++;
  }
  const notes = gripNotes(grip, inst);
  let mask = 0;
  for (const m of notes) mask |= bit(m % 12);
  const low = notes[1] - notes[0];
  const limit = low === 5 && guitar && req.bass === req.root ? LOW_FOURTH : LOW_LIMIT[low];
  const frettedSeq = frets.filter((f): f is number => f !== null && f > 0);
  const zigzag = !monotonic(frettedSeq);
  const n = soundingIdx.length;
  const enclosed = frets.filter((f, s) => f === 0 && (frets[s - 1] ?? 0) > 0 && (frets[s + 1] ?? 0) > 0).length;
  const fingers = new Set(grip.fingers.filter((f) => f !== null)).size;
  const wide = guitar && max - min === 3;
  return {
    stretch: max - min,
    finger: fingers,
    barre: grip.barre ? 1 : 0,
    wide: wide && !grip.barre ? 1 : 0,
    [guitar ? "position" : "positionU"]: Math.max(0, min - 1),
    innerMute: innerMutes,
    bassMute: bassMutes,
    ...(guitar ? { edgeHigh: frets.length - 1 - last } : { edgeU: first + frets.length - 1 - last }),
    lowInterval: limit !== undefined && notes[0] < limit ? 1 : 0,
    [guitar ? "complete" : "completeU"]: (mask & req.full) === req.full ? 1 : 0,
    noFifth: req.fifth && !(mask & req.fifth) ? 1 : 0,
    fewStrings: guitar ? Math.max(0, 4 - n) : 0,
    unison: notes.length - new Set(notes).size,
    open: max <= OPEN_MAX[inst.id] ? frets.filter((f) => f === 0).length : 0,
    openHigh: max > OPEN_MAX[inst.id] ? frets.filter((f) => f === 0).length : 0,
    enclosedOpen: enclosed >= 2 ? enclosed : 0,
    hybrid: enclosed >= 1 && !grip.barre && fingers === 4 && zigzag ? 1 : 0,
    string: n,
    allStrings: n === frets.length ? 1 : 0,
    rootDoubled: new Set(notes.filter((m) => m % 12 === req.root)).size >= 2 ? 1 : 0,
    fourFingers: fingers === 4 && !grip.barre ? 1 : 0,
    barreBass: guitar && grip.barre ? frets.filter((f, s) => s < grip.barre!.from && f !== null && f > grip.barre!.fret).length : 0,
  };
}

/** Folge steigt oder fällt durchgehend (gleiche Nachbarn erlaubt). */
function monotonic(xs: readonly number[]): boolean {
  let up = false;
  let down = false;
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] > xs[i - 1]) up = true;
    else if (xs[i] < xs[i - 1]) down = true;
  }
  return !(up && down);
}

function costOf(features: Record<string, number>): number {
  let c = 0;
  for (const k in features) if (features[k]) c += (WEIGHTS[k] ?? 0) * features[k];
  return c;
}

function cost(grip: Grip, inst: Instrument, req: Req): number {
  return costOf(gripFeatures(grip, inst, req));
}

/** Bewertung eines Griffs für einen Akkord, aufgeschlüsselt (zum Nachjustieren der Gewichte). */
export function gripCost(grip: Grip, chord: Chord, instrument: Instrument): { total: number; terms: Record<string, number> } {
  const req = requirements(chord, instrument, findGrips(chord, instrument).omitted);
  const f = gripFeatures(grip, instrument, req);
  const terms = Object.fromEntries(
    Object.entries(f).map(([k, v]) => [k, (WEIGHTS[k] ?? 0) * v] as const).filter(([, v]) => v !== 0),
  );
  return { total: costOf(f), terms };
}

interface Candidate {
  grip: Grip;
  cost: number;
  key: string;
}

/** Alle gültigen Griffe zu den Anforderungen (Suche je Lage, Abbruch bei unerreichbaren Pflichttönen). */
function search(inst: Instrument, req: Req): Candidate[] {
  const n = inst.strings.length;
  const found = new Map<string, Candidate>();
  const frets: (number | null)[] = new Array(n).fill(null);
  const lastPos = Math.max(1, inst.maxFret - MAX_STRETCH);
  for (let pos = 1; pos <= lastPos; pos++) {
    const top = Math.min(pos + MAX_STRETCH, inst.maxFret);
    // Optionen je Saite: stumm, leer (falls Akkordton), Bünde der Lage mit Akkordton
    const options: (number | null)[][] = inst.strings.map((open) => {
      const o: (number | null)[] = [null];
      if (req.allowed & bit(open % 12)) o.push(0);
      for (let f = pos; f <= top; f++) if (req.allowed & bit((open + f) % 12)) o.push(f);
      return o;
    });
    const walk = (s: number, mask: number): void => {
      if (popcount(req.required & ~mask) > n - s) return;
      if (s === n) {
        if (!tonesOk(frets, inst, req)) return;
        const key = frets.join(",");
        if (found.has(key)) return;
        const grip = buildGrip(frets);
        if (grip) found.set(key, { grip, cost: cost(grip, inst, req), key });
        return;
      }
      for (const f of options[s]) {
        frets[s] = f;
        walk(s + 1, f === null ? mask : mask | bit((inst.strings[s] + f) % 12));
      }
      frets[s] = null;
    };
    walk(0, 0);
  }
  return [...found.values()];
}

/**
 * A ist ein Teilgriff von B: B enthält alle klingenden Saiten von A mit gleichem Bund, klingt auf mehr Saiten
 * und braucht kein Barré, das A nicht braucht (der kleine F-Griff xx3211 bleibt neben 133211 erhalten).
 */
function isSubGrip(a: Grip, b: Grip): boolean {
  if (b.barre && !a.barre) return false;
  let extra = false;
  for (let s = 0; s < a.frets.length; s++) {
    if (a.frets[s] === null) extra ||= b.frets[s] !== null;
    else if (a.frets[s] !== b.frets[s]) return false;
  }
  return extra;
}

const lowestFret = (g: Grip) => {
  const fretted = g.frets.filter((f): f is number => f !== null && f > 0);
  return fretted.length ? Math.min(...fretted) : 0;
};

/** Lagen-Bereich für die Streuung: Bünde 0–3, 4–6, 7–9, 10–12, 13–15. */
const region = (g: Grip) => Math.floor(Math.max(0, lowestFret(g) - 1) / 3);
const PER_REGION = 3;
/** So viele beste Griffe bleiben unabhängig von der Lage erhalten (sonst fiele z. B. Cm x35543 heraus). */
const TOP_KEPT = 6;

/** Auswahl: Teilgriffe weg, die besten TOP_KEPT immer, dann höchstens PER_REGION je Lage, Rest nach Kosten. */
function select(all: Candidate[]): Grip[] {
  const sorted = all.sort((a, b) => a.cost - b.cost || lowestFret(a.grip) - lowestFret(b.grip) || (a.key < b.key ? -1 : 1));
  const kept: Candidate[] = [];
  for (const c of sorted) if (!kept.some((k) => isSubGrip(c.grip, k.grip))) kept.push(c);
  const chosen = new Set<Candidate>();
  const perRegion = new Map<number, number>();
  const take = (c: Candidate) => {
    chosen.add(c);
    perRegion.set(region(c.grip), (perRegion.get(region(c.grip)) ?? 0) + 1);
  };
  for (const c of kept.slice(0, TOP_KEPT)) take(c);
  for (const c of kept) {
    if (chosen.size >= MAX_GRIPS) break;
    if (chosen.has(c) || (perRegion.get(region(c.grip)) ?? 0) >= PER_REGION) continue;
    take(c);
  }
  for (const c of kept) {
    if (chosen.size >= MAX_GRIPS) break;
    chosen.add(c);
  }
  return kept.filter((c) => chosen.has(c)).map((c) => c.grip);
}

const cache = new Map<string, GripResult>();

/** Friert ein Ergebnis samt Griffen ein – es wird geteilt (Zwischenspeicher), Änderungen würden alle treffen. */
function freeze(result: GripResult): GripResult {
  for (const g of result.grips) {
    Object.freeze(g.frets);
    Object.freeze(g.fingers);
    if (g.barre) Object.freeze(g.barre);
    Object.freeze(g);
  }
  Object.freeze(result.grips);
  Object.freeze(result.omitted);
  return Object.freeze(result);
}

/** Schlüssel aus den Bestandteilen des Symbols – `chordSymbol` allein ist nicht eindeutig (C13 = 7+13 oder 7+9+13). */
const cacheKey = (chord: Chord, inst: Instrument) =>
  `${inst.id}:${inst.strings.join(",")}:${inst.maxFret}|${chordKey(chord)}`;

/** Leert den Zwischenspeicher (Tests). */
export function clearGripCache(): void {
  cache.clear();
}

/**
 * Spielbare Griffe zum Akkordsymbol (Grundton, Qualität, Optionen, Slash-Bass; Voicing/Lage/Umkehrung
 * spielen keine Rolle). Ohne Griff fallen Optionen schrittweise weg. Ergebnis zwischengespeichert
 * und tief eingefroren.
 */
export function findGrips(chord: Chord, instrument: Instrument): GripResult {
  const key = cacheKey(chord, instrument);
  const hit = cache.get(key);
  if (hit) return hit;
  const order = OMIT_ORDER.filter((e) => chord.extensions.includes(e));
  const noBass = chord.bass !== undefined && !instrument.requireBass;
  let result: GripResult = { grips: [], omitted: [], noBass };
  for (let k = 0; k <= order.length; k++) {
    const omit = order.slice(0, k);
    const req = requirements(chord, instrument, omit);
    if (popcount(req.required) > instrument.strings.length) continue;
    const found = search(instrument, req);
    if (found.length) {
      result = { grips: select(found), omitted: sortExtensions(omit), noBass };
      break;
    }
  }
  cache.set(key, freeze(result));
  return result;
}

/**
 * Erfüllt der Griff die Anforderungen (`requirements`)? Optionen, die `findGrips` beim Rückfall weglässt, sind
 * auch hier nicht gefordert (gemerkte Griffe eines vereinfachten Akkords bleiben gültig).
 */
export function gripMatches(grip: Pick<Grip, "frets">, chord: Chord, instrument: Instrument): boolean {
  const { frets } = grip;
  if (frets.length !== instrument.strings.length) return false;
  if (!frets.every((f) => f === null || (Number.isInteger(f) && f >= 0 && f <= instrument.maxFret))) return false;
  if (!buildGrip(frets)) return false;
  const req = requirements(chord, instrument, findGrips(chord, instrument).omitted);
  return tonesOk(frets, instrument, req);
}

