/**
 * Schutz vor MIDI-Rückkopplung: Sendet die App an einen virtuellen Bus (IAC), hört derselbe Bus als Eingang die eigenen
 * Nachrichten wieder. Mit Thru entstünde eine Endlosschleife; ohne Thru würden Wiedergabe, Vorhören und Tastatur-Spiel
 * als gespielte Töne erkannt.
 */

/** Zeitfenster, in dem eine eingehende Nachricht als Echo einer selbst gesendeten gilt. */
export const ECHO_WINDOW_MS = 30;

/**
 * Anschlüsse der Desktop-App, die zusammen eine Schleife bilden können: sendet die App an ihren virtuellen Ausgang
 * „Chordweave“ und leitet die DAW diese Spur (mit Thru) an „Chordweave In“ zurück, kommt alles wieder an.
 */
const ECHO_PAIRS: readonly [input: string, output: string][] = [["Chordweave In", "Chordweave"]];

/**
 * Eingang mit demselben Namen wie der gewählte Ausgang (z. B. „IAC-Treiber Bus 1“ als Ein- und Ausgang) bzw. ein
 * bekanntes Paar (virtuelle Anschlüsse der Desktop-App).
 */
export function isEchoPort(inputName: string | null | undefined, outputName: string | null | undefined): boolean {
  const a = inputName?.trim();
  const b = outputName?.trim();
  if (!a || !b) return false;
  return a === b || ECHO_PAIRS.some(([i, o]) => i === a && o === b);
}

/** Vergleichsschlüssel: Kanal und Notenwert (Velocity und Note-Off-Form egal), bei Controllern auch der Wert. */
function keyOf(data: ArrayLike<number>): string | null {
  const st = data[0];
  if (typeof st !== "number" || st < 0x80 || st > 0xef) return null;
  const kind = st & 0xf0;
  const c = st & 0x0f;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  if (kind === 0x90 && d2 > 0) return `on:${c}:${d1}`;
  if (kind === 0x80 || kind === 0x90) return `off:${c}:${d1}`;
  return `${kind}:${c}:${d1}:${d2}`;
}

/** Haltende Controller (Sustain, Sostenuto): werden wie Noten gepaart, damit ein Pedal nie hängt. */
const HOLD_CONTROLLERS = new Set([64, 66]);

/**
 * Paarschlüssel für Paarbildung: Note bzw. haltender Controller je Kanal, mit „an“/„aus“; sonst null.
 */
function pairOf(data: ArrayLike<number>): { id: string; on: boolean } | null {
  const st = data[0];
  if (typeof st !== "number") return null;
  const kind = st & 0xf0;
  const c = st & 0x0f;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  if (kind === 0x90 || kind === 0x80) return { id: `n:${c}:${d1}`, on: kind === 0x90 && d2 > 0 };
  if (kind === 0xb0 && HOLD_CONTROLLERS.has(d1)) return { id: `cc:${c}:${d1}`, on: d2 >= 64 };
  return null;
}

/**
 * Merkt sich selbst gesendete Nachrichten mit ihrer (ggf. vorausgeplanten) Auslieferungszeit und erkennt deren Echo:
 * gleiche Nachricht höchstens `windowMs` neben der Auslieferungszeit. Jedes Echo wird nur einmal verworfen.
 */
export class EchoGuard {
  private sent: { key: string; at: number }[] = [];
  /** Port + Paarschlüssel, deren „an“ als Echo verworfen wurde (nur dann darf das „aus“ verworfen werden). */
  private suppressed = new Set<string>();

  constructor(private readonly windowMs = ECHO_WINDOW_MS) {}

  private prune(now: number): void {
    if (this.sent.some((s) => s.at < now - this.windowMs)) this.sent = this.sent.filter((s) => s.at >= now - this.windowMs);
  }

  /** Gesendete Bytes mit Auslieferungszeit `at` (performance.now()-Basis; `now` = Sendezeitpunkt). */
  record(data: ArrayLike<number>, at: number, now = at): void {
    const key = keyOf(data);
    if (!key) return;
    this.prune(now);
    this.sent.push({ key, at });
  }

  /** true (und verbraucht), wenn die eingehenden Bytes das Echo einer gesendeten Nachricht sind. */
  isEcho(data: ArrayLike<number> | null | undefined, now: number): boolean {
    if (!data) return false;
    const key = keyOf(data);
    if (!key) return false;
    this.prune(now);
    const i = this.sent.findIndex((s) => s.key === key && Math.abs(now - s.at) <= this.windowMs);
    if (i < 0) return false;
    this.sent.splice(i, 1);
    return true;
  }

  /**
   * Echo-Filter für einen Eingang, auf dem Rückkopplung plausibel ist, mit Paarbildung: Note-On (bzw. Sustain/Sostenuto
   * an) wird als Echo verworfen und gemerkt; das zugehörige Note-Off (Pedal aus) auf demselben Port, Kanal und
   * Notenwert nur, wenn sein „an“ verworfen wurde. So bleibt nie ein Ton oder Pedal hängen. Andere Nachrichten wie
   * `isEcho`.
   */
  filter(data: ArrayLike<number> | null | undefined, now: number, port: string): boolean {
    if (!data) return false;
    const pair = pairOf(data);
    if (!pair) return this.isEcho(data, now);
    const id = `${port}|${pair.id}`;
    if (pair.on) {
      if (this.isEcho(data, now)) {
        this.suppressed.add(id);
        return true;
      }
      this.suppressed.delete(id);
      return false;
    }
    if (!this.suppressed.delete(id)) return false;
    return this.isEcho(data, now);
  }
}
