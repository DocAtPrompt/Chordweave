import {
  EXTENSIONS, EXTENSION_ORDER, QUALITIES, analyze, chordNoteNames, chordSymbol, chroma, corePcs, scalePcs, semitones,
  shownSymbol, spellPc,
  type Chord, type Extension, type HarmonicFunction, type Key,
} from "../theory";

/** Ampel: grün / gelb / rot. */
export type Fit = "match" | "fits" | "clash";

export type FitReason =
  /** gleiche Tonklassen wie der laufende Akkord */
  | { kind: "same" }
  /** Kern des laufenden Akkords ohne Quinte */
  | { kind: "core" }
  /** nur Akkordtöne (Teilmenge) */
  | { kind: "chordTones" }
  /** gespielter Akkord vertritt den laufenden (gleiche Funktion) */
  | { kind: "substitute"; played: string; running: string; func: HarmonicFunction }
  /** Akkordtöne plus passende Optionen; `seventh`: leitereigene Septime über einem Dreiklang (Cmaj7 über C) */
  | { kind: "options"; options: Extension[]; seventh?: "7" | "maj7" }
  /** reibende Töne (Schreibweise der Tonart, z. B. "Gb") */
  | { kind: "clash"; notes: string[] };

export interface FitResult {
  fit: Fit;
  reason: FitReason;
  /** Reibende Tonklassen (0–11), aufsteigend; leer außer bei „clash“. */
  clashing: number[];
}

const pcOf = (n: number) => ((n % 12) + 12) % 12;
const DOMINANTS = ["7", "7sus4", "7#5"];
const OPTION_BY_SEMIS: Record<number, Extension> = { 1: "b9", 2: "9", 3: "#9", 5: "11", 6: "#11", 8: "b13", 9: "13" };

function chordTones(c: Chord): Set<number> {
  const out = new Set(corePcs(c));
  const root = chroma(c.root);
  for (const e of c.extensions) out.add(pcOf(root + semitones(EXTENSIONS[e])));
  if (c.bass) out.add(chroma(c.bass));
  for (const n of c.customNotes ?? []) out.add(pcOf(n));
  return out;
}

/**
 * Tonleiter für die Optionen wie im Generator: Zwischendominanten gegen die Tonart ihres Ziels, geborgte Akkorde
 * gegen ihre Quelle, Tritonus-Substitute ungeprüft (null), sonst die Tonart.
 */
function optionScale(running: Chord, key: Key): ReadonlySet<number> | null {
  const a = analyze(running, key);
  if (a.category === "tritoneSub") return null;
  if (a.category === "secondary" && a.target) {
    return scalePcs({ tonic: a.target.root, scale: QUALITIES[a.target.quality].minorThird ? "minor" : "major" });
  }
  if (a.category === "borrowed" && a.source) return scalePcs({ tonic: key.tonic, scale: a.source });
  return scalePcs(key);
}

/** Option über dem laufenden Akkord, wenn sie zur Tonleiter passt; alterierte Optionen nur auf Dominanten, 11 nicht über großer Terz. */
function optionFor(pc: number, running: Chord, scale: ReadonlySet<number> | null): Extension | null {
  const ext = OPTION_BY_SEMIS[pcOf(pc - chroma(running.root))];
  if (!ext) return null;
  const q = QUALITIES[running.quality];
  const majorThird = q.intervals.includes("3M");
  if ((ext === "b9" || ext === "#9" || ext === "b13") && !DOMINANTS.includes(running.quality)) return null;
  if (ext === "11" && majorThird) return null;
  if (ext === "#11" && q.minorThird) return null;
  return !scale || scale.has(pc) ? ext : null;
}

/**
 * Septime über einem Dreiklang, wenn sie zur Options-Tonleiter passt (Cmaj7 über C in C-Dur: „+maj7“; C7 über C
 * bleibt rot). Nur eine Septime; große vor kleiner, wenn beide gespielt sind (die andere reibt dann).
 */
function seventhFor(
  extras: number[],
  running: Chord,
  scale: ReadonlySet<number> | null,
): { pc: number; kind: "7" | "maj7" } | null {
  if (!QUALITIES[running.quality].isTriad) return null;
  const root = chroma(running.root);
  for (const [semis, kind] of [[11, "maj7"], [10, "7"]] as const) {
    const pc = pcOf(root + semis);
    if (extras.includes(pc) && (!scale || scale.has(pc))) return { pc, kind };
  }
  return null;
}

/**
 * Bewertet gespielte Tonklassen gegen den laufenden Timeline-Akkord. `played` ist der erkannte Akkord (aus dem Tracker)
 * für die Vertreter-Prüfung; ohne ihn entfällt diese.
 */
export function fitAgainst(playedPcs: number[], running: Chord, key: Key, played?: Chord | null): FitResult {
  const P = [...new Set(playedPcs.map(pcOf))].sort((a, b) => a - b);
  const tones = chordTones(running);
  const ok = (reason: FitReason, fit: Fit = "fits"): FitResult => ({ fit, reason, clashing: [] });
  const fifthIdx = QUALITIES[running.quality].intervals.indexOf("5P");
  const fifth = fifthIdx >= 0 ? corePcs(running)[fifthIdx] : null;
  const withoutFifth = new Set([...tones].filter((p) => p !== fifth));
  const equals = (s: Set<number>) => s.size === P.length && P.every((p) => s.has(p));
  if (P.length && equals(tones)) return ok({ kind: "same" }, "match");
  if (P.length && fifth !== null && equals(withoutFifth)) return ok({ kind: "core" }, "match");
  if (P.every((p) => tones.has(p))) return ok({ kind: "chordTones" });

  if (played && chroma(played.root) !== chroma(running.root)) {
    const pf = analyze(played, key).func;
    const rf = analyze(running, key).func;
    if (pf && pf === rf) {
      return ok({ kind: "substitute", played: chordSymbol(played), running: shownSymbol(running), func: rf });
    }
  }

  const scale = optionScale(running, key);
  const extras = P.filter((p) => !tones.has(p));
  const seventh = seventhFor(extras, running, scale);
  const rest = seventh ? extras.filter((p) => p !== seventh.pc) : extras;
  const options = rest.map((p) => optionFor(p, running, scale));
  const clashing = rest.filter((_, i) => !options[i]);
  if (!clashing.length) {
    const sorted = EXTENSION_ORDER.filter((e) => options.includes(e));
    return ok({ kind: "options", options: sorted, ...(seventh ? { seventh: seventh.kind } : {}) });
  }
  // Schreibweise wie im erkannten Akkord (C(add♯11) → F♯), sonst wie in der Tonart.
  const names = played ? [...chordNoteNames(played), ...(played.bass ? [played.bass] : [])] : [];
  const spell = (p: number) => names.find((n) => chroma(n) === p) ?? spellPc(p, key);
  return { fit: "clash", reason: { kind: "clash", notes: clashing.map(spell) }, clashing };
}
