import type { Chord, Detection } from "../theory";

/** Ein neuer Griff gilt nach dieser Zeit ohne Änderung der gehaltenen Töne. */
export const DEBOUNCE_MS = 60;

export interface TrackerChange {
  /** Stabile Erkennung (leer beim Loslassen aller Tasten). */
  detection: Detection;
  /** Zeitpunkt der letzten Tonänderung, nicht des Ablaufs der Entprellzeit (für die Aufnahme). */
  at: number;
  /**
   * Anschlag eines Akkords: seit dem letzten stabilen Griff kam ein Ton hinzu und der Akkord unterscheidet sich vom
   * zuletzt angezeigten (bzw. derselbe nach Loslassen oder Zwischenzustand). Nur Loslassen ist nie ein Anschlag.
   */
  onset: boolean;
}

const EMPTY: Detection = { chord: null, alternatives: [], label: null };

const sameNotes = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
/** Nur Loslassen: alle Töne waren schon im letzten stabilen Griff. */
const onlyReleased = (notes: number[], grip: number[]) => notes.every((n) => grip.includes(n));

/** Identität für Anschläge: Grundton, Qualität, Optionen, Umkehrung, Bass (nicht die Oktave). */
const chordId = (c: Chord) => [c.root, c.quality, [...c.extensions].sort().join(","), c.inversion, c.bass ?? ""].join("|");

/**
 * Entprellt gehaltene Töne zu stabilen Akkorden. Ohne Timer: der Aufrufer meldet Änderungen mit `update(notes, now)`
 * und ruft `tick(now)` auf, sobald `dueAt` erreicht ist (z. B. per setTimeout).
 */
export class ChordTracker {
  private pending: { notes: number[]; since: number } | null = null;
  /**
   * Größter wartender Griff seit dem letzten stabilen: Nur-Loslassen-Änderungen (einzelne Note-Offs im Abstand
   * weniger ms) ersetzen ihn nicht, damit ein kurzer Anschlag beim vollständigen Loslassen als ganzer Griff gilt.
   */
  private peak: { notes: number[]; since: number } | null = null;
  private held: number[] = [];
  private stable: Detection | null = null;
  /** Töne des letzten stabilen Griffs (leer nach Loslassen aller Töne). */
  private grip: number[] = [];
  private lastChord: Chord | null = null;
  /** Töne des zuletzt erkannten Akkords (Übernehmen: gespielter Bass und Lage). */
  private lastGrip: number[] = [];
  /** Kennung des zuletzt stabil angezeigten Akkords (null bei Intervall/Ton oder nach Loslassen). */
  private lastId: string | null = null;

  constructor(
    private readonly detect: (midis: number[]) => Detection,
    private readonly debounceMs = DEBOUNCE_MS,
  ) {}

  /**
   * Gehaltene Töne haben sich geändert. Loslassen aller Töne wirkt sofort (Rückgabe: leere Erkennung); wartet dabei
   * noch ein Griff, in dem ein Ton hinzukam (kurzer Anschlag unter der Entprellzeit), gilt der größte wartende Griff
   * (auch wenn die Note-Offs einzeln kamen) mit seinem Zeitpunkt
   * (Rückgabe: dessen Erkennung, danach ist nichts mehr gehalten). Sonst beginnt die Entprellzeit (Rückgabe null).
   */
  update(notes: number[], now: number): TrackerChange | null {
    const sorted = [...new Set(notes)].sort((a, b) => a - b);
    if (sameNotes(sorted, this.held)) return null;
    this.held = sorted;
    if (!sorted.length) {
      const p = this.peak;
      const stab = p && !onlyReleased(p.notes, this.grip) ? this.accept(this.detect(p.notes), p.since, p.notes) : null;
      this.pending = null;
      this.peak = null;
      this.lastId = null;
      this.grip = [];
      const was = this.stable;
      this.stable = null;
      if (stab) return stab;
      return was ? { detection: EMPTY, at: now, onset: false } : null;
    }
    this.pending = { notes: sorted, since: now };
    if (!this.peak || !onlyReleased(sorted, this.peak.notes)) this.peak = this.pending;
    return null;
  }

  /** Zeitpunkt, zu dem `tick` den wartenden Griff übernimmt; null, wenn nichts wartet. */
  get dueAt(): number | null {
    return this.pending ? this.pending.since + this.debounceMs : null;
  }

  /** Übernimmt den wartenden Griff, wenn die Entprellzeit abgelaufen ist. */
  tick(now: number): TrackerChange | null {
    const p = this.pending;
    if (!p || now - p.since < this.debounceMs) return null;
    this.pending = null;
    this.peak = null;
    return this.accept(this.detect(p.notes), p.since, p.notes);
  }

  /**
   * Übernimmt einen bereits feststehenden Akkord sofort (Computer-Tastatur): ohne Entprellung und ohne erneute
   * Erkennung der Töne; ein wartender Griff entfällt.
   */
  force(notes: number[], detection: Detection, now: number): TrackerChange {
    this.held = [...new Set(notes)].sort((a, b) => a - b);
    this.pending = null;
    this.peak = null;
    return this.accept(detection, now, this.held, true);
  }

  /**
   * Übernimmt eine stabile Erkennung. Nur Loslassen (alle Töne schon im letzten Griff, z. B. Cmaj7 gehalten und C
   * früher gelöst → Em): nur Anzeige, kein Anschlag, „zuletzt erkannt“ bleibt. `chosen` (Tastatur) gilt immer.
   */
  private accept(detection: Detection, at: number, notes: number[], chosen = false): TrackerChange {
    const released = !chosen && this.grip.length > 0 && onlyReleased(notes, this.grip);
    this.stable = detection;
    this.grip = [...notes];
    const id = detection.chord ? chordId(detection.chord) : null;
    const onset = !released && id !== null && id !== this.lastId;
    this.lastId = id;
    if (detection.chord && !released) {
      this.lastChord = detection.chord;
      this.lastGrip = [...notes];
    }
    return { detection, at, onset };
  }

  /** Aktuelle stabile Erkennung; null, solange nichts gehalten wird. */
  get current(): Detection | null {
    return this.stable;
  }

  /** Zuletzt erkannter Akkord (bleibt nach dem Loslassen für „Übernehmen“). */
  get last(): Chord | null {
    return this.lastChord;
  }

  /** Gespielte Töne des zuletzt erkannten Akkords (aufsteigend; leer ohne Akkord). */
  get lastNotes(): number[] {
    return this.lastChord ? [...this.lastGrip] : [];
  }

  /** Vergisst alles (z. B. nach Tonartwechsel oder Abziehen des Eingangs). */
  reset(): void {
    this.pending = null;
    this.peak = null;
    this.held = [];
    this.stable = null;
    this.grip = [];
    this.lastChord = null;
    this.lastGrip = [];
    this.lastId = null;
  }
}
