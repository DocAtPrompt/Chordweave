/**
 * Zusammenfassen einer Reglerbewegung zu einem Verlaufsschritt (Pattern-Regler): Eine Bewegung endet nach `idleMs` ohne
 * Reglerwert oder mit einem fremden Verlaufsschritt (Rückgängig, Wiederholen, andere Änderung – erkennbar am
 * Verlaufsstand `revision`); ihr erster echter Wechsel wird aufgezeichnet, alle weiteren nicht.
 */
export class KnobGesture {
  private last = -Infinity;
  private isRecorded = false;
  private revision: number | undefined = undefined;

  constructor(private readonly idleMs = 500) {}

  /**
   * Reglerwert zur Zeit `now` (ms); changed: bewirkt er einen Wechsel; revision: aktueller Verlaufsstand (optional).
   * Ergebnis: diesen Wechsel aufzeichnen (danach `recorded` mit dem neuen Stand aufrufen).
   */
  move(now: number, changed: boolean, revision?: number): boolean {
    if (now - this.last > this.idleMs || revision !== this.revision) this.isRecorded = false;
    this.last = now;
    this.revision = revision;
    if (!changed || this.isRecorded) return false;
    this.isRecorded = true;
    return true;
  }

  /** Der aufgezeichnete Schritt ist angelegt: `revision` = Verlaufsstand danach (gehört zur Bewegung). */
  recorded(revision: number): void {
    this.revision = revision;
  }
}
