import { EchoGuard, isEchoPort } from "./echo";
import { isRealtime, parseMessage, type MidiMessage, type RealtimeMessage } from "./messages";
import type { PortInfo } from "./midiOut";

/**
 * portName: Name des Eingangs (für gelernte Quellen; bei unbekanntem Port die ID); timeStamp: Empfangszeit der
 * Nachricht in ms (Zeitbasis performance.now(), `messageTime`).
 */
export type MidiInHandler = (msg: MidiMessage, portId: string, portName: string, timeStamp: number) => void;

/** Ein Zeitstempel gilt, wenn er höchstens so weit in der Vergangenheit bzw. Zukunft liegt (ms). */
const MAX_AGE_MS = 10000;
const MAX_AHEAD_MS = 1000;

/**
 * Zeit einer Nachricht (ms, performance.now()): der Web-MIDI-Zeitstempel (`MIDIMessageEvent.timeStamp`, im Desktop-
 * Shim schon umgerechnet), wenn er plausibel ist – fehlend, 0 oder weit weg (andere Zeitbasis) zählt jetzt.
 */
export function messageTime(timeStamp: number | undefined, now: number): number {
  if (typeof timeStamp !== "number" || !Number.isFinite(timeStamp) || timeStamp <= 0) return now;
  return timeStamp < now - MAX_AGE_MS || timeStamp > now + MAX_AHEAD_MS ? now : timeStamp;
}

export interface MidiInOptions {
  /** Name des gewählten Ausgangs (für den Echo-Filter bei „Alle“); null ohne Ausgang. */
  outputName?: () => string | null;
  /** Echo-Schutz: vom Ausgang gesendete Nachrichten, deren Rückkehr verworfen wird. */
  echo?: EchoGuard;
  /** Uhr (performance.now()), austauschbar für Tests. */
  now?: () => number;
  /**
   * Clock-Nachrichten (Echtzeit, Song Position) mit Zeitstempel (ms, Zeitbasis performance.now()): unabhängig vom
   * gewählten Eingang und ohne Echo-Filter (die App sendet keine Clock); der Aufrufer filtert nach der Clock-Quelle.
   * Ohne diesen Handler gehen sie wie alle Nachrichten an onMessage.
   */
  onRealtime?: (msg: RealtimeMessage, portId: string, timeStamp: number, portName: string) => void;
}

/**
 * Web-MIDI-Eingang: hört auf alle Eingänge oder einen gewählten Port, liest Nachrichten mit parseMessage und meldet
 * sie mit der Port-ID. Abgezogene Eingänge meldet onDisconnect.
 *
 * Rückkopplung (z. B. IAC-Bus als Aus- und Eingang): Bei „Alle“ entfällt der Eingang mit dem Namen des gewählten
 * Ausgangs; ist er explizit gewählt, verwirft der Echo-Schutz Nachrichten, die die App selbst gerade gesendet hat
 * (mit Paarbildung). Andere Eingänge (Hardware) filtert der Echo-Schutz nie.
 */
export class MidiIn {
  private access: MIDIAccess | null = null;
  /** null = alle Eingänge. */
  private selected: string | null = null;
  private readonly names = new Map<string, string>();

  constructor(
    private readonly onMessage: MidiInHandler,
    private readonly onPortsChanged: (disconnected: PortInfo | null) => void,
    private readonly opts: MidiInOptions = {},
  ) {}

  /** Name eines (bekannten) Eingangs. */
  nameOf(id: string): string | undefined {
    return this.names.get(id);
  }

  /** Eingang mit dem Namen des gewählten Ausgangs (hört die eigenen Nachrichten der App)? */
  isEchoPort(id: string): boolean {
    return isEchoPort(this.names.get(id), this.opts.outputName?.() ?? null);
  }

  /** Nutzt eine bereits erteilte Freigabe (gemeinsam mit dem Ausgang). */
  attach(access: MIDIAccess): void {
    this.access = access;
    for (const input of access.inputs.values()) this.listen(input);
    access.addEventListener("statechange", (e) => {
      const port = (e as MIDIConnectionEvent).port;
      if (!port || port.type !== "input") return;
      if (port.state === "connected") {
        this.listen(port as MIDIInput);
        this.onPortsChanged(null);
      } else {
        const info = { id: port.id, name: this.names.get(port.id) ?? port.name ?? port.id };
        if (this.selected === port.id) this.selected = null;
        this.onPortsChanged(info);
      }
    });
  }

  private listen(input: MIDIInput): void {
    this.names.set(input.id, input.name ?? input.id);
    input.onmidimessage = (e) => this.receive(e.data, input.id, e.timeStamp);
  }

  get connected(): boolean {
    return this.access !== null;
  }

  inputs(): PortInfo[] {
    if (!this.access) return [];
    return [...this.access.inputs.values()]
      .filter((i) => i.state !== "disconnected")
      .map((i) => ({ id: i.id, name: i.name ?? i.id }));
  }

  /** Gewählter Eingang; null = alle. */
  get selectedId(): string | null {
    return this.selected;
  }

  select(id: string | null): void {
    this.selected = id || null;
  }

  /**
   * Eingehende Bytes eines Ports (auch zum Simulieren): Nachrichten anderer Ports als des gewählten, bei „Alle“ des
   * Echo-Eingangs, auf dem Echo-Eingang Echos selbst gesendeter Nachrichten und unbekannte Nachrichten werden
   * ignoriert. Clock-Nachrichten gehen mit `onRealtime` an der Eingangswahl vorbei (Zeitstempel: `timeStamp` bzw.
   * jetzt), alle anderen mit `messageTime(timeStamp)` an onMessage. Wirft nie.
   */
  receive(bytes: ArrayLike<number> | null | undefined, portId: string, timeStamp?: number): void {
    const onRealtime = this.opts.onRealtime;
    if (onRealtime && typeof bytes?.[0] === "number" && bytes[0] >= 0xf0) {
      const msg = parseMessage(bytes);
      if (!msg || !isRealtime(msg)) return;
      try {
        onRealtime(msg, portId, timeStamp ?? (this.opts.now ?? (() => performance.now()))(), this.names.get(portId) ?? portId);
      } catch (err) {
        console.error("MIDI-Clock: Verarbeitung fehlgeschlagen", err);
      }
      return;
    }
    if (this.selected !== null && portId !== this.selected) return;
    const echoPort = this.isEchoPort(portId);
    if (this.selected === null && echoPort) return;
    if (echoPort && this.opts.echo?.filter(bytes, (this.opts.now ?? (() => performance.now()))(), portId)) return;
    const msg = parseMessage(bytes);
    if (!msg) return;
    try {
      const at = messageTime(timeStamp, (this.opts.now ?? (() => performance.now()))());
      this.onMessage(msg, portId, this.names.get(portId) ?? portId, at);
    } catch (err) {
      console.error("MIDI-Eingang: Verarbeitung fehlgeschlagen", err);
    }
  }
}
