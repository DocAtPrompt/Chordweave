// Reibungs-Bewertung der Melodie, rein: Melodienote × klingender Akkord × Tonart × Betonung →
// Akkordton / Spannung / Durchgang-Nebenton / Reibung, mit strukturiertem Grund (Text in i18n/format/melodyFit.ts).
// Zugleich der Melodie-Teil der Harmonisierungs-Kosten (eine Quelle, `melodyFitCost`).
// Betonung und Taktposition kommen als Daten herein (theory/ importiert nichts aus anderen Modulen).
import { analyze } from "./analysis";
import { EXTENSIONS, QUALITIES, sortExtensions, type Chord, type Quality } from "./chords";
import { displayChord } from "./detect";
import { chroma, semitones } from "./notes";
import { scalePcs, type Key } from "./scales";

/** Ergebnis der Bewertung (nur „friction“ wird markiert). */
export type MelodyFitKind = "chordTone" | "tension" | "passing" | "friction";

/**
 * Intervall des Melodietons über dem Grundton des Akkords (sprachneutral; Anzeige mit ♭/♯ in i18n): Akkordtöne nach
 * ihrer Funktion im Akkord (b3 in Moll, b5 im verminderten, #5 im übermäßigen, 6 im Sextakkord, bb7 im °7), sonst als
 * Option (b9, 9, #9, 11, #11, b13, 13) bzw. Septime (b7, 7) oder Terz (3 über Moll-Akkorden).
 */
export type MelodyTone =
  | "1" | "b9" | "9" | "#9" | "b3" | "3" | "4" | "11" | "#11" | "b5" | "5" | "#5" | "b13" | "6" | "13" | "bb7" | "b7" | "7" | "2";

/**
 * Betonungsstufe des Einsatzes (aus der Takt-Abbildung, `meter/strongPulse`): Taktanfang („downbeat“), schwere
 * Zählzeit („strong“: Nebenschwerpunkt zusammengesetzter Taktarten, z. B. 3 in 4/4, die zweite Gruppe in 6/8), leichte
 * Zählzeit („light“: die übrigen, z. B. 2 und 4 in 4/4, 2 und 3 in 3/4), unbetont zwischen den Zählzeiten („offbeat“).
 */
export type MelodyAccent = "downbeat" | "strong" | "light" | "offbeat";

/** Betonung und Länge der Zählzeit an einer Position (Viertel bei x/4, Gruppenlänge bei x/8). */
export interface MelodyBeat {
  accent: MelodyAccent;
  pulse: number;
}

/**
 * Bewegung einer kurzen Note neben der Eins (Durchgang, Nebenton, frei – z. B. Wechselnote oder Abspringen); auf der
 * schweren Zählzeit nur Durchgang oder Nebenton (betont).
 */
export type MelodyMotion = "passing" | "neighbor" | "free";

/**
 * Warum eine Note reibt: Halbton über bzw. unter einem Akkordton („avoid note“, z. B. Quarte über der großen Terz,
 * ♭9 über dem Grundton eines Nicht-Dominantakkords), außerhalb der Tonleiter, bzw. ein leitereigener Ton, der als
 * Option nicht taugt (z. B. ♮9 über einem verminderten Akkord ohne Platz).
 */
export type FrictionCause = "semitone" | "outOfScale" | "noOption";

/** Warum eine Reibung zählt: auf der Eins, auf der schweren Zählzeit bzw. leicht oder unbetont, aber lang. */
export type FrictionWeight = "downbeat" | "strong" | "long";

export type MelodyFit =
  | { kind: "chordTone"; tone: MelodyTone }
  /** Spannung; `altered` = alterierte Option über einer Dominante (♭9, ♯9, ♯11, ♭13). */
  | { kind: "tension"; tone: MelodyTone; altered: boolean }
  | { kind: "passing"; tone: MelodyTone; motion: MelodyMotion }
  /** Reibung; `against` = Akkordton im Halbtonabstand (bei `semitone`), `weight` = warum sie zählt. */
  | { kind: "friction"; tone: MelodyTone; cause: FrictionCause; against: MelodyTone | null; weight: FrictionWeight };

