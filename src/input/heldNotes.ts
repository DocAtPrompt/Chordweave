/** Quelle gehaltener Töne: MIDI-Eingang oder Computer-Tastatur. */
export type NoteSource = "midi" | "keys";

const valid = (n: number) => Number.isInteger(n) && n >= 0 && n <= 127;
const asc = (a: number, b: number) => a - b;

/** Gehaltene MIDI-Noten je Quelle (reine Datenstruktur, ohne Runes). */
export class HeldNotes {
  private bySource = new Map<NoteSource, Set<number>>();

  private of(source: NoteSource): Set<number> {
    let s = this.bySource.get(source);
    if (!s) {
      s = new Set();
      this.bySource.set(source, s);
    }
    return s;
  }

  /** Taste gedrückt; true, wenn sich die Menge der Quelle geändert hat. */
  press(source: NoteSource, note: number): boolean {
    if (!valid(note)) return false;
    const s = this.of(source);
    if (s.has(note)) return false;
    s.add(note);
    return true;
  }

  /** Taste losgelassen; true, wenn der Ton gehalten war. */
  release(source: NoteSource, note: number): boolean {
    return this.of(source).delete(note);
  }

  /** Ersetzt alle Töne einer Quelle (z. B. Tastatur-Akkord); true bei Änderung. */
  set(source: NoteSource, notes: number[]): boolean {
    const next = new Set(notes.filter(valid));
    const cur = this.of(source);
    if (next.size === cur.size && [...next].every((n) => cur.has(n))) return false;
    this.bySource.set(source, next);
    return true;
  }

  /** Löst alle Töne einer Quelle (ohne Angabe: aller Quellen); liefert die gelösten Töne sortiert. */
  releaseAll(source?: NoteSource): number[] {
    const sources = source ? [source] : [...this.bySource.keys()];
    const out = new Set<number>();
    for (const s of sources) {
      for (const n of this.of(s)) out.add(n);
      this.bySource.set(s, new Set());
    }
    return [...out].sort(asc);
  }

  /** Gehaltene Töne sortiert und ohne Doppelte – einer Quelle oder aller Quellen. */
  notes(source?: NoteSource): number[] {
    const sets = source ? [this.of(source)] : [...this.bySource.values()];
    const out = new Set<number>();
    for (const s of sets) for (const n of s) out.add(n);
    return [...out].sort(asc);
  }

  get size(): number {
    return this.notes().length;
  }
}
