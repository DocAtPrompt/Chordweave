/**
 * Dateien aus dem Finder, die während eines Dateivorgangs (Sichern-Dialog, Rückfrage, Öffnen) ankommen: Der Vorgang
 * ließe ein weiteres Öffnen still ins Leere laufen – also zurückstellen und nach dem Ende der Sperre öffnen. Ein
 * Projekt zur Zeit: von mehreren zurückgestellten gewinnt die zuletzt übergebene Datei.
 */
export class DeferredOpen {
  private pending: string | null = null;

  constructor(
    private readonly busy: () => boolean,
    private readonly open: (path: string) => void,
  ) {}

  /** Öffnet sofort bzw. stellt zurück, solange ein Dateivorgang läuft. */
  offer(path: string): void {
    if (this.busy()) this.pending = path;
    else this.open(path);
  }

  /** Nach dem Ende eines Dateivorgangs aufrufen: öffnet die zurückgestellte Datei, sofern die Sperre frei ist. */
  release(): void {
    if (this.pending === null || this.busy()) return;
    const path = this.pending;
    this.pending = null;
    this.open(path);
  }
}