export interface MelodyFitContext {
  /** Geltende Tonart an der Note. */
  key: Key;
  /** Betonung des Einsatzes (aus der Takt-Abbildung, `meter/`). */
  accent: MelodyAccent;
  /** Klingende Länge über diesem Akkord (Beats). */
  beats: number;
  /** Länge der Zählzeit an der Note (Beats; Viertel bei x/4, Gruppenlänge bei x/8; Vorgabe `DEFAULT_PULSE`). */
  pulse?: number;
  /** Vorige bzw. nächste Melodienote (MIDI; null = keine) – Durchgang und Nebenton. */
  prev?: number | null;
  next?: number | null;
  /**
   * Die Note klingt aus dem vorigen Akkord herüber (über den Akkordwechsel gehaltener Ton): sie ist dann nie Durchgang
   * oder Nebenton, zählt aber mit der Betonung des Akkordanfangs wie eine neu einsetzende (Vorhalt auf der Eins).
   */
  held?: boolean;
}

/**
 * Zählzeit-Länge ohne Angabe (eine Viertel). „Lang“ ist eine Note, die länger als eine Zählzeit klingt: dann reibt sie
 * auch auf einer leichten Zählzeit bzw. unbetont.
 */
export const DEFAULT_PULSE = 1;
/** Stufenweise: höchstens ein Ganzton (auch chromatisch). */
const STEP = 2;

const DOMINANT_QUALITIES: readonly Quality[] = ["7", "7#5", "7sus4"];
const SIXTH_QUALITIES: readonly Quality[] = ["6", "m6"];
const pcOf = (n: number) => ((n % 12) + 12) % 12;

/** Interval-Namen der Akkordtöne (Tonal) → Anzeige. */
const CORE_TONE: Record<string, MelodyTone> = {
  "1P": "1", "2M": "2", "3m": "b3", "3M": "3", "4P": "4", "5d": "b5", "5P": "5", "5A": "#5", "6M": "6",
  "7d": "bb7", "7m": "b7", "7M": "7",
  "9m": "b9", "9M": "9", "9A": "#9", "11P": "11", "11A": "#11", "13m": "b13", "13M": "13", "13A": "13",
};
/** Nicht-Akkordtöne nach Halbtonabstand zum Grundton. */
const OTHER_TONE: Record<number, MelodyTone> = {
  0: "1", 1: "b9", 2: "9", 3: "#9", 4: "3", 5: "11", 6: "#11", 7: "5", 8: "b13", 9: "13", 10: "b7", 11: "7",
};

interface ChordInfo {
  /** Akkordton je Tonklasse relativ zum Grundton. */
  tones: Map<number, MelodyTone>;
  /** Mögliche Spannungen relativ zum Grundton (mit „alteriert“). */
  tensions: Map<number, boolean>;
}

const infoCache = new Map<string, ChordInfo>();

/**
 * Tonleiter für die Optionen (wie die Ampel und der Generator): Zwischendominanten gegen die Tonart ihres Ziels,
 * geborgte Akkorde gegen ihre Quelle, Tritonus-Substitute ungeprüft (null), sonst die Tonart.
 */
function optionScale(c: Chord, key: Key): { scale: ReadonlySet<number> | null; dominant: boolean } {
  const a = analyze(c, key);
  const dominant = DOMINANT_QUALITIES.includes(c.quality) && a.func === "D";
  if (a.category === "tritoneSub") return { scale: null, dominant };
  if (a.category === "secondary" && a.target) {
    const minor = QUALITIES[a.target.quality].minorThird;
    return { scale: scalePcs({ tonic: a.target.root, scale: minor ? "minor" : "major" }), dominant };
  }
  if (a.category === "borrowed" && a.source) return { scale: scalePcs({ tonic: key.tonic, scale: a.source }), dominant };
  return { scale: scalePcs(key), dominant };
}

