import { EXTENSIONS, QUALITIES, sortExtensions, type Chord } from "./chords";
import { chroma, semitones } from "./notes";

/**
 * Funktion eines Tons im Akkord (Stimmführung). `third` umfasst den Vorhalt bei sus2/sus4 (er vertritt die Terz),
 * `seventh` auch die verminderte Septime des °7, `sixth` die Sexte bei 6/m6, `ext` alle Optionen.
 */
export type ToneRole = "root" | "third" | "fifth" | "seventh" | "sixth" | "ext";

export interface ChordTone {
  /** Halbtonabstand zum Grundton (Optionen über der Oktave, z. B. 14 = 9). */
  semis: number;
  /** Tonklasse relativ zum Grundton (0–11). */
  rel: number;
  role: ToneRole;
}

const CORE_ROLES: ToneRole[] = ["root", "third", "fifth", "seventh"];

const toneCache = new Map<string, readonly ChordTone[]>();

/** Akkord- und Optionstöne in fester Reihenfolge (Grundton, Terz, Quinte, Septime/Sexte, Optionen aufsteigend). */
export function chordTones(c: Pick<Chord, "quality" | "extensions">): readonly ChordTone[] {
  const id = `${c.quality}|${sortExtensions(c.extensions).join(",")}`;
  let out = toneCache.get(id);
  if (!out) {
    const core = QUALITIES[c.quality].intervals.map(semitones);
    const tones: ChordTone[] = core.map((s, i) => ({
      semis: s,
      rel: s % 12,
      role: i === 3 && (c.quality === "6" || c.quality === "m6") ? "sixth" : CORE_ROLES[i],
    }));
    for (const e of sortExtensions(c.extensions)) {
      const s = semitones(EXTENSIONS[e]);
      if (!tones.some((t) => t.rel === s % 12)) tones.push({ semis: s, rel: s % 12, role: "ext" });
    }
    out = tones;
    toneCache.set(id, out);
  }
  return out;
}

/** Funktion einer Tonklasse (relativ zum Grundton, 0–11) im Akkord; null bei akkordfremden Tönen. */
export function roleOf(c: Pick<Chord, "quality" | "extensions">, rel: number): ToneRole | null {
  const r = ((rel % 12) + 12) % 12;
  return chordTones(c).find((t) => t.rel === r)?.role ?? null;
}

/** Halbtonabstände der Akkordtöne ohne Optionen (wie QUALITIES). */
export function coreSemis(c: Pick<Chord, "quality">): number[] {
  return QUALITIES[c.quality].intervals.map(semitones);
}

/**
 * Tonklasse des Basses (absolut, 0–11) in der neuen Darstellung: Slash-Bass, sonst der gewählte Umkehrungs-Akkordton
 * (`inversion`, begrenzt auf die Zahl der Akkordtöne), sonst der Grundton.
 */
export function bassPc(c: Pick<Chord, "root" | "quality" | "inversion" | "bass">): number {
  if (c.bass) return chroma(c.bass);
  const core = coreSemis(c);
  const inv = Math.min(Math.max(c.inversion, 0), core.length - 1);
  return (chroma(c.root) + core[inv]) % 12;
}
