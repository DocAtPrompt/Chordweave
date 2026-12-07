export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const AUTOSAVE_KEY = "chord-progressions:autosave";
export const AUTOSAVE_BACKUP_KEY = "chord-progressions:autosave-backup";
/**
 * „1“, wenn der Autosave-Stand nicht in einer Datei gesichert war (nach dem Neustart wieder ●, Rückfrage vor dem
 * Verwerfen); fehlt der Eintrag, gilt der Stand als gesichert (auch bei Autosaves aus älteren Versionen).
 */
export const AUTOSAVE_DIRTY_KEY = "chord-progressions:autosave-dirty";
export const AUTOSAVE_DELAY_MS = 1000;

/** Speichert gebündelt nach einer Pause; bei Speicherfehlern (z. B. Quota) pausiert es dauerhaft. */
export class Autosave {
  paused = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: { text: string; dirty: boolean } | null = null;

  constructor(
    private readonly store: KeyValueStore | null,
    private readonly onError: (err: unknown) => void,
    private readonly delayMs = AUTOSAVE_DELAY_MS,
  ) {}

  /** `dirty` = Stand ist nicht in einer Datei gesichert (wird mit dem Stand geschrieben). */
  schedule(text: string, dirty = false): void {
    if (this.paused || !this.store) return;
    if (this.timer) clearTimeout(this.timer);
    this.pending = { text, dirty };
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  /**
   * „Ungesichert“ hat sich ohne neuen Stand geändert (z. B. nach dem Speichern): ändert den ausstehenden Merker bzw.
   * schreibt ihn sofort, wenn nichts aussteht (dann ist der gespeicherte Stand der aktuelle).
   */
  setDirty(dirty: boolean): void {
    if (this.pending) {
      this.pending.dirty = dirty;
      return;
    }
    if (this.paused || !this.store) return;
    this.writeDirty(dirty);
  }

  /**
   * Schreibt `text` sofort und verwirft einen ausstehenden (älteren) Stand – wenn der Autosave zu etwas anderem
   * passen muss, das sofort geschrieben wird (Desktop-App: gemerkte Datei nach Öffnen/Speichern; vor dem Beenden).
   */
  saveNow(text: string, dirty = false): void {
    if (this.paused || !this.store) return;
    this.pending = { text, dirty };
    this.flush();
  }

  /** Schreibt einen ausstehenden Stand sofort (z. B. beim Schließen der Seite). */
  flush(): void {
    const pending = this.pending;
    if (pending === null) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    try {
      this.store?.setItem(AUTOSAVE_KEY, pending.text);
    } catch (err) {
      this.paused = true;
      this.onError(err);
      return;
    }
    this.writeDirty(pending.dirty);
  }

  private writeDirty(dirty: boolean): void {
    try {
      if (dirty) this.store?.setItem(AUTOSAVE_DIRTY_KEY, "1");
      else if (this.store?.removeItem) this.store.removeItem(AUTOSAVE_DIRTY_KEY);
      else this.store?.setItem(AUTOSAVE_DIRTY_KEY, "0");
    } catch {
      // Merker ist Komfort; der Stand selbst ist geschrieben.
    }
  }

  /** War der gespeicherte Stand ungesichert? */
  loadDirty(): boolean {
    try {
      return this.store?.getItem(AUTOSAVE_DIRTY_KEY) === "1";
    } catch {
      return false;
    }
  }

  /** Bewahrt einen nicht wiederherstellbaren Stand auf, bevor der Autosave ihn überschreibt. */
  backup(text: string): boolean {
    try {
      if (!this.store) return false;
      this.store.setItem(AUTOSAVE_BACKUP_KEY, text);
      return true;
    } catch {
      return false;
    }
  }

  load(): string | null {
    try {
      return this.store?.getItem(AUTOSAVE_KEY) ?? null;
    } catch {
      return null;
    }
  }
}

/** localStorage, falls verfügbar (kann in privaten Fenstern werfen). */
export function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