/**
 * Akkordtöne und mögliche Spannungen (9, 11, 13 nach den Regeln der Palette – zur Tonleiter passend,
 * 11 nicht über der großen Terz, ♯11 nicht über der kleinen; ♭9/♯9/♯11/♭13 über Dominanten mit Dominantfunktion,
 * dort auch 9 und 13 ohne Tonleiter-Prüfung). Septimen über Dreiklängen (Cmaj7-Farbe über C) wie die Ampel, wenn
 * leitereigen. Verminderte Akkorde: je Ganzton über einem Akkordton.
 */
function chordInfo(c: Chord, key: Key): ChordInfo {
  const id = `${c.root}|${c.quality}|${sortExtensions(c.extensions).join(",")}|${c.bass ?? ""}|${key.tonic}|${key.scale}`;
  const cached = infoCache.get(id);
  if (cached) return cached;
  const root = chroma(c.root);
  const q = QUALITIES[c.quality];
  const tones = new Map<number, MelodyTone>();
  for (const i of q.intervals) tones.set(pcOf(semitones(i)), CORE_TONE[i]);
  for (const e of c.extensions) {
    const i = EXTENSIONS[e];
    if (!tones.has(pcOf(semitones(i)))) tones.set(pcOf(semitones(i)), CORE_TONE[i]);
  }
  if (c.bass) {
    const rel = pcOf(chroma(c.bass) - root);
    if (!tones.has(rel)) tones.set(rel, OTHER_TONE[rel]);
  }
  const { scale, dominant } = optionScale(c, key);
  const inScale = (rel: number) => !scale || scale.has(pcOf(root + rel));
  const majorThird = q.intervals.includes("3M");
  const tensions = new Map<number, boolean>();
  const add = (rel: number, altered = false) => {
    if (!tones.has(rel) && !tensions.has(rel)) tensions.set(rel, altered);
  };
  if (c.quality === "dim" || c.quality === "dim7") {
    for (const rel of [2, 5, 8, 11]) if (inScale(rel) || c.quality === "dim7") add(rel);
    // verminderter Dreiklang: leitereigene Septime wie die Farbe des Septakkords (B° + A = Bø7 in C, G♯° + F = G♯°7
    // in harmonisch Moll)
    if (c.quality === "dim") for (const rel of [10, 9]) if (inScale(rel)) add(rel);
  } else if (dominant) {
    add(2);
    add(9);
    add(1, true);
    add(3, true);
    add(6, true);
    add(8, true);
  } else {
    // natürliche Optionen nach der Tonleiter
    if (inScale(2)) add(2);
    if (inScale(5) && !majorThird) add(5);
    if (inScale(6) && !q.minorThird) add(6);
    if (inScale(9)) add(9);
    // m7♭5: ♭13 ist leitereigen (lokrisch), ♭9 nicht als Option
    if (c.quality === "m7b5" && inScale(8)) add(8);
    // alterierte Optionen auf dominantischen Akkorden ohne Dominantfunktion nur leitereigen
    if (DOMINANT_QUALITIES.includes(c.quality)) for (const rel of [1, 3, 8]) if (inScale(rel)) add(rel, true);
    // Septime über Dreiklang bzw. Sextakkord (6, m6 – wie Dreiklänge, leitereigen): große bzw. kleine
    if (q.isTriad || SIXTH_QUALITIES.includes(c.quality)) for (const rel of [11, 10]) if (inScale(rel)) add(rel);
  }
  // sus-Akkorde: die vertretene Terz reibt immer (Vorhalt gegen die Quarte bzw. Sekunde)
  if (c.quality === "sus4" || c.quality === "7sus4") tensions.delete(4);
  if (c.quality === "sus2") tensions.delete(3);
  const out = { tones, tensions };
  infoCache.set(id, out);
  return out;
}

