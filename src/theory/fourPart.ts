import type { Chord } from "./chords";
import { bassPc, chordTones, type ToneRole } from "./chordTones";
import { chroma } from "./notes";

/**
 * Vierstimmiger Satz (Stil Klassisch, Voicing „Eng“): Bass + drei Oberstimmen (Tenor, Alt, Sopran) in enger Lage
 * (Sopran–Tenor höchstens eine Oktave, keine Einklänge).
 *
 * Verdopplungs- und Auslassungsregeln nach der Satzlehre (Diether de la Motte, „Harmonielehre“, Kap. Kadenz und
 * Septakkorde; Paul Hindemith, „Aufgaben für Harmonieschüler“, Vorbemerkungen zur Stimmführung):
 * - Terz (bzw. Vorhalt bei sus) und Septime/Sexte müssen klingen; Septime und Optionen werden nie verdoppelt.
 * - Bei vier Tönen auf drei Oberstimmen fällt zuerst die Quinte weg (Septakkord ohne Quinte, Grundton im Bass).
 * - Optionstöne ersetzen die Quinte bzw. bei Platzmangel die tieferen Optionen (D⁹: Quinte fällt weg; 13 vertritt
 *   die Quinte, „3-7-13“); Vorrang: Terz, Septime/Sexte, Optionen von oben nach unten.
 * - Bleibt eine Oberstimme frei, wird bevorzugt der Grundton verdoppelt, dann die Quinte, die Terz nur ausnahmsweise
 *   (Bewertung in `leadCandidates`); der Leitton nie (erst im Zusammenhang mit dem Folgeakkord erkennbar → Übergang).
 */

export interface FourPartShape {
  /** Halbtonabstände der drei Oberstimmen zum Grundton, aufsteigend, der tiefste in 0–11. */
  offsets: number[];
  /** Anzahl je Funktion über alle vier Stimmen (inkl. Bass). */
  counts: Record<ToneRole, number>;
  /** Quinte fehlt, obwohl eine Stimme verdoppelt ist (Auslassung zugunsten einer Verdopplung). */
  fifthOmitted: boolean;
}

const rel12 = (n: number) => ((n % 12) + 12) % 12;

/** Tonklasse des Basses relativ zum Grundton. */
export function bassRel(c: Pick<Chord, "root" | "quality" | "inversion" | "bass">): number {
  return rel12(bassPc(c) - chroma(c.root));
}

/** Töne, die im vierstimmigen Satz klingen müssen (relativ zum Grundton), ohne den Basston, höchstens drei. */
export function fourPartRequired(c: Pick<Chord, "root" | "quality" | "extensions" | "inversion" | "bass">): number[] {
  const tones = chordTones(c);
  const b = bassRel(c);
  const exts = tones.filter((t) => t.role === "ext").sort((x, y) => y.semis - x.semis);
  const order = [
    ...tones.filter((t) => t.role === "third"),
    ...tones.filter((t) => t.role === "seventh" || t.role === "sixth"),
    ...exts,
  ];
  return order.filter((t) => t.rel !== b).slice(0, 3).map((t) => t.rel);
}

const MAX_TOTAL: Record<ToneRole, number> = { root: 3, third: 2, fifth: 2, seventh: 1, sixth: 1, ext: 1 };

function countRoles(c: Pick<Chord, "quality" | "extensions">, rels: number[], b: number): Record<ToneRole, number> | null {
  const counts: Record<ToneRole, number> = { root: 0, third: 0, fifth: 0, seventh: 0, sixth: 0, ext: 0 };
  const tones = chordTones(c);
  const bassTone = tones.find((t) => t.rel === b);
  if (bassTone) counts[bassTone.role]++;
  for (const r of rels) {
    const t = tones.find((x) => x.rel === r);
    if (!t) return null;
    counts[t.role]++;
  }
  // Optionen einzeln zählen (zwei verschiedene Optionen sind keine Verdopplung)
  const extRels = [...rels, ...(bassTone?.role === "ext" ? [b] : [])].filter((r) => tones.find((t) => t.rel === r)?.role === "ext");
  counts.ext = new Set(extRels).size === extRels.length ? Math.min(1, extRels.length) : 2;
  return counts;
}

/** Gültige drei Oberstimmen für den vierstimmigen Satz (Prüfung auch beim Lesen gespeicherter Akkorde). */
export function fourPartValid(c: Chord, upper: readonly number[]): boolean {
  if (c.voicing !== "close" || upper.length !== 3) return false;
  if (!upper.every((s) => Number.isInteger(s))) return false;
  if (!(upper[0] < upper[1] && upper[1] < upper[2]) || upper[2] - upper[0] > 12) return false;
  if (upper[0] < 0 || upper[0] > 11) return false;
  const rels = upper.map(rel12);
  const b = bassRel(c);
  const counts = countRoles(c, rels, b);
  if (!counts) return false;
  if ((Object.keys(MAX_TOTAL) as ToneRole[]).some((r) => counts[r] > MAX_TOTAL[r])) return false;
  const present = new Set([...rels, b]);
  return fourPartRequired(c).every((r) => present.has(r));
}

/** Alle Oberstimmen-Sätze in enger Lage (je Mehrfachmenge und Anordnung), Lage relativ zum Grundton. */
export function fourPartShapes(c: Chord): FourPartShape[] {
  const tones = chordTones(c);
  const b = bassRel(c);
  const rels = tones.map((t) => t.rel);
  const required = fourPartRequired(c);
  const out: FourPartShape[] = [];
  const seen = new Set<string>();
  // Mehrfachmengen der Größe 3 (aufsteigende Indizes mit Wiederholung)
  for (let i = 0; i < rels.length; i++) {
    for (let j = i; j < rels.length; j++) {
      for (let k = j; k < rels.length; k++) {
        const set = [rels[i], rels[j], rels[k]];
        const present = new Set([...set, b]);
        if (!required.every((r) => present.has(r))) continue;
        const counts = countRoles(c, set, b);
        if (!counts || (Object.keys(MAX_TOTAL) as ToneRole[]).some((r) => counts[r] > MAX_TOTAL[r])) continue;
        const hasFifth = tones.some((t) => t.role === "fifth");
        const voices = 3 + (rels.includes(b) ? 1 : 0);
        const doubled = voices > new Set([...set, ...(rels.includes(b) ? [b] : [])]).size;
        const fifthOmitted = hasFifth && counts.fifth === 0 && doubled;
        for (const perm of permutations(set)) {
          const t = perm[0];
          const a = nextAbove(t, perm[1]);
          const s = nextAbove(a, perm[2]);
          if (s - t > 12) continue;
          const offsets = [t, a, s];
          const id = offsets.join(",");
          if (seen.has(id)) continue;
          seen.add(id);
          out.push({ offsets, counts, fifthOmitted });
        }
      }
    }
  }
  return out;
}

/** Kleinster Halbtonabstand > from mit der Tonklasse rel (gleiche Tonklasse → Oktave). */
function nextAbove(from: number, rel: number): number {
  let n = from + 1;
  while (rel12(n) !== rel) n++;
  return n;
}

function permutations(xs: number[]): number[][] {
  const [a, b, c] = xs;
  return [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
}