/** Akkordton im Halbtonabstand (zuerst darunter: die Note liegt einen Halbton über einem Akkordton). */
function semitoneNeighbor(rel: number, tones: Map<number, MelodyTone>): MelodyTone | null {
  return tones.get(pcOf(rel - 1)) ?? tones.get(pcOf(rel + 1)) ?? null;
}

const stepwise = (a: number | null | undefined, b: number) => a !== null && a !== undefined && a !== b && Math.abs(a - b) <= STEP;

/**
 * Bewertet eine Melodienote über einem klingenden Akkord. Eigene Töne werden gegen den erkannten Akkord
 * geprüft (`displayChord`), ein Slash-Bass zählt als Akkordton. Ein Nicht-Akkordton (weder Akkordton noch Spannung)
 * reibt nur auf der Eins, auf der schweren Zählzeit oder wenn er lang ist (länger als eine Zählzeit). Bis eine Zählzeit
 * lang gilt: auf leichten Zählzeiten und unbetont Durchgang bzw. Nebenton, wenn stufenweise erreicht und verlassen,
 * sonst „frei“ (Wechselnote, Abspringen) – keine Reibung; auf der schweren Zählzeit nur stufenweise (betonter Durchgang
 * bzw. Nebenton, Lehrbuch-üblich: „Ode an die Freude“ F auf 3 über C), angesprungen reibt er; auf der Eins reibt er
 * immer. Ein über den Akkordwechsel gehaltener Ton ist nie Durchgang oder Nebenton („frei“), reibt aber mit der
 * Betonung des Akkordanfangs.
 */
export function melodyNoteFit(pitch: number, chord: Chord, ctx: MelodyFitContext): MelodyFit {
  const c = displayChord(chord);
  const rel = pcOf(pitch - chroma(c.root));
  const info = chordInfo(c, ctx.key);
  const own = info.tones.get(rel);
  if (own) return { kind: "chordTone", tone: own };
  const tone = c.quality === "dim" && rel === 9 ? "bb7" : OTHER_TONE[rel];
  const altered = info.tensions.get(rel);
  if (altered !== undefined) return { kind: "tension", tone, altered };
  const long = ctx.beats > (ctx.pulse ?? DEFAULT_PULSE) + 1e-9;
  const weak = ctx.accent === "light" || ctx.accent === "offbeat";
  if (!long && ctx.accent !== "downbeat") {
    const prev = ctx.prev;
    const next = ctx.next;
    const motion: MelodyMotion =
      !ctx.held && stepwise(prev, pitch) && stepwise(next, pitch)
        ? (prev! < pitch) === (next! > pitch) ? "passing" : "neighbor"
        : "free";
    // schwer: nur der betonte Durchgang bzw. Nebenton, nicht „frei“
    if (weak || motion !== "free") return { kind: "passing", tone, motion };
  }
  const against = semitoneNeighbor(rel, info.tones);
  const scale = scalePcs(ctx.key);
  const cause: FrictionCause = against ? "semitone" : scale.has(pcOf(pitch)) ? "noOption" : "outOfScale";
  const weight: FrictionWeight = weak ? "long" : ctx.accent === "downbeat" ? "downbeat" : "strong";
  return { kind: "friction", tone, cause, against, weight };
}

// Folge: Noten über Akkord-Abschnitten ---------------------------------------------------------------------------

/** Melodienote für die Bewertung (absolut, Beats; wie `AbsNote` der Melodiespur). */
export interface FitNote {
  start: number;
  beats: number;
  pitch: number;
}

/** Abschnitt mit klingendem Akkord (null = N.C., erzeugt keine Reibungen) und geltender Tonart. */
export interface FitSpan {
  start: number;
  beats: number;
  chord: Chord | null;
  key: Key;
}

/** Bewertung eines klingenden Teils einer Note über einem Abschnitt. */
export type MelodyFitAt = MelodyFit & {
  /** Index der Note bzw. des Abschnitts in den übergebenen Listen. */
  note: number;
  span: number;
  /** Einsatz dieses Teils (Beats; bei gehaltenen Tönen der Akkordanfang) und klingende Länge über dem Akkord. */
  start: number;
  beats: number;
  pitch: number;
  /** Betonung und Zählzeit-Länge am Einsatz dieses Teils. */
  accent: MelodyAccent;
  pulse: number;
  held: boolean;
};

const EPS = 1e-9;

/**
 * Bewertet jede klingende Note über jedem Akkord, unter dem sie klingt (ein über den Akkordwechsel gehaltener Ton
 * zählt am neuen Akkord mit dessen Anfang als Einsatz). `beatAt(beat)` = Betonung und Zählzeit-Länge einer Position
 * (Takt-Abbildung).
 * Noten und Abschnitte nach Beginn sortiert; Abschnitte lückenlos oder mit Lücken (dort keine Bewertung).
 */
export function melodyFitsOver(
  notes: readonly FitNote[], spans: readonly FitSpan[], beatAt: (beat: number) => MelodyBeat,
): MelodyFitAt[] {
  const out: MelodyFitAt[] = [];
  let s0 = 0;
  notes.forEach((n, ni) => {
    const end = n.start + n.beats;
    while (s0 < spans.length && spans[s0].start + spans[s0].beats <= n.start + EPS) s0++;
    for (let si = s0; si < spans.length && spans[si].start < end - EPS; si++) {
      const span = spans[si];
      if (!span.chord) continue;
      const from = Math.max(n.start, span.start);
      const to = Math.min(end, span.start + span.beats);
      if (to - from <= EPS) continue;
      const held = from > n.start + EPS;
      const { accent, pulse } = beatAt(from);
      const fit = melodyNoteFit(n.pitch, span.chord, {
        key: span.key, accent, pulse, beats: to - from, held,
        prev: held ? n.pitch : (notes[ni - 1]?.pitch ?? null),
        next: notes[ni + 1]?.pitch ?? null,
      });
      out.push({ ...fit, note: ni, span: si, start: from, beats: to - from, pitch: n.pitch, accent, pulse, held });
    }
  });
  return out;
}

// Kosten (Melodie-Teil der Harmonisierung) ---------------------------------------------------------------------

/**
 * Grundkosten je Art (pro Beat): Akkordton kostet nichts, Spannung wenig (gewollte Farbe, bei den schlichten
 * Varianten aber seltener), Durchgang fast nichts, Reibung viel. Gewichte nur gegen die Tests und nach Gehör anpassen.
 */
export const MELODY_FIT_COST: Record<MelodyFitKind, number> = { chordTone: 0, tension: 0.6, passing: 0.1, friction: 4 };
/**
 * Betonungs-Faktor nach der Hierarchie der Taktschwerpunkte: die Eins zählt doppelt (dort entscheidet sich, ob die
 * Melodie zum Akkord passt), die schwere Zählzeit fast so viel (Nebenschwerpunkt), leichte Zählzeiten wenig mehr als
 * unbetonte (Durchgänge sind dort üblich). Nur gegen die Tests und nach Gehör anpassen.
 */
export const MELODY_ACCENT_WEIGHT: Record<MelodyAccent, number> = { downbeat: 2, strong: 1.6, light: 1.2, offbeat: 1 };

/** Kosten eines bewerteten Teils: Grundkosten × Länge (mindestens ¼) × Betonung. */
export function melodyFitCost(f: Pick<MelodyFitAt, "kind" | "beats" | "accent">): number {
  return MELODY_FIT_COST[f.kind] * Math.max(0.25, f.beats) * MELODY_ACCENT_WEIGHT[f.accent];
}
